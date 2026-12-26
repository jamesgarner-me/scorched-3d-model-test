import { describe, it, expect } from 'vitest'
import { generatePlanet, TankPlacement } from '../src/game/planet'
import { simulate, shotFromAim, speedForPower } from '../src/game/physics'
import { aiSolve, updateMemory, freshMemory, AiMemory } from '../src/game/ai'
import { Rng } from '../src/game/rng'
import { v3, dist } from '../src/game/vec3'

const SEED = 424242
const SPEED_MIN = 6
const SPEED_MAX = 16
const GRAVITY = 13

async function setup(wind = v3(0, 0, 0)) {
  const planet = await generatePlanet(
    {
      seed: SEED,
      presetId: 'earth',
      radius: 18,
      detail: 4,
      octaves: 4,
      seaPercentile: 0.34,
      gravity: GRAVITY,
      speedMax: SPEED_MAX,
    },
    undefined,
  )
  const world = {
    planet,
    gravity: GRAVITY,
    wind,
    tanks: [
      { pos: planet.placements.blue.pos, radius: 1.9, index: 0 },
      { pos: planet.placements.red.pos, radius: 1.9, index: 1 },
    ],
    dt: 1 / 240,
    maxTime: 30,
    escapeFactor: 3,
  }
  return { planet, world }
}

function fireWith(
  world: Awaited<ReturnType<typeof setup>>['world'],
  shooter: TankPlacement,
  shot: { bearing: number; elevation: number; power: number },
) {
  const params = shotFromAim(shooter.pos, shooter.basis, shot.bearing, shot.elevation, shot.power, SPEED_MIN, SPEED_MAX)
  return simulate(params, world)
}

describe('AI solver', () => {
  it('hard AI walks its shots onto the target within three turns', async () => {
    const { planet, world } = await setup()
    const shooter = planet.placements.blue
    const target = planet.placements.red
    const rng = new Rng(SEED)
    const memory: AiMemory = freshMemory()
    let best = Infinity
    for (let turn = 1; turn <= 3; turn++) {
      const shot = aiSolve({
        world,
        shooter: { pos: shooter.pos, basis: shooter.basis },
        targetPos: target.pos,
        difficulty: 'hard',
        memory,
        rng,
        speedMin: SPEED_MIN,
        speedMax: SPEED_MAX,
      })
      expect(shot.power).toBeGreaterThanOrEqual(5)
      expect(shot.power).toBeLessThanOrEqual(100)
      const res = fireWith(world, shooter, shot)
      expect(res.impact).not.toBeNull()
      const miss = dist(res.impact!.point, target.pos)
      best = Math.min(best, miss)
      updateMemory(
        memory,
        shooter.pos,
        target.pos,
        res.impact!.point,
        planet.radius,
        speedForPower(shot.power, SPEED_MIN, SPEED_MAX),
        GRAVITY,
        SPEED_MIN,
        SPEED_MAX,
      )
    }
    // Within blast range (8) at least once in three tries.
    expect(best).toBeLessThan(8)
  })

  it('medium AI gets close within five turns even with wind', async () => {
    const { planet, world } = await setup(v3(0.35, 0, -0.2))
    const shooter = planet.placements.blue
    const target = planet.placements.red
    const rng = new Rng(SEED + 1)
    const memory = freshMemory()
    let best = Infinity
    for (let turn = 1; turn <= 5; turn++) {
      const shot = aiSolve({
        world,
        shooter: { pos: shooter.pos, basis: shooter.basis },
        targetPos: target.pos,
        difficulty: 'medium',
        memory,
        rng,
        speedMin: SPEED_MIN,
        speedMax: SPEED_MAX,
      })
      const res = fireWith(world, shooter, shot)
      if (res.impact) {
        best = Math.min(best, dist(res.impact.point, target.pos))
        updateMemory(
          memory,
          shooter.pos,
          target.pos,
          res.impact.point,
          planet.radius,
          speedForPower(shot.power, SPEED_MIN, SPEED_MAX),
          GRAVITY,
          SPEED_MIN,
          SPEED_MAX,
        )
      }
    }
    expect(best).toBeLessThan(8)
  }, 20000)

  it('learning corrections improve the next shot on a miss', async () => {
    const { planet, world } = await setup()
    const shooter = planet.placements.blue
    const target = planet.placements.red
    const rng = new Rng(SEED + 2)
    const shot = aiSolve({
      world,
      shooter: { pos: shooter.pos, basis: shooter.basis },
      targetPos: target.pos,
      difficulty: 'hard',
      memory: freshMemory(),
      rng,
      speedMin: SPEED_MIN,
      speedMax: SPEED_MAX,
    })
    // Force a lateral miss by offsetting the bearing.
    const offset = { ...shot, bearing: shot.bearing + 0.14 }
    const res = fireWith(world, shooter, offset)
    expect(res.impact).not.toBeNull()
    const missBefore = dist(res.impact!.point, target.pos)
    const memory = freshMemory()
    updateMemory(
      memory,
      shooter.pos,
      target.pos,
      res.impact!.point,
      planet.radius,
      speedForPower(offset.power, SPEED_MIN, SPEED_MAX),
      GRAVITY,
      SPEED_MIN,
      SPEED_MAX,
    )
    expect(memory.has).toBe(true)
    const corrected = {
      ...offset,
      bearing: offset.bearing + ((memory.bearingErrDeg * Math.PI) / 180) * 0.9,
      power: Math.max(5, Math.min(100, offset.power + memory.powerErr * 0.9)),
    }
    const res2 = fireWith(world, shooter, corrected)
    expect(res2.impact).not.toBeNull()
    const missAfter = dist(res2.impact!.point, target.pos)
    expect(missAfter).toBeLessThan(missBefore)
  })

  it('easy AI misses more than hard AI', async () => {
    const { planet, world } = await setup()
    const shooter = planet.placements.blue
    const target = planet.placements.red
    const run = (difficulty: 'easy' | 'hard'): number => {
      const rng = new Rng(SEED + 3)
      let total = 0
      for (let i = 0; i < 4; i++) {
        const shot = aiSolve({
          world,
          shooter: { pos: shooter.pos, basis: shooter.basis },
          targetPos: target.pos,
          difficulty,
          memory: freshMemory(),
          rng,
          speedMin: SPEED_MIN,
          speedMax: SPEED_MAX,
        })
        const res = fireWith(world, shooter, shot)
        total += res.impact ? dist(res.impact.point, target.pos) : 200
      }
      return total / 4
    }
    const easyMiss = run('easy')
    const hardMiss = run('hard')
    expect(easyMiss).toBeGreaterThan(hardMiss)
  })

  it('solves quickly enough for smooth play', async () => {
    const { world } = await setup()
    const shooter = world.planet.placements.blue
    const target = world.planet.placements.red
    const shot = aiSolve({
      world,
      shooter: { pos: shooter.pos, basis: shooter.basis },
      targetPos: target.pos,
      difficulty: 'hard',
      memory: freshMemory(),
      rng: new Rng(1),
      speedMin: SPEED_MIN,
      speedMax: SPEED_MAX,
    })
    expect(shot.solveMs).toBeLessThan(500)
  })
})
