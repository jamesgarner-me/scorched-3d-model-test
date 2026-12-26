import { describe, expect, it } from 'vitest'
import { applyDamage, blastDamage } from './damage'
import { generatePlanet, heightAt, isWater, placeTanks, applyCrater } from './planet'
import {
  guidePath,
  simulateTrajectory,
  launchVelocity,
  muzzlePosition,
} from './physics'
import { tuning } from './tuning'
import type { Tank } from './types'

describe('planetary artillery simulation', () => {
  it('reproduces the same planet and tank placement from a seed', () => {
    const a = generatePlanet(42, 'earth')
    const b = generatePlanet(42, 'earth')
    expect(a.radius).toBeCloseTo(b.radius)
    expect(a.wind.strength).toBeCloseTo(b.wind.strength)
    const tanksA = placeTanks(a, 42)
    const tanksB = placeTanks(b, 42)
    expect(tanksA.blue.dir.x).toBeCloseTo(tanksB.blue.dir.x)
    expect(tanksA.red.dir.z).toBeCloseTo(tanksB.red.dir.z)
  })

  it('pulls a shot toward the planet centre and keeps the guide short of impact', () => {
    const planet = generatePlanet(7, 'mars')
    const tanks = placeTanks(planet, 7)
    const start = muzzlePosition(tanks.blue)
    const vel = launchVelocity(tanks.blue, tanks.blue.bearing, 50, 0.7)
    const sim = simulateTrajectory(planet, start, vel, [tanks.blue, tanks.red])
    expect(sim.path.length).toBeGreaterThan(8)
    const guide = guidePath(planet, tanks.blue, 0.7, [tanks.blue, tanks.red])
    expect(guide.length).toBeLessThan(sim.path.length)
    expect(guide.length / sim.path.length).toBeLessThan(0.4)
    if (sim.impact) {
      const last = guide[guide.length - 1]
      const dist = Math.hypot(
        last.x - sim.impact.x,
        last.y - sim.impact.y,
        last.z - sim.impact.z,
      )
      expect(dist).toBeGreaterThan(1)
    }
  })

  it('does not carve a crater under a tank footprint, and water shots splash', () => {
    const planet = generatePlanet(99, 'earth')
    const tanks = placeTanks(planet, 99)
    const before = heightAt(planet, tanks.blue.dir, [tanks.blue, tanks.red])
    applyCrater(planet, tanks.blue.dir, [tanks.blue, tanks.red])
    const after = heightAt(planet, tanks.blue.dir, [tanks.blue, tanks.red])
    expect(after).toBeCloseTo(before)

    let waterDir = tanks.red.dir
    for (let i = 0; i < 80; i += 1) {
      const dir = {
        x: Math.sin(i),
        y: Math.cos(i * 0.7),
        z: Math.sin(i * 1.3),
      }
      const n = Math.hypot(dir.x, dir.y, dir.z)
      const unit = { x: dir.x / n, y: dir.y / n, z: dir.z / n }
      if (isWater(planet, unit)) {
        waterDir = unit
        break
      }
    }
    const craters = planet.craters.length
    const result = applyCrater(planet, waterDir, [tanks.blue, tanks.red])
    if (isWater(planet, waterDir)) {
      expect(result.cratered).toBe(false)
      expect(planet.craters.length).toBe(craters)
    }
  })

  it('falls blast damage off with distance and can finish a tank in two strong hits', () => {
    const tank: Tank = {
      id: 'blue',
      name: 'You',
      health: tuning.get('maxHealth'),
      maxHealth: tuning.get('maxHealth'),
      dir: { x: 0, y: 1, z: 0 },
      position: { x: 0, y: 50, z: 0 },
      bearing: 0,
      elevation: 45,
      lastPower: 0.5,
      alive: true,
    }
    const near = blastDamage({ x: 0, y: 50, z: 0 }, tank)
    const far = blastDamage({ x: 20, y: 50, z: 0 }, tank)
    expect(near).toBeGreaterThan(far)
    expect(far).toBe(0)
    applyDamage(tank, near)
    applyDamage(tank, near)
    expect(tank.health).toBeLessThanOrEqual(0)
  })
})
