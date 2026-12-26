import { beforeAll, describe, expect, it } from 'vitest';
import { HULL_RADIUS, blastDamage, guidePoints, launch, stepShell, traceShot, windAt } from '../src/sim/ballistics';
import { generateWorldSync, MAX_SEPARATION, MIN_SEPARATION, type World } from '../src/sim/generate';
import { Match, type MatchEvent } from '../src/sim/match';
import { FOOTPRINT_INNER, gridDirections } from '../src/sim/planet';
import { TuningRegistry } from '../src/sim/tuning';
import { addScaled, angleBetween, bearingTo, deltaDeg, dist, dot, frameAt, norm, scale, type V3 } from '../src/sim/vec';

const tuning = new TuningRegistry();
let earth: World;
beforeAll(() => { earth = generateWorldSync('earth', 5, tuning); });

const newMatch = (controllers: ['human' | 'ai', 'ai'], seed = 5, preset: 'earth' | 'mars' = 'earth') =>
  new Match({ world: generateWorldSync(preset, seed, tuning), seed, difficulty: 'medium', controllers, tuning });

const findDir = (_w: World, ok: (d: V3) => boolean): V3 => {
  const D = gridDirections();
  for (let i = 0; i < D.length; i += 51) {
    const d = { x: D[i], y: D[i + 1], z: D[i + 2] };
    if (ok(d)) return d;
  }
  throw new Error('no such place');
};

describe('generation', () => {
  it('reproduces a planet from its seed, and differs between seeds', () => {
    const again = generateWorldSync('earth', 5, tuning);
    expect(again.planet.heights).toEqual(earth.planet.heights);
    expect(again.spawns).toEqual(earth.spawns);
    expect(generateWorldSync('earth', 6, tuning).planet.radius).not.toBe(earth.planet.radius);
  });
  it('puts tanks far apart on dry, level ground', () => {
    for (let s = 20; s < 26; s++) {
      for (const preset of ['earth', 'mars'] as const) {
        const w = generateWorldSync(preset, s, tuning);
        const a = angleBetween(w.spawns[0], w.spawns[1]);
        expect(a).toBeGreaterThanOrEqual(MIN_SEPARATION);
        expect(a).toBeLessThanOrEqual(MAX_SEPARATION);
        for (const d of w.spawns) {
          expect(w.planet.isWater(d)).toBe(false);
          expect(w.planet.slope(d, 1.5)).toBeLessThan(0.1);
        }
      }
    }
  });
  it('gives Earth-like water and Mars-like none', () => {
    expect(earth.planet.hasWater).toBe(true);
    expect(generateWorldSync('mars', 5, tuning).planet.hasWater).toBe(false);
  });
});

describe('ballistics', () => {
  it('pulls toward the planet centre', () => {
    const m = newMatch(['ai', 'ai']);
    const env = { ...m.env(), wind: { axis: { x: 0, y: 1, z: 0 }, strength: 0 } };
    for (const t of m.tanks) {
      const s = launch(env, t.body, { bearing: 0, elevation: 90, power: 0.5 });
      const v0 = s.v;
      stepShell(env, s);
      expect(dot(norm(addScaled(s.v, v0, -1)), t.body.dir)).toBeCloseTo(-1, 5);
    }
  });
  it('blows horizontally and pushes shells downwind', () => {
    const m = newMatch(['ai', 'ai']);
    const body = m.tanks[0].body;
    const w = windAt(m.wind, body.ground);
    expect(dot(w, body.dir)).toBeCloseTo(0, 8);
    const aim = { bearing: 0, elevation: 80, power: 0.4 };
    const still = traceShot({ ...m.env(), wind: { ...m.wind, strength: 0 } }, body, aim).hit.point;
    const windy = traceShot({ ...m.env(), wind: { ...m.wind, strength: 1 } }, body, aim).hit.point;
    expect(dot(addScaled(windy, still, -1), w)).toBeGreaterThan(0);
  });
  it('shows only the first quarter of the arc, matching the shot exactly', () => {
    const m = newMatch(['human', 'ai']);
    const body = m.tanks[0].body;
    const aim = { bearing: 40, elevation: 45, power: 0.7 };
    const full = traceShot(m.env(), body, aim, true);
    const guide = guidePoints(m.env(), body, aim, 0.9);
    expect(guide.length).toBeLessThanOrEqual(full.points.length / 4 + 1);
    expect(guide).toEqual(full.points.slice(0, guide.length));
  });
  it('scales damage from full at the hull to zero at the blast radius', () => {
    const hull = { x: 0, y: 70, z: 0 };
    const at = (d: number) => blastDamage({ x: HULL_RADIUS + d, y: 70, z: 0 }, hull, 200, 9);
    expect(at(0)).toBe(200);
    expect(at(2)).toBeGreaterThan(at(5));
    expect(at(8)).toBeGreaterThan(0);
    expect(at(9)).toBe(0);
  });
  it('measures bearings clockwise from north', () => {
    const f = frameAt(norm({ x: 1, y: 0.2, z: 0.4 }));
    expect(bearingTo(f, norm(addScaled(f.up, f.east, 0.2)))).toBeCloseTo(90, 5);
    expect(deltaDeg(350, 10)).toBeCloseTo(20);
  });
});

