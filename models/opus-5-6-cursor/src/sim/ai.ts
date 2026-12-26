import {
  ELEVATION_MAX,
  POWER_MIN,
  launch,
  simulate,
  type Aim,
  type Impact,
  type SimEnv,
  type TankState,
} from './physics';
import type { Planet } from './planet';
import { bell, range, type Rng } from './rng';
import { DEG, angleBetween, bearingTo, clamp, norm, wrapDeg, type Vec3 } from './vec';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface AiProfile {
  label: string;
  blurb: string;
  /** How wrong its first guess at gravity may be, as a fraction. */
  gravityError: number;
  /** Share of the displayed wind it allows for. */
  windSense: number;
  /** Fraction of an observed miss it corrects next time. Above 1 overcorrects. */
  learn: [number, number];
  bearingJitter: number;
  powerJitter: number;
  thinkSeconds: number;
}

export const AI_PROFILES: Record<Difficulty, AiProfile> = {
  easy: {
    label: 'Easy',
    blurb: 'Misreads the wind and overcorrects.',
    gravityError: 0.4,
    windSense: 0,
    learn: [0.3, 1.7],
    bearingJitter: 9,
    powerJitter: 0.075,
    thinkSeconds: 1.4,
  },
  medium: {
    label: 'Medium',
    blurb: 'Walks its shots in over several turns.',
    gravityError: 0.3,
    windSense: 0.35,
    learn: [0.32, 0.52],
    bearingJitter: 3.6,
    powerJitter: 0.032,
    thinkSeconds: 1.6,
  },
  hard: {
    label: 'Hard',
    blurb: 'Reads wind and gravity well and learns fast.',
    gravityError: 0.14,
    windSense: 0.8,
    learn: [0.7, 0.95],
    bearingJitter: 1.2,
    powerJitter: 0.01,
    thinkSeconds: 1.8,
  },
};

/** What one tank has learnt from watching its own shots land. Never shared, never carried over. */
export interface AiMemory {
  gravityBelief: number;
  /** Corrections in degrees of bearing and radians of arc. */
  bearingFix: number;
  arcFix: number;
  elevation: number | null;
  shots: number;
}

export function createMemory(profile: AiProfile, rng: Rng): AiMemory {
  const sign = rng() < 0.5 ? -1 : 1;
  return {
    gravityBelief: 1 + sign * range(rng, 0.45, 1) * profile.gravityError,
    bearingFix: 0,
    arcFix: 0,
    elevation: null,
    shots: 0,
  };
}

/** Everything an AI may look at: both tanks' positions, the terrain and the wind on the HUD. */
export interface AiView {
  planet: Planet;
  gravity: number;
  muzzleSpeed: number;
  self: Pick<TankState, 'side' | 'frame' | 'site'>;
  enemyDir: Vec3;
}

const ELEVATIONS = [44, 52, 38, 60, 67, 32, 74, 80, 26];

/**
 * Works out a shot with the same simulation the game uses, under this AI's own beliefs. Yields
 * between trial shots so a caller can spread the search over frames.
 */
export function* solveAim(
  view: AiView,
  profile: AiProfile,
  memory: AiMemory,
  rng: Rng,
): Generator<void, Aim> {
  const { planet, self, enemyDir, muzzleSpeed } = view;
  const env: SimEnv = {
    planet,
    gravity: view.gravity * memory.gravityBelief,
    windScale: profile.windSense,
    targets: [],
  };
  const wantArc = Math.max(0.05, angleBetween(self.frame.up, enemyDir) + memory.arcFix);
  const wantBearing = bearingTo(self.frame, enemyDir) + memory.bearingFix;

  const trial = (bearing: number, elevation: number, power: number): { arc: number; side: number } => {
    const hit = simulate(
      launch(self.site, self.frame, { bearing, elevation, power }, muzzleSpeed),
      env,
      self.side,
    );
    const d = norm(hit.point);
    return { arc: angleBetween(self.frame.up, d), side: wrapDeg(bearingTo(self.frame, d) - wantBearing) };
  };

  const order = [...ELEVATIONS];
  // Vary the opening elevation a little, then stick with whatever is being ranged in.
  if (memory.elevation === null) order.sort((a, b) => Math.abs(a - 46) - Math.abs(b - 46) + bell(rng) * 9);
  else order.unshift(memory.elevation);

  let best: { aim: Aim; miss: number } | null = null;
  for (const elevation of order) {
    let bearing = wantBearing;
    let power = 0.6;
    let miss = Infinity;
    for (let pass = 0; pass < 3; pass++) {
      let lo = -1;
      let hi = -1;
      const from = pass === 0 ? 0.2 : Math.max(0.2, power - 0.06);
      const to = pass === 0 ? 1 : Math.min(1, power + 0.06);
      const stride = pass === 0 ? 0.05 : 0.03;
      for (let p = from; p <= to + 1e-6; p += stride) {
        const r = trial(bearing, elevation, p);
        yield;
        if (r.arc >= wantArc) {
          hi = p;
          break;
        }
        lo = p;
      }
      if (hi < 0) {
        power = lo;
      } else {
        if (lo < 0) lo = Math.max(POWER_MIN, hi - stride);
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (trial(bearing, elevation, mid).arc >= wantArc) hi = mid;
          else lo = mid;
          yield;
        }
        power = hi;
      }
      const r = trial(bearing, elevation, power);
      const over = Math.abs(r.arc - wantArc);
      const across = Math.abs(r.side) * DEG * Math.sin(wantArc);
      miss = Math.hypot(over, across) * planet.radius;
      if (pass < 2) bearing -= clamp(r.side, -25, 25);
      yield;
    }
    if (!best || miss < best.miss) best = { aim: { bearing, elevation, power }, miss };
    if (miss < 1.6) break;
  }

  const aim = best!.aim;
  memory.elevation = aim.elevation;
  return {
    bearing: aim.bearing + bell(rng) * profile.bearingJitter,
    elevation: clamp(aim.elevation, 5, ELEVATION_MAX),
    power: clamp(aim.power * (1 + bell(rng) * profile.powerJitter), POWER_MIN, 1),
  };
}

/** Learns from where a shot was seen to land relative to the enemy. */
export function observe(view: AiView, profile: AiProfile, memory: AiMemory, impact: Impact, rng: Rng): void {
  memory.shots++;
  if (impact.kind === 'lost') {
    memory.arcFix -= 0.1;
    return;
  }
  const d = norm(impact.point);
  const wantArc = angleBetween(view.self.frame.up, view.enemyDir);
  const arcMiss = angleBetween(view.self.frame.up, d) - wantArc;
  const sideMiss = wrapDeg(bearingTo(view.self.frame, d) - bearingTo(view.self.frame, view.enemyDir));
  const rate = range(rng, ...profile.learn);
  if (arcMiss < -0.45 * wantArc) {
    // Something close by swallowed the shot: shoot over it rather than harder into it.
    memory.elevation = clamp((memory.elevation ?? 45) + 12, 20, 80);
    return;
  }
  memory.arcFix = clamp(memory.arcFix - rate * clamp(arcMiss, -0.35, 0.35), -0.8, 0.8);
  memory.bearingFix = clamp(memory.bearingFix - rate * clamp(sideMiss, -30, 30), -60, 60);
}
