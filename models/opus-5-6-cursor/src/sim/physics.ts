import type { Planet } from './planet';
import { bell, type Rng } from './rng';
import { addScaled, aimDirection, clamp, dist, frameAt, scale, v3, type Frame, type Vec3 } from './vec';

/** One fixed step for the guide, the live shot and the AI, so the three can never disagree. */
export const SIM_DT = 1 / 60;
export const MAX_FLIGHT_SECONDS = 45;

/** Turret geometry in world units, shared by the simulation and the tank model. */
export const PIVOT_HEIGHT = 1.28;
export const BARREL_LENGTH = 2.35;
export const HULL_RADIUS = 1.25;
export const HULL_CENTRE = 0.8;

export const ELEVATION_MIN = 2;
export const ELEVATION_MAX = 86;
export const POWER_MIN = 0.08;

export type Side = 0 | 1;
export const otherSide = (s: Side): Side => (s === 0 ? 1 : 0);

export interface Target {
  side: Side;
  centre: Vec3;
}

export interface SimEnv {
  planet: Planet;
  gravity: number;
  /** Multiplier on the planet's wind; 1 is the truth, the AI may believe otherwise. */
  windScale: number;
  targets: readonly Target[];
}

export interface Body {
  p: Vec3;
  v: Vec3;
  t: number;
}

export type ImpactKind = 'ground' | 'water' | 'tank' | 'lost';

export interface Impact {
  kind: ImpactKind;
  point: Vec3;
  t: number;
  side?: Side;
}

export interface Aim {
  bearing: number;
  elevation: number;
  power: number;
}

/** Launch position and velocity for an aim from a point on the surface. */
export function launch(site: Vec3, frame: Frame, aim: Aim, muzzleSpeed: number): Body {
  const d = aimDirection(frame, aim.bearing, aim.elevation);
  const pivot = addScaled(site, frame.up, PIVOT_HEIGHT);
  const speed = muzzleSpeed * clamp(aim.power, POWER_MIN, 1);
  return { p: addScaled(pivot, d, BARREL_LENGTH), v: scale(d, speed), t: 0 };
}

/**
 * Inherent dispersion. `variance` is the full spread of the landing point relative to range: range
 * goes with speed squared, so a quarter of it either way on speed gives half either way on range.
 */
export function applyVariance(aim: Aim, variance: number, rng: Rng): Aim {
  return {
    bearing: aim.bearing + bell(rng) * variance * 14,
    elevation: aim.elevation,
    power: clamp(aim.power * (1 + (bell(rng) * variance) / 4), POWER_MIN, 1.02),
  };
}

function accelerate(b: Body, env: SimEnv, out: Vec3): void {
  const { p } = b;
  const r = Math.hypot(p.x, p.y, p.z);
  const g = -env.gravity / r;
  const { windAxis: a, windStrength } = env.planet;
  const wx = (a.y * p.z - a.z * p.y) / r;
  const wy = (a.z * p.x - a.x * p.z) / r;
  const wz = (a.x * p.y - a.y * p.x) / r;
  const m = Math.hypot(wx, wy, wz);
  const w = m < 1e-6 ? 0 : (windStrength * env.windScale * Math.min(1, m * 3)) / m;
  out.x = p.x * g + wx * w;
  out.y = p.y * g + wy * w;
  out.z = p.z * g + wz * w;
}

const acc = v3();

