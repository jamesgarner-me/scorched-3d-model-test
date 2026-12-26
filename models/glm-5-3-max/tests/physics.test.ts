import { describe, it, expect } from 'vitest'
import { generatePlanet } from '../src/game/planet'
import { simulate, guidePoints, shotFromAim, makeShotState, stepShot } from '../src/game/physics'
import { applyBlast } from '../src/game/blast'
import { v3, norm, dist } from '../src/game/vec3'

const SEED = 20260101
// Small, fast test planet: gravity 13, shot speeds 6–16 keep flights short
// and suborbital (circular orbit speed at the surface is ~15.3).
const GEN = {
  seed: SEED,
  presetId: 'earth' as const,
  radius: 18,
  detail: 4,
  octaves: 4,
  seaPercentile: 0.34,
  gravity: 13,
  speedMax: 16,
}

async function testWorld() {
  const planet = await generatePlanet(GEN, undefined)
  const world = {
    planet,
    gravity: 13,
    wind: v3(0, 0, 0),
    tanks: [] as { pos: ReturnType<typeof v3>; radius: number; index: number }[],
    dt: 1 / 240,
    maxTime: 30,
    escapeFactor: 3,
  }
  return { planet, world }
}

describe('ballistic simulation', () => {
  it('shots fall back to the surface under planet-centred gravity', async () => {
    const { planet, world } = await testWorld()
    const tank = planet.placements.blue
    const params = shotFromAim(tank.pos, tank.basis, 0.5, Math.PI / 4, 60, 6, 16)
    const res = simulate(params, world)
    expect(res.impact).not.toBeNull()
    expect(res.fizzle).toBe(false)
    const r = dist(res.impact!.point, v3(0, 0, 0))
    expect(r).toBeGreaterThan(planet.radius - 2)
    expect(r).toBeLessThan(planet.radius + 12)
  })

  it('gravity bends velocity toward the planet centre', async () => {
    const { world } = await testWorld()
    const s = makeShotState({ origin: v3(0, 24, 0), dir: v3(1, 0, 0), speed: 10 })
    for (let i = 0; i < 120; i++) stepShot(s, world)
    const radialV = (s.y * s.vy) / 24
    expect(radialV).toBeLessThan(0)
  })

  it('wind shifts the impact downwind', async () => {
    // A perfect-sphere world so the measurement is pure physics.
    const R = 20
    const mockPlanet = {
      radius: R,
      seaLevel: 0,
      hasWater: false,
      waterRadius: R,
      maxSurface: R,
      heightAt: () => 0,
      surfaceRadiusAt: () => R,
      normalAt: () => v3(0, 1, 0),
    } as unknown as Awaited<ReturnType<typeof testWorld>>['planet']
    const world = {
      planet: mockPlanet,
      gravity: 13,
      wind: v3(0, 0, 0),
      tanks: [] as { pos: ReturnType<typeof v3>; radius: number; index: number }[],
      dt: 1 / 240,
      maxTime: 30,
      escapeFactor: 3,
    }
    // Lofted shot from the pole along +z; the eastward wind is purely
    // cross-track, so the impact must shift toward +x.
    const params = {
      origin: v3(0, R + 1, 0),
      dir: norm(v3(0, Math.sin((30 * Math.PI) / 180), Math.cos((30 * Math.PI) / 180))),
      speed: 12,
    }
    const calm = simulate(params, world).impact
    const windy = simulate(params, { ...world, wind: v3(1.5, 0, 0) }).impact
    expect(calm).not.toBeNull()
    expect(windy).not.toBeNull()
    expect(windy!.point.x).toBeGreaterThan(calm!.point.x + 0.15)
  })

  it('detects a direct tank hit', async () => {
    const { planet, world } = await testWorld()
    const shooter = planet.placements.blue
    // Fire from high altitude along a tangent so terrain cannot intercept
    // before the collider; the tank sits directly on the ray.
    const up = shooter.basis.up
    const dir = norm(v3(1, 0.25, 0))
    const tangent = norm(v3(dir.x - up.x * (dir.x * up.x + dir.y * up.y + dir.z * up.z), dir.y - up.y * (dir.x * up.x + dir.y * up.y + dir.z * up.z), dir.z - up.z * (dir.x * up.x + dir.y * up.y + dir.z * up.z)))
    const origin = {
      x: shooter.pos.x + up.x * 10,
      y: shooter.pos.y + up.y * 10,
      z: shooter.pos.z + up.z * 10,
    }
    const near = {
      pos: v3(origin.x + tangent.x * 6, origin.y + tangent.y * 6, origin.z + tangent.z * 6),
      radius: 2.2,
      index: 0,
    }
    const res = simulate({ origin, dir: tangent, speed: 14 }, { ...world, tanks: [near] })
    expect(res.impact).not.toBeNull()
    expect(res.impact!.tankIndex).toBe(0)
  })

  it('fizzles shots that escape the planet', async () => {
    const { world } = await testWorld()
    const s = makeShotState({ origin: v3(0, 20, 0), dir: v3(0, 1, 0), speed: 400 })
    let guard = 0
    while (!s.done && guard++ < 100000) stepShot(s, world)
    expect(s.done).toBe(true)
    expect(s.fizzle).toBe(true)
  })
})

