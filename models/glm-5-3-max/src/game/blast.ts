/**
 * Blast resolution: damage falls off with distance from the impact point to
 * zero at the blast radius. Water impacts splash instead of cratering but
 * still deal full blast damage, so shoreline tanks cannot hide.
 */
import { Vec3, dist } from './vec3'

export interface BlastTank {
  pos: Vec3
  alive: boolean
}

export interface BlastOutcome {
  /** Damage per tank index, aligned with the input array. */
  damages: number[]
  /** Distance from impact to each tank. */
  distances: number[]
  /** Index of the tank directly struck, or -1. */
  directIndex: number
}

export function applyBlast(
  impact: Vec3,
  tanks: BlastTank[],
  directIndex: number,
  maxDamage: number,
  blastRadius: number,
  falloffExp: number,
): BlastOutcome {
  const damages: number[] = []
  const distances: number[] = []
  for (let i = 0; i < tanks.length; i++) {
    const tank = tanks[i]
    if (!tank.alive) {
      damages.push(0)
      distances.push(Infinity)
      continue
    }
    const d = i === directIndex ? 0 : dist(impact, tank.pos)
    distances.push(d)
    if (d >= blastRadius) {
      damages.push(0)
    } else {
      const falloff = Math.pow(1 - Math.pow(d / blastRadius, falloffExp), 1)
      damages.push(Math.round(maxDamage * falloff))
    }
  }
  return { damages, distances, directIndex }
}
