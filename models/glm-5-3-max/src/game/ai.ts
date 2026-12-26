/**
 * The AI opponent. It never cheats: it sees exactly what the player sees
 * (tank positions, wind on the HUD, terrain) and searches for a shot using
 * the same shared simulation the live shot and guide use. Difficulty tiers
 * control search refinement, aim error and how fast it learns from misses.
 */
import { TankBasis, aimDirection, bearingToward } from './planet'
import { SimWorld, ShotParams, simulate, muzzlePosition, speedForPower } from './physics'
import { Rng } from './rng'
import { Vec3, add, scale, dot, norm, cross, clamp, dist, DEG, RAD } from './vec3'

export type Difficulty = 'easy' | 'medium' | 'hard'

export interface AiMemory {
  has: boolean
  /** Bearing correction in degrees for the next shot at the same target. */
  bearingErrDeg: number
  /** Power correction in power-percent for the next shot. */
  powerErr: number
}

export function freshMemory(): AiMemory {
  return { has: false, bearingErrDeg: 0, powerErr: 0 }
}

export interface AiShot {
  bearing: number
  elevation: number
  power: number
  solveMs: number
}

interface DifficultySpec {
  refinePasses: number
  bearingErrorDeg: number
  powerError: number
  learnGain: number
  /** Easy sometimes massively overcorrects. */
  overcorrect: boolean
}

const SPECS: Record<Difficulty, DifficultySpec> = {
  easy: { refinePasses: 0, bearingErrorDeg: 5, powerError: 8, learnGain: 0.35, overcorrect: true },
  medium: { refinePasses: 1, bearingErrorDeg: 1.6, powerError: 3, learnGain: 0.65, overcorrect: false },
  hard: { refinePasses: 2, bearingErrorDeg: 0.45, powerError: 1, learnGain: 0.9, overcorrect: false },
}

export interface AiTank {
  pos: Vec3
  basis: TankBasis
}

export interface AiSolveContext {
  world: SimWorld
  shooter: AiTank
  targetPos: Vec3
  difficulty: Difficulty
  memory: AiMemory
  rng: Rng
  speedMin: number
  speedMax: number
}

/**
 * Solves a shot at the target. Returns bearing (rad, tank-local compass),
 * elevation (rad) and power (0..100) ready to fire with.
 */
