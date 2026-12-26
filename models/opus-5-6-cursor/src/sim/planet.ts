import { Noise3 } from './noise';
import { createRng, range, type Rng } from './rng';
import type { TuningValues } from './tuning';
import {
  DEG,
  add,
  angleBetween,
  clamp,
  cross,
  dot,
  frameAt,
  lerp,
  norm,
  scale,
  smoothstep,
  travel,
  v3,
  type Vec3,
} from './vec';

export type PresetId = 'earth' | 'mars';

export interface PresetDef {
  id: PresetId;
  label: string;
  blurb: string;
  radius: [number, number];
  gravity: [number, number];
  wind: [number, number];
  hasWater: boolean;
}

export const PRESETS: Record<PresetId, PresetDef> = {
  earth: {
    id: 'earth',
    label: 'Earth-like',
    blurb: 'Lakes, forests and snow. Heavy gravity, steady wind.',
    radius: [52, 68],
    gravity: [9.2, 10.2],
    wind: [0.12, 0.42],
    hasWater: true,
  },
  mars: {
    id: 'mars',
    label: 'Mars-like',
    blurb: 'Rust, canyons and dust. Light gravity, fierce wind.',
    radius: [42, 54],
    gravity: [4.4, 5.4],
    wind: [0.2, 0.5],
    hasWater: false,
  },
};

/** Cells along each edge of a cube face. */
export const GRID = 192;
const STRIDE = GRID + 1;
const FACE_VERTS = STRIDE * STRIDE;
export const VERTEX_COUNT = FACE_VERTS * 6;

/** Radius around a tank that is levelled at generation and never carved. */
export const FOOTPRINT = 2.3;
const PAD_BLEND = 4.6;

/** [W, U, V] per face with U x V = W, so triangles wind outwards. */
const FACES: [Vec3, Vec3, Vec3][] = [
  [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)],
  [v3(-1, 0, 0), v3(0, 0, 1), v3(0, 1, 0)],
  [v3(0, 1, 0), v3(0, 0, 1), v3(1, 0, 0)],
  [v3(0, -1, 0), v3(1, 0, 0), v3(0, 0, 1)],
  [v3(0, 0, 1), v3(1, 0, 0), v3(0, 1, 0)],
  [v3(0, 0, -1), v3(0, 1, 0), v3(1, 0, 0)],
];

export const vertexIndex = (face: number, i: number, j: number): number => face * FACE_VERTS + j * STRIDE + i;

export interface CarveResult {
  /** Vertices whose height or scorch changed. */
  changed: number;
  /** True when ground was actually removed. */
  removed: boolean;
}

export interface GenProgress {
  progress: number;
  stage: string;
}

/** The world: a cube-sphere height field shared by rendering, physics and the AI. */
export class Planet {
  /** Height above the datum radius, mutated by craters. */
  readonly heights = new Float32Array(VERTEX_COUNT);
  /** Heights as generated. Water covers wherever this is negative on a wet preset. */
  readonly base = new Float32Array(VERTEX_COUNT);
  readonly normals = new Float32Array(VERTEX_COUNT * 3);
  readonly dirs = new Float32Array(VERTEX_COUNT * 3);
  readonly scorch = new Float32Array(VERTEX_COUNT);
  /** Low-frequency variation used only for colouring and vegetation. */
  readonly moisture = new Float32Array(VERTEX_COUNT);
  maxHeight = 0;
  /** Protected tank positions (unit directions). */
  sites: [Vec3, Vec3] = [v3(0, 1, 0), v3(0, -1, 0)];
  windAxis: Vec3 = v3(0, 1, 0);

  constructor(
    readonly seed: string,
    readonly preset: PresetDef,
    readonly radius: number,
    readonly gravity: number,
    readonly windStrength: number,
  ) {}

