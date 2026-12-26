import { tuning } from './tuning'
import type { Tank } from './types'
import { clamp, distance, type Vec3 } from './vec'

export function blastDamage(impact: Vec3, tank: Tank): number {
  if (!tank.alive) return 0
  const radius = tuning.get('blastRadius')
  const dist = distance(impact, tank.position)
  if (dist >= radius) return 0
  const t = 1 - dist / radius
  const shaped = t ** tuning.get('damageFalloff')
  return tuning.get('maxDamage') * shaped
}

export function applyDamage(tank: Tank, amount: number): number {
  const dealt = clamp(amount, 0, tank.health)
  tank.health = Math.max(0, tank.health - amount)
  if (tank.health <= 0) {
    tank.health = 0
    tank.alive = false
  }
  return dealt
}