describe('craters', () => {
  it('only ever remove ground, and stack without a cap', () => {
    const { planet } = generateWorldSync('mars', 9, tuning);
    const d = norm({ x: 1, y: 0.1, z: 0.1 });
    const before = planet.heights.slice();
    let last = planet.height(d);
    for (let i = 0; i < 4; i++) {
      expect(planet.carve(scale(d, planet.radius), 5.5, 2.4, [])).toBe(true);
      expect(planet.height(d)).toBeLessThan(last);
      last = planet.height(d);
    }
    expect(planet.heights.every((h, i) => h <= before[i])).toBe(true);
  });
  it('never undermine a tank', () => {
    const w = generateWorldSync('mars', 9, tuning);
    const s = w.spawns[0];
    const f = frameAt(s);
    const ring = [0, 0.5, 1, 1.5, 2].map((r) => norm(addScaled(s, f.north, (r / FOOTPRINT_INNER) * 2 / w.planet.radius)));
    const before = ring.map((d) => w.planet.height(d));
    const near = norm(addScaled(s, f.north, 4 / w.planet.radius));
    for (let i = 0; i < 5; i++) {
      w.planet.carve(s, 5.5, 2.4, w.spawns);
      w.planet.carve(near, 5.5, 2.4, w.spawns);
    }
    expect(ring.map((d) => w.planet.height(d))).toEqual(before);
    expect(w.planet.height(near)).toBeLessThan(before[0] - 1);
  });
  it('leave the seabed alone and never flood land', () => {
    const w = generateWorldSync('earth', 11, tuning);
    const wet = findDir(w, (d) => w.planet.height(d) < -2);
    const h = w.planet.height(wet);
    w.planet.carve(wet, 5.5, 2.4, []);
    expect(w.planet.height(wet)).toBe(h);
    const dry = findDir(w, (d) => w.planet.height(d) > 0.5 && w.planet.height(d) < 1);
    w.planet.carve(dry, 5.5, 2.4, []);
    expect(w.planet.isWater(dry)).toBe(false);
  });
});

describe('match', () => {
  it('gives the human the first turn, locks input in flight, then hands over to the AI', () => {
    const m = newMatch(['human', 'ai']);
    m.begin();
    expect(m.phase).toBe('aiming');
    expect(m.active).toBe(0);
    m.startCharge();
    for (let i = 0; i < 60; i++) m.update(1 / 60);
    m.releaseCharge();
    expect(m.phase).toBe('flight');
    expect(m.tanks[0].lastPower).toBeCloseTo(1 / 2.2, 2);
    const b = m.tanks[0].bearing;
    m.input.left = true;
    expect(m.startCharge()).toBe(false);
    for (let i = 0; i < 4000 && m.active === 0; i++) m.update(1 / 60);
    expect(m.tanks[0].bearing).toBe(b);
    expect(m.phase).toBe('thinking');
  });
  it('cancels a charge without firing', () => {
    const m = newMatch(['human', 'ai']);
    m.begin();
    m.startCharge();
    m.update(0.5);
    m.cancelCharge();
    m.releaseCharge();
    expect(m.phase).toBe('aiming');
  });
  it('plays a demo between two independent AIs, blue first, to a single winner', () => {
    const m = newMatch(['ai', 'ai'], 7);
    const events: MatchEvent[] = [];
    m.on((e) => events.push(e));
    expect(m.tanks[0].ai).not.toBe(m.tanks[1].ai);
    m.begin();
    expect(m.startCharge()).toBe(false);
    for (let i = 0; i < 200_000 && m.phase !== 'over'; i++) m.update(1 / 60);
    const shots = events.filter((e) => e.type === 'fire').map((e) => e.tank);
    expect(shots.every((t, i) => t === i % 2)).toBe(true);
    expect(m.phase).toBe('over');
    expect(m.tanks[1 - m.winner!].health).toBe(0);
  });
  it('hurts a shoreline tank with a splash but digs no crater', () => {
    const m = newMatch(['ai', 'ai']);
    const planet = m.world.planet;
    const t = m.tanks[1];
    // Flood a cell beside the tank and drop a shell into it.
    const near = norm(addScaled(t.body.dir, t.body.frame.east, 6 / planet.radius));
    const D = gridDirections();
    for (let i = 0; i < planet.heights.length; i++) {
      const d = { x: D[i * 3], y: D[i * 3 + 1], z: D[i * 3 + 2] };
      if (dist(d, near) * planet.radius < 1.5) planet.heights[i] = -1;
    }
    m.begin();
    const before = planet.heights.slice();
    m.shell = { p: scale(near, planet.radius + 3), v: scale(near, -20), t: 1, shooter: 0, armed: true };
    (m as unknown as { shotEnv: unknown }).shotEnv = m.env();
    m.phase = 'flight';
    for (let i = 0; i < 60 && m.phase === 'flight'; i++) m.update(1 / 60);
    expect(m.lastImpact!.hit.kind).toBe('water');
    expect(m.lastImpact!.damage[1]).toBeGreaterThan(50);
    expect(planet.heights).toEqual(before);
  });
});