  private sample(field: Float32Array, x: number, y: number, z: number): number {
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const az = Math.abs(z);
    let face: number;
    let w: number;
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      if (x > 0) {
        face = 0;
        w = x;
        u = y;
        v = z;
      } else {
        face = 1;
        w = -x;
        u = z;
        v = y;
      }
    } else if (ay >= az) {
      if (y > 0) {
        face = 2;
        w = y;
        u = z;
        v = x;
      } else {
        face = 3;
        w = -y;
        u = x;
        v = z;
      }
    } else if (z > 0) {
      face = 4;
      w = z;
      u = x;
      v = y;
    } else {
      face = 5;
      w = -z;
      u = y;
      v = x;
    }
    const gx = clamp((Math.atan(u / w) / (Math.PI / 2) + 0.5) * GRID, 0, GRID);
    const gy = clamp((Math.atan(v / w) / (Math.PI / 2) + 0.5) * GRID, 0, GRID);
    const i = Math.min(GRID - 1, Math.floor(gx));
    const j = Math.min(GRID - 1, Math.floor(gy));
    const fx = gx - i;
    const fy = gy - j;
    const k = face * FACE_VERTS + j * STRIDE + i;
    const a = field[k] + (field[k + 1] - field[k]) * fx;
    const b = field[k + STRIDE] + (field[k + STRIDE + 1] - field[k + STRIDE]) * fx;
    return a + (b - a) * fy;
  }

  /** Ground height above the datum in a direction (need not be normalised). */
  heightAt(x: number, y: number, z: number): number {
    return this.sample(this.heights, x, y, z);
  }

  heightDir(d: Vec3): number {
    return this.sample(this.heights, d.x, d.y, d.z);
  }

  moistureDir(d: Vec3): number {
    return this.sample(this.moisture, d.x, d.y, d.z);
  }

  /** Original height; negative means open water on a wet preset. */
  isWater(x: number, y: number, z: number): boolean {
    return this.preset.hasWater && this.sample(this.base, x, y, z) < 0;
  }

  surfacePoint(d: Vec3): Vec3 {
    return scale(d, this.radius + this.heightDir(d));
  }

  /** Wind acceleration at a position: air circles the planet about `windAxis`, calming at its poles. */
  windAt(p: Vec3): Vec3 {
    const a = cross(this.windAxis, norm(p));
    const m = Math.hypot(a.x, a.y, a.z);
    if (m < 1e-6) return v3();
    return scale(a, (this.windStrength * Math.min(1, m * 3)) / m);
  }

  computeNormal(i: number): void {
    const { dirs, normals } = this;
    const o = i * 3;
    const d = v3(dirs[o], dirs[o + 1], dirs[o + 2]);
    const f = frameAt(d);
    const eps = (Math.PI / 2 / GRID) * 1.4;
    const { north: n, east: e } = f;
    const hn =
      this.heightAt(d.x + n.x * eps, d.y + n.y * eps, d.z + n.z * eps) -
      this.heightAt(d.x - n.x * eps, d.y - n.y * eps, d.z - n.z * eps);
    const he =
      this.heightAt(d.x + e.x * eps, d.y + e.y * eps, d.z + e.z * eps) -
      this.heightAt(d.x - e.x * eps, d.y - e.y * eps, d.z - e.z * eps);
    const k = 1 / (2 * eps * this.radius);
    const x = d.x - (n.x * hn + e.x * he) * k;
    const y = d.y - (n.y * hn + e.y * he) * k;
    const z = d.z - (n.z * hn + e.z * he) * k;
    const l = Math.hypot(x, y, z);
    normals[o] = x / l;
    normals[o + 1] = y / l;
    normals[o + 2] = z / l;
  }

  /**
   * Carves a spherical bite out of dry land. Terrain is only ever removed; ground under a tank and
   * the seabed are left alone. Repeated hits keep digging: there is no cap and nothing heals.
   */
  carve(point: Vec3, radius: number): CarveResult {
    const { dirs, heights, base, scorch } = this;
    const up = norm(point);
    const centre = add(point, scale(up, radius * 0.38));
    const cc = dot(centre, centre);
    const reach = Math.cos((radius * 2.1) / this.radius);
    const wet = this.preset.hasWater;
    let removed = false;
    const touched: number[] = [];
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const o = i * 3;
      const x = dirs[o];
      const y = dirs[o + 1];
      const z = dirs[o + 2];
      const cosA = x * up.x + y * up.y + z * up.z;
      if (cosA < reach) continue;
      touched.push(i);
      if (wet && base[i] < 0) continue;
      const guard = this.protection(x, y, z);
      const arc = Math.acos(Math.min(1, cosA)) * this.radius;
      const burn = (1 - smoothstep(radius * 0.55, radius * 1.75, arc)) * (0.35 + 0.65 * guard);
      scorch[i] = Math.min(1, scorch[i] + burn * (1 - scorch[i] * 0.4));
      if (guard <= 0) continue;
      const b = centre.x * x + centre.y * y + centre.z * z;
      const disc = radius * radius - cc + b * b;
      if (disc <= 0) continue;
      let floor = b - Math.sqrt(disc) - this.radius;
      // Beaches cannot be dug far below the waterline, so lakes never end in a hanging wall of water.
      if (wet) floor = Math.max(floor, -8 * base[i]);
      if (floor >= heights[i]) continue;
      heights[i] = lerp(heights[i], floor, guard);
      removed = true;
    }
    for (const i of touched) this.computeNormal(i);
    return { changed: touched.length, removed };
  }

  /** 0 under a tank, rising to 1 clear of its footprint. */
  private protection(x: number, y: number, z: number): number {
    let g = 1;
    for (const s of this.sites) {
      const c = x * s.x + y * s.y + z * s.z;
      if (c < 0.9) continue;
      const arc = Math.acos(Math.min(1, c)) * this.radius;
      g = Math.min(g, smoothstep(FOOTPRINT, FOOTPRINT + 2.6, arc));
    }
    return g;
  }
}

