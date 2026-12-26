import { createNoise, fbm, ridged } from './noise';
import { GRID, gridDirections, Planet, VERTEX_COUNT, type Preset } from './planet';
import { Rng } from './rng';
import type { TuningRegistry } from './tuning';
import { DEG, angleBetween, clamp, dot, lerp, smoothstep, type V3 } from './vec';

export interface World {
  planet: Planet;
  /** Unit directions of the two tank sites: blue, red. */
  spawns: [V3, V3];
}

export const MIN_SEPARATION = 50 * DEG;
export const MAX_SEPARATION = 78 * DEG;

const CHUNK = 6000;

/**
 * Build a planet from a seed. Yields progress in 0..1 so the caller can keep a
 * loading screen alive; draining it synchronously gives the same planet.
 */
export function* generateWorld(preset: Preset, seed: number, tuning: TuningRegistry): Generator<number, World> {
  const rng = new Rng(seed, `planet:${preset}`);
  const earth = preset === 'earth';
  const rMin = tuning.get(earth ? 'earthRadiusMin' : 'marsRadiusMin');
  const rMax = tuning.get(earth ? 'earthRadiusMax' : 'marsRadiusMax');
  const relief = tuning.get(earth ? 'earthRelief' : 'marsRelief');
  const radius = lerp(Math.min(rMin, rMax), Math.max(rMin, rMax), rng.next());
  const water = earth ? tuning.get('earthWater') : 0;
  const planet = new Planet(preset, seed, radius, water > 0);
  const D = gridDirections();
  const H = planet.heights;
  const n1 = createNoise(rng);
  const n2 = createNoise(rng);
  yield 0.02;

  if (earth) {
    const base = new Float32Array(VERTEX_COUNT);
    const freq = rng.range(1.1, 1.6);
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const x = D[i * 3], y = D[i * 3 + 1], z = D[i * 3 + 2];
      const wx = n2(x * 1.7, y * 1.7, z * 1.7) * 0.35;
      const wy = n2(x * 1.7 + 31, y * 1.7, z * 1.7) * 0.35;
      base[i] = fbm(n1, (x + wx) * freq, (y + wy) * freq, (z - wx) * freq, 5);
      if (i % CHUNK === 0) yield 0.02 + 0.3 * (i / VERTEX_COUNT);
    }
    const sample: number[] = [];
    for (let i = 0; i < VERTEX_COUNT; i += 37) sample.push(base[i]);
    sample.sort((a, b) => a - b);
    const sea = sample[Math.floor(clamp(water, 0, 0.95) * (sample.length - 1))];
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const x = D[i * 3], y = D[i * 3 + 1], z = D[i * 3 + 2];
      const land = base[i] - sea;
      if (land > 0) {
        const mask = smoothstep(-0.25, 0.5, n2(x * 1.7 + 7, y * 1.7, z * 1.7)) * smoothstep(0.02, 0.34, land);
        const m = ridged(n2, x * 2.5, y * 2.5, z * 2.5, 4);
        const hills = fbm(n1, x * 7 + 3, y * 7, z * 7, 3) * smoothstep(0.02, 0.15, land);
        H[i] = (land * 6 + mask * m * 8.5 + hills * 0.8) * relief + 0.02;
      } else {
        H[i] = Math.max(-5, land * 14) - 0.02;
      }
      if (i % CHUNK === 0) yield 0.32 + 0.3 * (i / VERTEX_COUNT);
    }
  } else {
    const craters = Array.from({ length: 34 }, () => {
      const size = 0.05 + 0.22 * Math.pow(rng.next(), 2.6);
      return { c: rng.unit(), size, depth: 1 + size * 13 };
    });
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const x = D[i * 3], y = D[i * 3 + 1], z = D[i * 3 + 2];
      const w = n2(x * 2, y * 2, z * 2) * 0.25;
      const broad = fbm(n1, (x + w) * 1.3, (y - w) * 1.3, z * 1.3, 4);
      const mask = smoothstep(0, 0.45, n2(x * 1.5 + 9, y * 1.5, z * 1.5));
      let h = broad * 3.6 + mask * ridged(n2, x * 2.6, y * 2.6, z * 2.6, 5) * 9;
      // Terraced mesas, softened so shells still see slopes.
      const step = 1.9;
      const q = h / step;
      const fl = Math.floor(q);
      h = lerp(h, (fl + smoothstep(0.3, 0.7, q - fl)) * step, 0.6);
      h += fbm(n1, x * 9, y * 9, z * 9, 3) * 0.45;
      for (const c of craters) {
        const cd = x * c.c.x + y * c.c.y + z * c.c.z;
        if (cd < 0.85) continue;
        const r = Math.acos(Math.min(1, cd)) / c.size;
        if (r > 1.6) continue;
        const bowl = r < 1 ? (r * r - 1) * c.depth : 0;
        h += bowl + c.depth * 0.32 * Math.exp(-((r - 1) * (r - 1)) / 0.035);
      }
      H[i] = h * relief;
      if (i % CHUNK === 0) yield 0.02 + 0.6 * (i / VERTEX_COUNT);
    }
  }
  yield 0.64;

  const spawns = placeTanks(planet, rng);
  for (const s of spawns) levelPad(planet, s);
  planet.updateBounds();
  yield 0.7;

  for (let i = 0; i < VERTEX_COUNT; i++) {
    planet.computeNormal(i);
    if (i % CHUNK === 0) yield 0.7 + 0.28 * (i / VERTEX_COUNT);
  }
  return { planet, spawns };
}

