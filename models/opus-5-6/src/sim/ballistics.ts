import type { Planet } from './planet';
import { addScaled, aimDirection, cross, dot, len, lerpV, norm, scale, type Frame, type V3 } from './vec';

/** Wind circulates around an axis, so it is always horizontal wherever you stand. */
export interface Wind { axis: V3; strength: number }

export interface Aim { bearing: number; elevation: number; power: number }

export interface TankBody {
  id: number;
  dir: V3;
  frame: Frame;
  /** Contact point with the ground. */
  ground: V3;
  /** Centre of the hull's collision sphere. */
  hull: V3;
}

/** Everything that affects a shell. Guide, live shot and AI all use this. */
export interface ShotEnv {
  planet: Planet;
  gravity: number;
  wind: Wind;
  maxSpeed: number;
  tanks: readonly TankBody[];
}

export interface Shell { p: V3; v: V3; t: number; shooter: number; armed: boolean }

export type Hit =
  | { kind: 'terrain' | 'water'; point: V3 }
  | { kind: 'tank'; point: V3; tank: number }
  | { kind: 'lost'; point: V3 };

export const DT = 1 / 60;
export const HULL_RADIUS = 1.7;
export const HULL_HEIGHT = 0.95;
export const PIVOT_HEIGHT = 1.35;
export const BARREL_LENGTH = 2.5;
export const MIN_POWER = 0.08;
/** Shells that leave the neighbourhood count as a miss. */
const MAX_FLIGHT = 24;
const MAX_ALTITUDE_RADII = 3;

export function makeTankBody(id: number, planet: Planet, frame: Frame): TankBody {
  const ground = planet.surfacePoint(frame.up);
  return { id, dir: frame.up, frame, ground, hull: addScaled(ground, frame.up, HULL_HEIGHT) };
}

/** Horizontal wind acceleration at a position. */
export function windAt(w: Wind, p: V3): V3 {
  return scale(cross(w.axis, norm(p)), w.strength);
}

export function muzzleSpeed(maxSpeed: number, power: number): number {
  return maxSpeed * Math.max(MIN_POWER, Math.min(1, power));
}

export function launch(env: ShotEnv, tank: TankBody, aim: Aim): Shell {
  const dir = aimDirection(tank.frame, aim.bearing, aim.elevation);
  const pivot = addScaled(tank.ground, tank.frame.up, PIVOT_HEIGHT);
  return {
    p: addScaled(pivot, dir, BARREL_LENGTH),
    v: scale(dir, muzzleSpeed(env.maxSpeed, aim.power)),
    t: 0,
    shooter: tank.id,
    armed: false,
  };
}

/** Advance a shell by one fixed step; returns the hit if it struck something. */
export function stepShell(env: ShotEnv, s: Shell): Hit | null {
  const { planet, wind } = env;
  const R = planet.radius;
  const p = s.p;
  const v = s.v;
  const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
  const g = -(env.gravity * R * R) / (r * r * r);
  const w = wind.strength / r;
  const ax = p.x * g + (wind.axis.y * p.z - wind.axis.z * p.y) * w;
  const ay = p.y * g + (wind.axis.z * p.x - wind.axis.x * p.z) * w;
  const az = p.z * g + (wind.axis.x * p.y - wind.axis.y * p.x) * w;
  const h = 0.5 * DT * DT;
  const q = { x: p.x + v.x * DT + ax * h, y: p.y + v.y * DT + ay * h, z: p.z + v.z * DT + az * h };
  s.v = { x: v.x + ax * DT, y: v.y + ay * DT, z: v.z + az * DT };
  s.t += DT;

  let hit: Hit | null = null;
  for (const tank of env.tanks) {
    if (tank.id === s.shooter && !s.armed) {
      const d = addScaled(q, tank.hull, -1);
      if (len(d) > HULL_RADIUS * 2) s.armed = true;
      continue;
    }
    const f = segmentSphere(p, q, tank.hull, HULL_RADIUS);
    if (f !== null) hit = { kind: 'tank', point: lerpV(p, q, f), tank: tank.id };
  }

  if (!hit) {
    const rq = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z);
    if (rq < R + Math.max(planet.maxHeight, 0) + 0.1 && below(planet, q)) {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (below(planet, lerpV(p, q, mid))) hi = mid;
        else lo = mid;
      }
      const point = lerpV(p, q, hi);
      hit = { kind: planet.isWater(point) ? 'water' : 'terrain', point };
    } else if (s.t > MAX_FLIGHT || rq > R * MAX_ALTITUDE_RADII) {
      hit = { kind: 'lost', point: q };
    }
  }
  s.p = hit ? hit.point : q;
  return hit;
}

function below(planet: Planet, p: V3): boolean {
  const h = planet.heightAt(p.x, p.y, p.z);
  return len(p) < planet.radius + (planet.hasWater ? Math.max(h, 0) : h);
}

/** First intersection fraction of segment a-b with a sphere. */
function segmentSphere(a: V3, b: V3, c: V3, radius: number): number | null {
  const d = addScaled(b, a, -1);
  const m = addScaled(a, c, -1);
  const cc = dot(m, m) - radius * radius;
  if (cc <= 0) return 0;
  const aa = dot(d, d);
  const bb = dot(m, d);
  if (bb >= 0) return null;
  const disc = bb * bb - aa * cc;
  if (disc < 0) return null;
  const t = (-bb - Math.sqrt(disc)) / aa;
  return t <= 1 ? t : null;
}

export interface ShotTrace { hit: Hit; points: V3[]; time: number }

/** Run a whole shot. `points` holds one position per fixed step when recorded. */
export function traceShot(env: ShotEnv, tank: TankBody, aim: Aim, record = false): ShotTrace {
  const s = launch(env, tank, aim);
  const points: V3[] = record ? [s.p] : [];
  for (;;) {
    const hit = stepShell(env, s);
    if (record) points.push(s.p);
    if (hit) return { hit, points, time: s.t };
  }
}

/** The opening slice of the predicted arc. Never includes the landing point. */
export function guidePoints(env: ShotEnv, tank: TankBody, aim: Aim, fraction: number): V3[] {
  const { points } = traceShot(env, tank, aim, true);
  const n = Math.floor((points.length - 1) * Math.min(fraction, 0.25));
  return points.slice(0, n + 1);
}

/** Damage falls smoothly from full at the hull to zero at the blast radius. */
export function blastDamage(point: V3, hull: V3, maxDamage: number, blastRadius: number): number {
  const d = Math.max(0, len(addScaled(point, hull, -1)) - HULL_RADIUS);
  if (d >= blastRadius) return 0;
  return Math.round(maxDamage * (1 - Math.pow(d / blastRadius, 1.4)));
}
