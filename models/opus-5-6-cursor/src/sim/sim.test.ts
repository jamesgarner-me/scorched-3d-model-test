import { beforeAll, describe, expect, it } from 'vitest';
import { AI_PROFILES, createMemory, observe, solveAim, type AiView } from './ai';
import {
  HULL_RADIUS,
  applyVariance,
  blastDamage,
  createTank,
  guidePath,
  launch,
  simulate,
  type Aim,
  type SimEnv,
} from './physics';
import { FOOTPRINT, VERTEX_COUNT, generatePlanet, siteRoughness, type Planet, type PresetId } from './planet';
import { createRng } from './rng';
import { TuningRegistry } from './tuning';
import { DEG, angleBetween, dist, dot, norm, scale, travel, v3 } from './vec';

const tuning = new TuningRegistry().values;

function build(seed: string, preset: PresetId): Planet {
  const run = generatePlanet(seed, preset, tuning);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

const envFor = (planet: Planet): SimEnv => ({ planet, gravity: planet.gravity, windScale: 1, targets: [] });

let earth: Planet;
let mars: Planet;
beforeAll(() => {
  earth = build('TEST', 'earth');
  mars = build('TEST', 'mars');
});

describe('planet generation', () => {
  it('reproduces a planet exactly from its seed, and differs for another seed', () => {
    const again = build('TEST', 'earth');
    expect(again.radius).toBe(earth.radius);
    expect(again.windAxis).toEqual(earth.windAxis);
    expect(again.sites).toEqual(earth.sites);
    expect(again.heights).toEqual(earth.heights);
    expect(build('OTHER', 'earth').radius).not.toBe(earth.radius);
  });

  it('gives Earth lakes and Mars none, with different gravity', () => {
    const wet = earth.base.reduce((n, h) => n + (h < 0 ? 1 : 0), 0) / VERTEX_COUNT;
    expect(wet).toBeGreaterThan(0.3);
    expect(wet).toBeLessThan(0.6);
    expect(mars.isWater(1, 0, 0)).toBe(false);
    expect(mars.gravity).toBeLessThan(earth.gravity);
  });

  it('places tanks far apart on dry, level ground across many seeds', () => {
    for (const seed of ['A', 'B', 'C', 'D', 'E', 'F']) {
      for (const preset of ['earth', 'mars'] as const) {
        const p = build(seed, preset);
        const [a, b] = p.sites;
        expect(angleBetween(a, b) / DEG).toBeGreaterThan(45);
        for (const s of [a, b]) {
          expect(p.isWater(s.x, s.y, s.z)).toBe(false);
          expect(siteRoughness(p, s)).toBeLessThan(2);
        }
      }
    }
  });
});

describe('craters', () => {
  it('only removes ground, persists, and digs deeper on repeated hits', () => {
    const p = build('DIG', 'mars');
    const spot = travel({ up: p.sites[0], north: norm(v3(0, 1, 0)), east: v3() }, 0, 0.6);
    const before = p.heights.slice();
    const depths: number[] = [];
    for (let i = 0; i < 6; i++) {
      p.carve(p.surfacePoint(spot), tuning.craterRadius);
      depths.push(p.heightDir(spot));
    }
    expect(p.heights.every((h, i) => h <= before[i])).toBe(true);
    for (let i = 1; i < depths.length; i++) expect(depths[i]).toBeLessThan(depths[i - 1] - 0.5);
  });

  it('never carves under a tank or the seabed', () => {
    const p = build('DIG', 'earth');
    const site = p.sites[0];
    const under = p.heightDir(site);
    for (let i = 0; i < 8; i++) {
      p.carve(p.surfacePoint(site), 6);
      p.carve(p.surfacePoint(norm(v3(site.x + 0.05, site.y, site.z))), 6);
    }
    expect(p.heightDir(site)).toBe(under);
    const pad = Math.cos((FOOTPRINT * 0.95) / p.radius);
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const d = v3(p.dirs[i * 3], p.dirs[i * 3 + 1], p.dirs[i * 3 + 2]);
      if (dot(d, site) > pad) expect(p.heights[i]).toBe(p.base[i]);
      if (p.base[i] < 0) expect(p.heights[i]).toBe(p.base[i]);
    }
  });
});