export function generateWorldSync(preset: Preset, seed: number, tuning: TuningRegistry): World {
  const g = generateWorld(preset, seed, tuning);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

function placeTanks(planet: Planet, rng: Rng): [V3, V3] {
  const minH = planet.hasWater ? 0.7 : -Infinity;
  /** Lower is better. */
  const cost = (d: V3): number => {
    if (Math.abs(d.y) > 0.92) return 1e3;
    const h = planet.height(d);
    if (h < minH) return 1e3 + (minH - h);
    // Prefer gentle ground and avoid mountain tops.
    return planet.slope(d, 2.2) * 6 + planet.slope(d, 5) * 3 + Math.max(0, h - 5) * 0.4;
  };
  const pool: { d: V3; c: number }[] = [];
  for (let i = 0; i < 1600; i++) {
    const d = rng.unit();
    pool.push({ d, c: cost(d) + rng.next() * 1.5 });
  }
  pool.sort((a, b) => a.c - b.c);
  let best: [V3, V3] | null = null;
  let bestCost = Infinity;
  for (let i = 0; i < 160; i++) {
    for (let j = i + 1; j < 400; j++) {
      const c = pool[i].c + pool[j].c;
      if (c >= bestCost) break;
      const a = angleBetween(pool[i].d, pool[j].d);
      if (a < MIN_SEPARATION || a > MAX_SEPARATION) continue;
      best = [pool[i].d, pool[j].d];
      bestCost = c;
    }
  }
  if (!best) {
    // Pathological tuning only: any two sites a fair distance apart; levelPad makes them stand.
    const a = pool[0].d;
    const b = pool.find((p) => angleBetween(a, p.d) > MIN_SEPARATION && angleBetween(a, p.d) < MAX_SEPARATION)!.d;
    best = [a, b];
  }
  return rng.next() < 0.5 ? best : [best[1], best[0]];
}

/** Ease the ground around a tank site to a level, dry pad. */
function levelPad(planet: Planet, site: V3): void {
  const D = gridDirections();
  let level = planet.height(site);
  if (planet.hasWater) level = Math.max(level, 0.8);
  const inner = 3.2 / planet.radius;
  const outer = 7.5 / planet.radius;
  const cosOuter = Math.cos(outer);
  for (let i = 0; i < VERTEX_COUNT; i++) {
    const cd = dot(site, { x: D[i * 3], y: D[i * 3 + 1], z: D[i * 3 + 2] });
    if (cd < cosOuter) continue;
    const t = smoothstep(inner, outer, Math.acos(Math.min(1, cd)));
    planet.heights[i] = lerp(level, planet.heights[i], t);
  }
}

export const VERTEX_SPACING = (r: number): number => (r * Math.PI) / 2 / GRID;