/** Advances one step and reports the first collision, refined to a small fraction of the step. */
export function advance(b: Body, env: SimEnv, shooter: Side): Impact | null {
  const { p, v } = b;
  const x0 = p.x;
  const y0 = p.y;
  const z0 = p.z;
  // Velocity Verlet: second order, and stable over long lobs.
  accelerate(b, env, acc);
  v.x += acc.x * SIM_DT * 0.5;
  v.y += acc.y * SIM_DT * 0.5;
  v.z += acc.z * SIM_DT * 0.5;
  p.x += v.x * SIM_DT;
  p.y += v.y * SIM_DT;
  p.z += v.z * SIM_DT;
  accelerate(b, env, acc);
  v.x += acc.x * SIM_DT * 0.5;
  v.y += acc.y * SIM_DT * 0.5;
  v.z += acc.z * SIM_DT * 0.5;
  b.t += SIM_DT;

  for (const target of env.targets) {
    if (target.side === shooter && b.t < 0.6) continue;
    const c = target.centre;
    const dx = p.x - x0;
    const dy = p.y - y0;
    const dz = p.z - z0;
    const l2 = dx * dx + dy * dy + dz * dz;
    const s = clamp(((c.x - x0) * dx + (c.y - y0) * dy + (c.z - z0) * dz) / (l2 || 1), 0, 1);
    const near = v3(x0 + dx * s, y0 + dy * s, z0 + dz * s);
    if (dist(near, c) <= HULL_RADIUS) return { kind: 'tank', point: near, t: b.t, side: target.side };
  }

  const planet = env.planet;
  const r = Math.hypot(p.x, p.y, p.z);
  if (r < planet.radius + planet.maxHeight + 0.5 && submerged(planet, p.x, p.y, p.z)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (submerged(planet, x0 + (p.x - x0) * mid, y0 + (p.y - y0) * mid, z0 + (p.z - z0) * mid)) hi = mid;
      else lo = mid;
    }
    const point = v3(x0 + (p.x - x0) * hi, y0 + (p.y - y0) * hi, z0 + (p.z - z0) * hi);
    return { kind: planet.isWater(point.x, point.y, point.z) ? 'water' : 'ground', point, t: b.t };
  }
  if (b.t >= MAX_FLIGHT_SECONDS) return { kind: 'lost', point: { ...p }, t: b.t };
  return null;
}

/** True when a point is inside the ground or below open water. */
function submerged(planet: Planet, x: number, y: number, z: number): boolean {
  const r = Math.hypot(x, y, z);
  if (r <= planet.radius + planet.heightAt(x, y, z)) return true;
  return r <= planet.radius && planet.isWater(x, y, z);
}

export function simulate(body: Body, env: SimEnv, shooter: Side, path?: Vec3[]): Impact {
  const b: Body = { p: { ...body.p }, v: { ...body.v }, t: body.t };
  path?.push({ ...b.p });
  for (;;) {
    const hit = advance(b, env, shooter);
    path?.push(hit ? hit.point : { ...b.p });
    if (hit) return hit;
  }
}

/** The opening part of an arc. By construction it stops well short of the landing point. */
export function guidePath(body: Body, env: SimEnv, shooter: Side, fraction: number): Vec3[] {
  const path: Vec3[] = [];
  simulate(body, env, shooter, path);
  const f = clamp(fraction, 0, 0.25);
  let total = 0;
  for (let i = 1; i < path.length; i++) total += dist(path[i - 1], path[i]);
  let run = 0;
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    run += dist(path[i - 1], path[i]);
    if (run > total * f) break;
    out.push(path[i]);
  }
  return out;
}

export interface TankState {
  side: Side;
  /** Unit direction of the tank from the planet's centre. */
  dir: Vec3;
  frame: Frame;
  site: Vec3;
  centre: Vec3;
  bearing: number;
  elevation: number;
  lastPower: number;
  health: number;
}

export function createTank(planet: Planet, side: Side, health: number, power: number): TankState {
  const dir = planet.sites[side];
  const site = planet.surfacePoint(dir);
  return {
    side,
    dir,
    frame: frameAt(dir),
    site,
    centre: addScaled(site, dir, HULL_CENTRE),
    bearing: 0,
    elevation: 42,
    lastPower: power,
    health,
  };
}

/** Blast damage: full at the hull, falling smoothly to nothing at the blast radius. */
export function blastDamage(distanceToCentre: number, maxDamage: number, radius: number): number {
  const d = Math.max(0, distanceToCentre - HULL_RADIUS);
  if (d >= radius) return 0;
  return Math.round(maxDamage * (1 - d / radius) ** 1.25);
}