describe('ballistics', () => {
  it('pulls towards the planet centre wherever the shot is', () => {
    const still = { ...envFor(earth), windScale: 0 };
    for (const d of [v3(1, 0, 0), v3(0, -1, 0), norm(v3(-1, 1, 1))]) {
      const hit = simulate({ p: scale(d, earth.radius + 40), v: v3(), t: 0 }, still, 0);
      expect(angleBetween(norm(hit.point), d)).toBeLessThan(0.002);
    }
  });

  it('is pushed by wind, and splashes on open water at the surface', () => {
    const lake = Array.from({ length: VERTEX_COUNT }, (_, i) => i).find((i) => earth.base[i] < -2)!;
    const d = v3(earth.dirs[lake * 3], earth.dirs[lake * 3 + 1], earth.dirs[lake * 3 + 2]);
    const drop = { p: scale(d, earth.radius + 30), v: v3(), t: 0 };
    const calm = simulate(drop, { ...envFor(earth), windScale: 0 }, 0);
    const windy = simulate(drop, { ...envFor(earth), windScale: 3 }, 0);
    expect(calm.kind).toBe('water');
    expect(dist(calm.point, v3())).toBeCloseTo(earth.radius, 1);
    expect(dist(calm.point, windy.point)).toBeGreaterThan(0.5);
  });

  it('shows no more than the first quarter of the arc in the guide', () => {
    const tank = createTank(earth, 0, 400, 0.5);
    const body = launch(
      tank.site,
      tank.frame,
      { bearing: 40, elevation: 45, power: 0.7 },
      tuning.muzzleSpeed,
    );
    const full: ReturnType<typeof v3>[] = [];
    const hit = simulate(body, envFor(earth), 0, full);
    // Asking for more than the rule allows is clamped.
    const guide = guidePath(body, envFor(earth), 0, 1);
    expect(guide.length / full.length).toBeLessThan(0.4);
    expect(guide).toEqual(full.slice(0, guide.length));
    expect(dist(guide[guide.length - 1], hit.point)).toBeGreaterThan(10);
  });

  it('keeps shot variance small and bounded', () => {
    const rng = createRng('v');
    const aim: Aim = { bearing: 90, elevation: 45, power: 0.6 };
    for (let i = 0; i < 500; i++) {
      const a = applyVariance(aim, 0.05, rng);
      expect(Math.abs(a.power / aim.power - 1)).toBeLessThanOrEqual(0.0125);
      expect(Math.abs(a.bearing - 90)).toBeLessThanOrEqual(0.7);
    }
  });

  it('deals full damage at the hull, less further out, none beyond the radius', () => {
    expect(blastDamage(0, 200, 7.5)).toBe(200);
    expect(blastDamage(HULL_RADIUS + 3, 200, 7.5)).toBeGreaterThan(blastDamage(HULL_RADIUS + 5, 200, 7.5));
    expect(blastDamage(HULL_RADIUS + 7.5, 200, 7.5)).toBe(0);
  });
});

describe('AI', () => {
  /** Mean miss over the first and fourth shots when ranging in on a stationary target. */
  function ranging(level: keyof typeof AI_PROFILES): [number, number] {
    let first = 0;
    let fourth = 0;
    const runs = 14;
    for (let n = 0; n < runs; n++) {
      const rng = createRng(`${level}${n}`);
      const profile = AI_PROFILES[level];
      const memory = createMemory(profile, rng);
      const self = createTank(n % 2 ? earth : mars, 0, 400, 0.5);
      const planet = n % 2 ? earth : mars;
      const foe = createTank(planet, 1, 400, 0.5);
      const view: AiView = {
        planet,
        gravity: planet.gravity,
        muzzleSpeed: tuning.muzzleSpeed,
        self,
        enemyDir: foe.dir,
      };
      for (let shot = 0; shot < 4; shot++) {
        const search = solveAim(view, profile, memory, rng);
        let step = search.next();
        while (!step.done) step = search.next();
        const hit = simulate(
          launch(self.site, self.frame, step.value, tuning.muzzleSpeed),
          envFor(planet),
          0,
        );
        observe(view, profile, memory, hit, rng);
        if (shot === 0) first += dist(hit.point, foe.centre) / runs;
        if (shot === 3) fourth += dist(hit.point, foe.centre) / runs;
      }
    }
    return [first, fourth];
  }

  it('opens closer at higher levels, and medium and hard walk their shots in', () => {
    const easy = ranging('easy');
    const medium = ranging('medium');
    const hard = ranging('hard');
    expect(hard[0]).toBeLessThan(medium[0]);
    expect(hard[1]).toBeLessThan(easy[1]);
    expect(easy[0]).toBeGreaterThan(5);
    expect(medium[1]).toBeLessThan(medium[0]);
    expect(hard[1]).toBeLessThan(hard[0]);
    expect(hard[1]).toBeLessThan(4);
  });
});
