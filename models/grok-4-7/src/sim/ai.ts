import { muzzlePosition, launchVelocity, simulateTrajectory } from './physics'
import { tuning } from './tuning'
import type { Difficulty, Planet, Tank } from './types'
import { bearingTo, clamp, distance, type Vec3 } from './vec'
import { Rng } from './rng'

export type AiMemory = {
  lastMiss: Vec3 | null
  lastBearing: number
  lastElevation: number
  lastPower: number
  shots: number
}

export type AiPlan = {
  bearing: number
  elevation: number
  power: number
}

export function emptyMemory(): AiMemory {
  return {
    lastMiss: null,
    lastBearing: 0,
    lastElevation: 45,
    lastPower: 0.55,
    shots: 0,
  }
}

function scoreImpact(impact: Vec3 | null, target: Tank): number {
  if (!impact) return 1e9
  return distance(impact, target.position)
}

function evaluate(
  planet: Planet,
  shooter: Tank,
  target: Tank,
  tanks: Tank[],
  bearing: number,
  elevation: number,
  power: number,
): number {
  const ghost: Tank = { ...shooter, bearing, elevation }
  const start = muzzlePosition(ghost)
  const vel = launchVelocity(ghost, bearing, elevation, power)
  const sim = simulateTrajectory(planet, start, vel, tanks)
  return scoreImpact(sim.impact, target)
}

export function planShot(
  planet: Planet,
  shooter: Tank,
  target: Tank,
  tanks: Tank[],
  difficulty: Difficulty,
  memory: AiMemory,
  rng: Rng,
): AiPlan {
  const toward = bearingTo(shooter.position, target.position)
  const searchBearing = difficulty === 'easy' ? 18 : difficulty === 'medium' ? 10 : 6
  const bearingStep = difficulty === 'hard' ? 3 : 5
  const elevMin = 18
  const elevMax = 72
  const elevStep = difficulty === 'hard' ? 4 : 7
  const powerStep = difficulty === 'hard' ? 0.08 : 0.12

  let best: AiPlan = {
    bearing: toward,
    elevation: 45,
    power: 0.6,
  }
  let bestScore = Infinity

  const centreBearing =
    memory.shots > 0 && difficulty !== 'easy' ? memory.lastBearing : toward

  for (
    let b = centreBearing - searchBearing;
    b <= centreBearing + searchBearing;
    b += bearingStep
  ) {
    for (let e = elevMin; e <= elevMax; e += elevStep) {
      for (let p = 0.28; p <= 1.001; p += powerStep) {
        const score = evaluate(planet, shooter, target, tanks, (b + 360) % 360, e, p)
        if (score < bestScore) {
          bestScore = score
          best = { bearing: (b + 360) % 360, elevation: e, power: p }
        }
      }
    }
  }

  if (memory.lastMiss && difficulty !== 'easy') {
    const missBearing = bearingTo(shooter.position, memory.lastMiss)
    const targetBearing = toward
    let delta = targetBearing - missBearing
    if (delta > 180) delta -= 360
    if (delta < -180) delta += 360
    const walk = difficulty === 'hard' ? 0.72 : 0.45
    best.bearing = (best.bearing + delta * walk + 360) % 360
    const missDist = distance(memory.lastMiss, shooter.position)
    const targetDist = distance(target.position, shooter.position)
    if (missDist < targetDist) best.power = clamp(best.power + 0.06, 0.2, 1)
    else best.power = clamp(best.power - 0.05, 0.2, 1)
  }

  if (difficulty === 'easy') {
    best.bearing = (best.bearing + rng.signed() * 16 + 360) % 360
    best.elevation = clamp(best.elevation + rng.signed() * 12, 12, 78)
    best.power = clamp(best.power + rng.signed() * 0.18, 0.2, 1)
    if (memory.shots > 0 && rng.next() < 0.45) {
      best.bearing = (memory.lastBearing + rng.signed() * 22 + 360) % 360
      best.power = clamp(memory.lastPower + rng.signed() * 0.25, 0.2, 1)
    }
  } else if (difficulty === 'medium') {
    best.bearing = (best.bearing + rng.signed() * 5 + 360) % 360
    best.elevation = clamp(best.elevation + rng.signed() * 4, 12, 78)
    best.power = clamp(best.power + rng.signed() * 0.06, 0.2, 1)
  } else {
    best.bearing = (best.bearing + rng.signed() * 1.6 + 360) % 360
    best.elevation = clamp(best.elevation + rng.signed() * 1.4, 12, 78)
    best.power = clamp(best.power + rng.signed() * 0.025, 0.2, 1)
  }

  void tuning
  return best
}

export function rememberShot(
  memory: AiMemory,
  plan: AiPlan,
  impact: Vec3 | null,
): void {
  memory.shots += 1
  memory.lastBearing = plan.bearing
  memory.lastElevation = plan.elevation
  memory.lastPower = plan.power
  memory.lastMiss = impact
}