describe('trajectory guide', () => {
  it('shows only the first quarter of the arc and never the landing point', async () => {
    const { planet, world } = await testWorld()
    const tank = planet.placements.blue
    const params = shotFromAim(tank.pos, tank.basis, 1.2, Math.PI / 4, 65, 6, 16)
    const res = simulate(params, world)
    expect(res.impact).not.toBeNull()
    const pts = guidePoints(res, 0.25, 36)
    expect(pts.length).toBeGreaterThanOrEqual(6)
    const n = pts.length / 3
    const impact = res.impact!.point
    const end = v3(pts[(n - 1) * 3], pts[(n - 1) * 3 + 1], pts[(n - 1) * 3 + 2])
    // The last guide point is clearly short of the landing point.
    expect(dist(end, impact)).toBeGreaterThan(2)
  })

  it('samples at most the requested fraction of the flight steps', async () => {
    const { planet, world } = await testWorld()
    const tank = planet.placements.blue
    const params = shotFromAim(tank.pos, tank.basis, 2.0, Math.PI / 4, 70, 6, 16)
    const res = simulate(params, world)
    const pts = guidePoints(res, 0.25, 36)
    expect(pts.length).toBeGreaterThanOrEqual(6)
    // Fraction sanity: the guide never reaches the final quarter of samples.
    const totalSamples = res.points.length / 3
    expect(pts.length / 3).toBeLessThan(totalSamples * 0.26 + 2)
  })
})

describe('blast', () => {
  it('deals max damage at the centre and zero beyond the radius', () => {
    const tanks = [
      { pos: v3(0, 0, 0), alive: true },
      { pos: v3(100, 0, 0), alive: true },
    ]
    const direct = applyBlast(v3(0, 0, 0), tanks, 0, 200, 8, 1.8)
    expect(direct.damages[0]).toBe(200)
    const near = applyBlast(v3(3, 0, 0), tanks, -1, 200, 8, 1.8)
    expect(near.damages[0]).toBeGreaterThan(120)
    expect(near.damages[0]).toBeLessThan(200)
    const far = applyBlast(v3(7.9, 0, 0), tanks, -1, 200, 8, 1.8)
    expect(far.damages[0]).toBeLessThan(30)
    const outside = applyBlast(v3(8.5, 0, 0), tanks, -1, 200, 8, 1.8)
    expect(outside.damages[0]).toBe(0)
  })

  it('damage falls off monotonically with distance', () => {
    const tanks = [{ pos: v3(0, 0, 0), alive: true }]
    let prev = 201
    for (let d = 0; d < 8; d += 0.5) {
      const { damages } = applyBlast(v3(d, 0, 0), tanks, -1, 200, 8, 1.8)
      expect(damages[0]).toBeLessThanOrEqual(prev)
      prev = damages[0]
    }
  })

  it('water impacts still damage shoreline tanks', () => {
    const tank = { pos: v3(2, 0, 0), alive: true }
    const { damages } = applyBlast(v3(0, 0, 0), [tank], -1, 200, 8, 1.8)
    expect(damages[0]).toBeGreaterThan(100)
  })

  it('two strong direct hits defeat a full-health tank', () => {
    const tanks = [
      { pos: v3(0, 0, 0), alive: true },
      { pos: v3(50, 0, 0), alive: true },
    ]
    let hp = 400
    for (let i = 0; i < 2; i++) {
      const { damages } = applyBlast(v3(0, 0, 0), tanks, 0, 200, 8, 1.8)
      hp -= damages[0]
    }
    expect(hp).toBeLessThanOrEqual(0)
  })
})

describe('shared simulation consistency', () => {
  it('stepShot and simulate produce identical trajectories', async () => {
    const { world } = await testWorld()
    const tank = world.planet.placements.blue
    const params = shotFromAim(tank.pos, tank.basis, 0.9, Math.PI / 4, 58, 6, 16)
    const res = simulate(params, world)
    const s = makeShotState(params)
    let guard = 0
    while (!s.done && guard++ < 100000) stepShot(s, world)
    expect(s.steps).toBe(res.state.steps)
    expect(s.x).toBeCloseTo(res.state.x, 6)
    expect(s.y).toBeCloseTo(res.state.y, 6)
    expect(s.z).toBeCloseTo(res.state.z, 6)
  })
})