interface Shape {
  (x: number, y: number, z: number): number;
}

function marsShape(noise: Noise3, rng: Rng, radius: number, relief: number): Shape {
  const pits = Array.from({ length: 46 }, () => {
    const d = norm(v3(range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1)));
    const r = 2.2 + 8.5 * rng() ** 2.6;
    return { d, r, cos: Math.cos((r * 1.7) / radius) };
  });
  return (x, y, z) => {
    const wx = x + 0.16 * noise.at(x * 2.1 + 5, y * 2.1, z * 2.1);
    const wy = y + 0.16 * noise.at(x * 2.1, y * 2.1 + 9, z * 2.1);
    let h = noise.fbm(wx, wy, z, 1.25, 5) * 4.4;
    // Mesas: squeeze heights towards steps so cliffs read as strata.
    const step = 1.9;
    const q = h / step;
    const cell = Math.floor(q);
    h = lerp(h, (cell + smoothstep(0.16, 0.84, q - cell)) * step, 0.7);
    const mask = smoothstep(0.05, 0.45, noise.at(x * 1.3 - 20, y * 1.3, z * 1.3 + 8));
    h += mask * noise.ridged(wx, wy, z, 2.6, 5) * 5.2;
    const rift = 1 - Math.abs(noise.at(wx * 1.15 + 40, wy * 1.15, z * 1.15));
    h -= smoothstep(0.8, 0.985, rift) * 3.6;
    h += noise.fbm(x, y, z, 11, 3) * 0.42;
    for (const p of pits) {
      const c = x * p.d.x + y * p.d.y + z * p.d.z;
      if (c < p.cos) continue;
      const t = (Math.acos(Math.min(1, c)) * radius) / p.r;
      const depth = p.r * 0.24;
      const bowl = t < 1 ? (t * t - 1) * depth : 0;
      const rim = Math.exp(-(((t - 1) / 0.2) ** 2)) * depth * 0.42;
      h += bowl + rim;
    }
    return h * relief;
  };
}