export function aiSolve(ctx: AiSolveContext): AiShot {
  const t0 = performance.now()
  const spec = SPECS[ctx.difficulty]
  const { world, shooter, targetPos, memory, rng } = ctx
  const up = shooter.basis.up

  const powerToSpeed = (power: number) => speedForPower(power, ctx.speedMin, ctx.speedMax)

  // Base bearing: the great-circle compass bearing from the shooter to the
  // target. The search starts here and widens into bearing so wind
  // compensation falls out of the shared simulation naturally.
  const baseBearing = bearingToward(shooter.basis, targetPos)

  const buildParams = (bearingRel: number, elevation: number, power: number): ShotParams => {
    const dir = aimDirection(shooter.basis, bearingRel, elevation)
    return {
      origin: muzzlePosition(shooter.pos, up, dir),
      dir,
      speed: powerToSpeed(power),
    }
  }

  const missOf = (bearingRel: number, elevation: number, power: number): number => {
    const res = simulate(buildParams(bearingRel, elevation, power), world, 24)
    if (res.impact) {
      if (res.impact.tankIndex >= 0) return 0
      return dist(res.impact.point, targetPos)
    }
    return 99999
  }

  // Stage 1: coarse grid over bearing, elevation and power. The bearing
  // spread is wide enough that strong wind (which can drift a long Mars
  // flight by a huge distance) is compensated by the search itself.
  let bestB = baseBearing
  let bestE = (45 * Math.PI) / 180
  let bestP = 60
  let bestMiss = Infinity
  for (const bDeg of [-40, -20, 0, 20, 40]) {
    for (const e of [30, 45, 60]) {
      for (const p of [35, 55, 75, 95]) {
        const miss = missOf(baseBearing + (bDeg * Math.PI) / 180, (e * Math.PI) / 180, p)
        if (miss < bestMiss) {
          bestMiss = miss
          bestE = (e * Math.PI) / 180
          bestP = p
          bestB = baseBearing + (bDeg * Math.PI) / 180
        }
      }
    }
  }

  // Stage 2+: local refinement around the best candidate.
  const spreads: Array<[number, number, number]> = [
    [8 * RAD, 10 * RAD, 10],
    [3 * RAD, 4 * RAD, 4],
  ]
  for (let pass = 0; pass < spec.refinePasses && pass < spreads.length; pass++) {
    const [sb, se, sp] = spreads[pass]
    const curB = bestB
    const curE = bestE
    const curP = bestP
    for (const db of [-1, 0, 1]) {
      for (const de of [-1, 0, 1]) {
        for (const dp of [-1, 0, 1]) {
          if (db === 0 && de === 0 && dp === 0) continue
          const b = curB + db * sb
          const e = clamp(curE + de * se, 2 * RAD, 88 * RAD)
          const p = clamp(curP + dp * sp, 5, 100)
          const miss = missOf(b, e, p)
          if (miss < bestMiss) {
            bestMiss = miss
            bestB = b
            bestE = e
            bestP = p
          }
        }
      }
    }
  }

  // Apply learning from the previous miss — but never blindly: the fresh
  // solve already compensates wind and gravity via the shared simulation,
  // so the remembered correction is only kept when it actually sims better.
  // Easy trusts its (sometimes overcorrected) memory blindly, which is what
  // makes it miss visibly.
  if (memory.has) {
    let gain = spec.learnGain
    if (spec.overcorrect && rng.chance(0.5)) gain = 1.7
    const memB = bestB + memory.bearingErrDeg * DEG * gain
    const memP = clamp(bestP + memory.powerErr * gain, 5, 100)
    if (spec.overcorrect) {
      bestB = memB
      bestP = memP
    } else {
      const missMem = missOf(memB, bestE, memP)
      if (missMem < bestMiss) {
        bestMiss = missMem
        bestB = memB
        bestP = memP
      }
    }
  }

  // Difficulty-scaled error, drawn from the same RNG stream as the rest of
  // the match (deterministic per seed).
  bestB += rng.gauss() * spec.bearingErrorDeg * RAD
  bestP = clamp(bestP + rng.gauss() * spec.powerError, 5, 100)
  bestE = clamp(bestE + rng.gauss() * 0.3 * RAD, 2 * RAD, 88 * RAD)

  return {
    bearing: bestB,
    elevation: bestE,
    power: bestP,
    solveMs: performance.now() - t0,
  }
}

/**
 * Learns from a resolved shot: computes the bearing/power correction that
 * would have landed the previous impact on the target, for use next turn.
 */
export function updateMemory(
  memory: AiMemory,
  shooterPos: Vec3,
  targetPos: Vec3,
  impact: Vec3,
  planetRadius: number,
  shotSpeed: number,
  gravity: number,
  speedMin: number,
  speedMax: number,
): void {
  const uT = norm(targetPos)
  const fT = norm(add(shooterPos, scale(uT, -dot(shooterPos, uT)))) // toward shooter
  const rT = norm(cross(fT, uT))
  const m = add(impact, scale(targetPos, -1))
  const along = dot(m, fT) // >0 = fell short
  const crossTrack = dot(m, rT)

  // Power: flat-ground sensitivity dRange/dv ≈ 2v/g.
  const dv = (along * gravity) / (2 * Math.max(4, shotSpeed))
  memory.powerErr = clamp((dv / Math.max(1, speedMax - speedMin)) * 100, -30, 30)
  // Bearing: lateral offset as an angle at the planet's scale.
  memory.bearingErrDeg = clamp((crossTrack / planetRadius) * DEG, -12, 12)
  memory.has = true
}

/** Shot direction for an AI result. */
export function aiAimDir(basis: TankBasis, shot: AiShot): Vec3 {
  return aimDirection(basis, shot.bearing, shot.elevation)
}
