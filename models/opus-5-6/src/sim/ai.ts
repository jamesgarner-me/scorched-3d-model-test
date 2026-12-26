import { traceShot, type Aim, type ShotEnv, type TankBody } from './ballistics';
import type { Rng } from './rng';
import { DEG, addScaled, angleBetween, bearingTo, clamp, cross, dot, norm, wrapDeg, type V3 } from './vec';

export type Difficulty = 'easy' | 'medium' | 'hard';

interface Skill {
  /** Typical size of the first shot's misjudgement, in world units. */
  opening: number;
  /** Share of an observed miss that is corrected next turn. */
  gain: [number, number];
  /** Hand wobble on every shot. */
  bearingNoise: number;
  powerNoise: number;
  /** How much of the displayed wind is taken into account. */
  wind: number;
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { opening: 27, gain: [0.2, 1.7], bearingNoise: 4.6, powerNoise: 0.042, wind: 0.3 },
  medium: { opening: 22, gain: [0.35, 0.65], bearingNoise: 2.3, powerNoise: 0.02, wind: 0.75 },
  hard: { opening: 14, gain: [0.7, 0.95], bearingNoise: 0.7, powerNoise: 0.006, wind: 1 },
};

/**
 * All the AI is told: the same things a player can see on screen. No variance
 * roll, no opponent aim, no landing prediction for the real shot.
 */
export interface AiView {
  env: ShotEnv;
  self: TankBody;
  target: TankBody;
}

/** One tank's AI, with its own memory of where its shots have landed. */
export class ArtilleryAi {
  /** Where to aim relative to the target, in (east, north) units at the target. */
  private offset: { e: number; n: number };
  shots = 0;

  constructor(readonly difficulty: Difficulty, private rng: Rng) {
    const s = SKILLS[difficulty];
    const a = rng.range(0, Math.PI * 2);
    const m = s.opening * rng.range(0.7, 1.25);
    this.offset = { e: Math.cos(a) * m, n: Math.sin(a) * m };
  }

  chooseAim(view: AiView): Aim {
    const s = SKILLS[this.difficulty];
    const { env, self, target } = view;
    const believed: ShotEnv = {
      ...env,
      wind: { axis: env.wind.axis, strength: env.wind.strength * s.wind },
      tanks: [self],
    };
    const { east, north } = target.frame;
    const at = norm(addScaled(addScaled(target.ground, east, this.offset.e), north, this.offset.n));
    const aim = solveAim(believed, self, at);
    return {
      bearing: wrapDeg(aim.bearing + this.rng.gauss() * s.bearingNoise),
      elevation: aim.elevation,
      power: clamp(aim.power * (1 + this.rng.gauss() * s.powerNoise), 0.1, 1),
    };
  }

  /** Learn from where our own shell visibly landed. */
  observe(target: TankBody, landed: V3 | null): void {
    this.shots++;
    const s = SKILLS[this.difficulty];
    if (!landed) {
      this.offset.e *= 0.5;
      this.offset.n *= 0.5;
      return;
    }
    const d = addScaled(landed, target.ground, -1);
    let e = dot(d, target.frame.east);
    let n = dot(d, target.frame.north);
    // A shell stopped early by a ridge says little about range: limit the lesson.
    const m = Math.hypot(e, n);
    const cap = 24;
    if (m > cap) {
      e *= cap / m;
      n *= cap / m;
    }
    const gain = this.rng.range(s.gain[0], s.gain[1]);
    this.offset.e -= e * gain;
    this.offset.n -= n * gain;
    const o = Math.hypot(this.offset.e, this.offset.n);
    if (o > 30) {
      this.offset.e *= 30 / o;
      this.offset.n *= 30 / o;
    }
  }
}

/** Signed downrange and lateral miss, in radians on the sphere. */
function missOf(self: TankBody, at: V3, side: V3, landed: V3): { along: number; across: number } {
  const l = norm(landed);
  const across = Math.asin(clamp(dot(l, side), -1, 1));
  const forward = cross(side, self.dir);
  const angle = Math.atan2(dot(l, forward), dot(l, self.dir));
  return { along: angle - angleBetween(self.dir, at), across };
}

/** Find a shot that lands on a surface direction, using the shared simulation. */
export function solveAim(env: ShotEnv, self: TankBody, at: V3): Aim {
  const base = bearingTo(self.frame, at);
  const heading = norm(addScaled(at, self.dir, -dot(at, self.dir)));
  const side = cross(self.dir, heading);
  const range = Math.max(0.05, angleBetween(self.dir, at));
  let best: Aim = { bearing: base, elevation: 50, power: 0.8 };
  let bestErr = Infinity;

  for (const elevation of [48, 40, 56, 32, 64, 72, 24]) {
    let bearing = base;
    const fire = (power: number) => {
      const { hit } = traceShot(env, self, { bearing, elevation, power });
      if (hit.kind === 'lost') return { along: 10, across: 0 };
      return missOf(self, at, side, hit.point);
    };
    const consider = (power: number, m: { along: number; across: number }) => {
      const err = Math.hypot(m.along, m.across) * env.planet.radius;
      if (err < bestErr) {
        bestErr = err;
        best = { bearing: wrapDeg(bearing), elevation, power };
      }
    };
    // Bracket by power, then bisect while steering out the sideways drift.
    let lo = 0.1;
    let hi = 0;
    for (let p = 0.2; p <= 1.0001; p += 0.1) {
      const m = fire(p);
      consider(p, m);
      if (m.along >= 0) { hi = p; break; }
      lo = p;
    }
    if (!hi) continue;
    for (let i = 0; i < 14; i++) {
      const p = (lo + hi) / 2;
      const m = fire(p);
      consider(p, m);
      if (Math.abs(m.across) < 1 && m.along < 9) {
        // `side` points left of the heading, bearing increases to the right.
        bearing += clamp(m.across / Math.sin(range) / DEG, -8, 8) * 0.8;
      }
      // Steering moves the bracket a little, so widen it slightly each time.
      const slack = (hi - lo) * 0.12;
      if (m.along >= 0) { hi = p + slack; } else { lo = p - slack; }
    }
    if (bestErr < 0.6) break;
  }
  return best;
}