/** Generates terrain in slices. Every random choice comes from the seed, so a seed reproduces a planet. */
export function* generatePlanet(
  seed: string,
  presetId: PresetId,
  tuning: TuningValues,
): Generator<GenProgress, Planet> {
  const preset = PRESETS[presetId];
  const rng = createRng(`${seed}:planet`);
  const radius = range(rng, ...preset.radius) * tuning.radiusScale;
  const gravity = range(rng, ...preset.gravity) * tuning.gravityScale;
  const windStrength = range(rng, ...preset.wind) * tuning.windScale;
  const planet = new Planet(seed, preset, radius, gravity, windStrength);
  planet.windAxis = norm(v3(range(rng, -1, 1), range(rng, -1, 1) || 0.1, range(rng, -1, 1)));
  const noise = new Noise3(createRng(`${seed}:noise`));
  const tint = new Noise3(createRng(`${seed}:tint`));
  const relief = tuning.reliefScale * (radius / 60) ** 0.5;
  const { dirs, heights, base, moisture } = planet;

  yield { progress: 0.02, stage: 'Gathering dust' };

  const mars = marsShape(noise, createRng(`${seed}:pits`), radius, relief);
  // Earth keeps its continent value separately so the shoreline can be set to an exact water cover.
  const land = presetId === 'earth' ? new Float32Array(VERTEX_COUNT) : null;

  for (let face = 0; face < 6; face++) {
    const [w, u, v] = FACES[face];
    for (let j = 0; j <= GRID; j++) {
      const tv = Math.tan((j / GRID - 0.5) * (Math.PI / 2));
      for (let i = 0; i <= GRID; i++) {
        const tu = Math.tan((i / GRID - 0.5) * (Math.PI / 2));
        const d = norm(v3(w.x + u.x * tu + v.x * tv, w.y + u.y * tu + v.y * tv, w.z + u.z * tu + v.z * tv));
        const k = vertexIndex(face, i, j);
        dirs[k * 3] = d.x;
        dirs[k * 3 + 1] = d.y;
        dirs[k * 3 + 2] = d.z;
        moisture[k] = tint.fbm(d.x, d.y, d.z, 2.4, 4);
        if (land) {
          const wx = d.x + 0.22 * noise.at(d.x * 1.7 + 3, d.y * 1.7, d.z * 1.7);
          const wz = d.z + 0.22 * noise.at(d.x * 1.7, d.y * 1.7 + 7, d.z * 1.7);
          land[k] = noise.fbm(wx, d.y, wz, 1.45, 6);
        } else {
          heights[k] = mars(d.x, d.y, d.z);
        }
      }
      if (j % 8 === 0) {
        yield {
          progress: 0.03 + 0.55 * ((face + j / GRID) / 6),
          stage: land ? 'Raising continents' : 'Folding canyons',
        };
      }
    }
  }

  if (land) {
    const sorted = Float32Array.from({ length: Math.ceil(VERTEX_COUNT / 16) }, (_, i) => land[i * 16]).sort();
    const sea =
      sorted[Math.floor(clamp(tuning.waterCover, 0, 0.98) * sorted.length)] -
      (tuning.waterCover <= 0 ? 1 : 0);
    const top = sorted[sorted.length - 1];
    const bottom = sorted[0];
    for (let k = 0; k < VERTEX_COUNT; k++) {
      const x = dirs[k * 3];
      const y = dirs[k * 3 + 1];
      const z = dirs[k * 3 + 2];
      const c = land[k] - sea;
      if (c < 0) {
        const t = c / (bottom - sea || -1);
        heights[k] = -(0.12 + 4.2 * t ** 0.8) * relief * smoothstep(0, 0.04, t) - 0.02;
      } else {
        const t = clamp(c / (top - sea || 1), 0, 1);
        const inland = smoothstep(0.04, 0.4, t);
        const range01 = smoothstep(-0.1, 0.5, noise.at(x * 1.6 + 11, y * 1.6 - 4, z * 1.6));
        const peaks = noise.ridged(x, y, z, 2.9, 5);
        const hills = noise.fbm(x, y, z, 6.5, 4);
        heights[k] =
          0.03 + (t ** 0.75 * 2.1 + inland * (range01 * peaks * 7.2 + (hills + 0.35) * 0.95)) * relief;
        if (heights[k] < 0.03) heights[k] = 0.03;
      }
      if (k % 6000 === 0) {
        yield { progress: 0.58 + 0.17 * (k / VERTEX_COUNT), stage: 'Flooding the lowlands' };
      }
    }
  }

  yield* erode(planet);
  base.set(heights);
  yield { progress: 0.79, stage: 'Surveying firing positions' };
  placeSites(planet, createRng(`${seed}:sites`), tuning);
  base.set(heights);

  let max = 0;
  for (let k = 0; k < VERTEX_COUNT; k++) if (heights[k] > max) max = heights[k];
  planet.maxHeight = max;

  for (let k = 0; k < VERTEX_COUNT; k++) {
    planet.computeNormal(k);
    if (k % 5000 === 0) yield { progress: 0.8 + 0.12 * (k / VERTEX_COUNT), stage: 'Weathering the rock' };
  }
  return planet;
}

