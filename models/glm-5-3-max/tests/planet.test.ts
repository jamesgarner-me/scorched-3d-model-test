import { describe, it, expect } from 'vitest'
import { generatePlanet, carveCrater, makeBasis, aimDirection, bearingToward } from '../src/game/planet'
import { v3, norm, dot, angleBetween, dist } from '../src/game/vec3'

// A small, fast planet for tests. Gravity 13 with speeds 6–16 keeps every
// shot comfortably suborbital and the enemy reachable.
const mk = () =>
  generatePlanet(
    { seed: 20260101, presetId: 'earth', radius: 18, detail: 4, octaves: 4, seaPercentile: 0.34, gravity: 13, speedMax: 16 },
    undefined,
  )

describe('planet generation', () => {
  it('is deterministic for the same seed', async () => {
    const a = await mk()
    const b = await mk()
    expect(a.heights.length).toBe(b.heights.length)
    for (let i = 0; i < a.heights.length; i++) {
      expect(a.heights[i]).toBe(b.heights[i])
    }
  })

  it('produces water on the earth-like preset and a valid sea level', async () => {
    const p = await mk()
    expect(p.hasWater).toBe(true)
    let below = 0
    for (let i = 0; i < p.vertexCount; i++) if (p.heights[i] < p.seaLevel) below++
    // Sea percentile 0.34 → roughly a third submerged.
    expect(below / p.vertexCount).toBeGreaterThan(0.25)
    expect(below / p.vertexCount).toBeLessThan(0.45)
  })

  it('heightAt matches vertex heights at vertex directions', async () => {
    const p = await mk()
    for (let i = 0; i < p.vertexCount; i += 37) {
      const d = v3(p.dirs[i * 3], p.dirs[i * 3 + 1], p.dirs[i * 3 + 2])
      expect(p.heightAt(d.x, d.y, d.z)).toBeCloseTo(p.heights[i], 4)
    }
  })

  it('places tanks far apart on valid land', async () => {
    const p = await mk()
    const { blue, red } = p.placements
    const sep = angleBetween(norm(blue.pos), norm(red.pos))
    expect(sep).toBeGreaterThan((55 * Math.PI) / 180)
    expect(sep).toBeLessThan(Math.PI)
    // Both above water.
    expect(p.heightAt(blue.dir.x, blue.dir.y, blue.dir.z)).toBeGreaterThan(p.seaLevel)
    expect(p.heightAt(red.dir.x, red.dir.y, red.dir.z)).toBeGreaterThan(p.seaLevel)
    // Normals point outward.
    expect(dot(blue.normal, norm(blue.pos))).toBeGreaterThan(0.8)
    expect(dot(red.normal, norm(red.pos))).toBeGreaterThan(0.8)
  })

  it('mars-like preset has little or no water', async () => {
    const p = await generatePlanet(
      { seed: 777, presetId: 'mars', radius: 24, detail: 3, octaves: 4, seaPercentile: 0.02 },
      undefined,
    )
    let below = 0
    for (let i = 0; i < p.vertexCount; i++) if (p.heights[i] < p.seaLevel) below++
    expect(below / p.vertexCount).toBeLessThan(0.08)
  })
})

describe('crater carving', () => {
  it('lowers nearby land but never under tanks or water', async () => {
    const p = await mk()
    // Find a land impact point a little way from the blue tank.
    let impactDir = norm(v3(1, 0.3, 0.5))
    for (let i = 0; i < 400; i++) {
      const a = i * 0.61
      const d = norm(
        v3(
          p.placements.blue.dir.x + Math.cos(a) * 0.35,
          p.placements.blue.dir.y + 0.1,
          p.placements.blue.dir.z + Math.sin(a) * 0.35,
        ),
      )
      const h = p.heightAt(d.x, d.y, d.z)
      const sep = angleBetween(d, p.placements.blue.dir)
      if (h > p.seaLevel + 1.2 && sep > 0.22 && sep < 0.5) {
        impactDir = d
        break
      }
    }
    const before = Float32Array.from(p.heights)
    const res = carveCrater(p, impactDir, 4.5, 2.0, [p.placements.blue.dir, p.placements.red.dir])
    expect(res.changed.length).toBeGreaterThan(8)
    let lowered = 0
    for (const i of res.changed) {
      // Underwater vertices are never touched.
      expect(before[i]).toBeGreaterThanOrEqual(p.seaLevel)
      // Not under either tank footprint.
      const d = v3(p.dirs[i * 3], p.dirs[i * 3 + 1], p.dirs[i * 3 + 2])
      expect(angleBetween(d, p.placements.blue.dir)).toBeGreaterThan(3.4 / p.radius - 0.01)
      if (p.heights[i] < before[i]) lowered++
    }
    expect(lowered).toBeGreaterThan(5)
    expect(p.version).toBe(1)
  })

  it('is persistent — repeated carving keeps deepening', async () => {
    const p = await mk()
    const dir = norm(v3(0.3, 0.5, 0.8))
    carveCrater(p, dir, 4, 1.5, [])
    const h1 = p.heightAt(dir.x, dir.y, dir.z)
    carveCrater(p, dir, 4, 1.5, [])
    const h2 = p.heightAt(dir.x, dir.y, dir.z)
    expect(h2).toBeLessThan(h1)
    expect(p.version).toBe(2)
  })
})

describe('tank basis', () => {
  it('bearing 0 aims north and bearingToward finds the target', async () => {
    const p = await mk()
    const basis = makeBasis(p.placements.blue.normal)
    const northAim = aimDirection(basis, 0, 0)
    expect(dot(northAim, basis.north)).toBeCloseTo(1, 4)
    const bearing = bearingToward(basis, p.placements.red.pos)
    const aim = aimDirection(basis, bearing, 0.2)
    // The aim direction should point at the target's hemisphere.
    const toTarget = norm(p.placements.red.pos)
    expect(dot(aim, toTarget)).toBeGreaterThan(0.5)
  })

  it('aim direction is a unit vector for any angles', () => {
    const basis = makeBasis(v3(0.2, 0.95, 0.1))
    for (let b = 0; b < 360; b += 30) {
      for (let e = 0; e <= 90; e += 15) {
        const d = aimDirection(basis, (b * Math.PI) / 180, (e * Math.PI) / 180)
        const l = dist(d, v3(0, 0, 0))
        expect(l).toBeCloseTo(1, 5)
      }
    }
  })
})