/** Slumps knife edges and one-cell cliffs, which the grid could only draw as sawteeth. */
function* erode(planet: Planet): Generator<GenProgress, void> {
  const { dirs, heights } = planet;
  const cell = Math.PI / 2 / GRID;
  const next = new Float32Array(VERTEX_COUNT);
  for (let pass = 0; pass < 4; pass++) {
    for (let k = 0; k < VERTEX_COUNT; k++) {
      const x = dirs[k * 3];
      const y = dirs[k * 3 + 1];
      const z = dirs[k * 3 + 2];
      const { north: n, east: e } = frameAt(v3(x, y, z));
      const mean =
        (planet.heightAt(x + n.x * cell, y + n.y * cell, z + n.z * cell) +
          planet.heightAt(x - n.x * cell, y - n.y * cell, z - n.z * cell) +
          planet.heightAt(x + e.x * cell, y + e.y * cell, z + e.z * cell) +
          planet.heightAt(x - e.x * cell, y - e.y * cell, z - e.z * cell)) /
        4;
      const h = heights[k];
      const eased = h + (mean - h) * smoothstep(0.01, 0.12, Math.abs(mean - h));
      // Never move a shoreline.
      next[k] = planet.preset.hasWater && eased < 0 !== h < 0 ? h : eased;
      if (k % 5000 === 0)
        yield { progress: 0.75 + 0.04 * ((pass + k / VERTEX_COUNT) / 4), stage: 'Eroding cliffs' };
    }
    heights.set(next);
  }
}

/** How suitable a direction is for a tank: lower is better, Infinity is unusable. */
export function siteRoughness(planet: Planet, d: Vec3): number {
  const h = planet.heightDir(d);
  const wet = planet.preset.hasWater;
  if (wet && h < 0.3) return Infinity;
  if (Math.abs(d.y) > 0.94) return Infinity;
  const f = frameAt(d);
  let rough = 0;
  for (let a = 0; a < 360; a += 45) {
    const near = planet.heightDir(travel(f, a, 2.6 / planet.radius));
    const far = planet.heightDir(travel(f, a, 6.5 / planet.radius));
    if (wet && near < 0.1) return Infinity;
    rough = Math.max(rough, Math.abs(near - h), (far - h) * 0.42);
  }
  return rough;
}

/** Picks two valid, well-separated positions and levels the ground beneath each. */
function placeSites(planet: Planet, rng: Rng, tuning: TuningValues): void {
  const spots: { d: Vec3; rough: number }[] = [];
  for (let n = 0; n < 2600; n++) {
    const y = range(rng, -0.93, 0.93);
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    const d = v3(Math.cos(a) * r, y, Math.sin(a) * r);
    const rough = siteRoughness(planet, d);
    if (rough < Infinity) spots.push({ d, rough });
  }
  const lo = Math.min(tuning.minSeparation, tuning.maxSeparation) * DEG;
  const hi = Math.max(tuning.minSeparation, tuning.maxSeparation) * DEG;
  let best: [Vec3, Vec3] | null = null;
  let bestScore = Infinity;
  for (let n = 0; n < 6000 && spots.length > 1; n++) {
    const a = spots[Math.floor(rng() * spots.length)];
    const b = spots[Math.floor(rng() * spots.length)];
    const sep = angleBetween(a.d, b.d);
    const off = sep < lo ? lo - sep : sep > hi ? sep - hi : 0;
    // Gentle slopes are good enough; beyond that prefer variety over perfection.
    const score = Math.max(a.rough, 0.8) + Math.max(b.rough, 0.8) + off * 40 + rng() * 0.3;
    if (score < bestScore) {
      bestScore = score;
      best = [a.d, b.d];
    }
  }
  if (!best) {
    // Only reachable with extreme debug tuning, such as a planet that is nearly all water.
    const a = norm(v3(1, 0.1, 0));
    best = [a, travel(frameAt(a), 90, (lo + hi) / 2)];
  }
  planet.sites = best;
  for (const s of best) level(planet, s);
}

function level(planet: Planet, site: Vec3): void {
  const { dirs, heights, radius } = planet;
  const pad = Math.max(planet.heightDir(site), planet.preset.hasWater ? 0.55 : -Infinity);
  const reach = Math.cos(PAD_BLEND / radius);
  for (let i = 0; i < VERTEX_COUNT; i++) {
    const c = dirs[i * 3] * site.x + dirs[i * 3 + 1] * site.y + dirs[i * 3 + 2] * site.z;
    if (c < reach) continue;
    const arc = Math.acos(Math.min(1, c)) * radius;
    heights[i] = lerp(pad, heights[i], smoothstep(FOOTPRINT, PAD_BLEND, arc));
  }
}
