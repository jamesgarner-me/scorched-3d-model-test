import { collidePoint, surfacePoint } from './planet'
import { tuning } from './tuning'
import type { Planet, Shot, Tank } from './types'
import { add, aimDirection, length, mulAdd, normalize, scale, type Vec3 } from './vec'
import { Rng } from './rng'

export type SimResult = {
  path: Vec3[]
  impact: Vec3 | null
  inWater: boolean
  escaped: boolean
}

export function muzzlePosition(tank: Tank): Vec3 {
  const up = normalize(tank.position)
  const dir = aimDirection(up, tank.bearing, tank.elevation)
  return add(add(tank.position, scale(up, 0.85)), scale(dir, 1.35))
}

export function applyVariance(
  bearing: number,
  elevation: number,
  power: number,
  rng: Rng,
): { bearing: number; elevation: number; power: number } {
  const v = tuning.get('shotVariance')
  return {
    bearing: bearing + rng.signed() * v * 18,
    elevation: elevation + rng.signed() * v * 10,
    power: Math.max(0.05, Math.min(1, power + rng.signed() * v)),
  }
}

export function launchVelocity(
  tank: Tank,
  bearing: number,
  elevation: number,
  power: number,
): Vec3 {
  const speed =
    tuning.get('minPower') + (tuning.get('maxPower') - tuning.get('minPower')) * power
  const dir = aimDirection(normalize(tank.position), bearing, elevation)
  return scale(dir, speed)
}

export function stepShot(
  planet: Planet,
  position: Vec3,
  velocity: Vec3,
  dt: number,
): {
  position: Vec3
  velocity: Vec3
} {
  const r = Math.max(length(position), 0.001)
  const gravity = scale(position, -planet.gravity / r)
  const wind = scale(planet.wind.vector, 0.55)
  const acc = add(gravity, wind)
  const nextVel = mulAdd(velocity, acc, dt)
  const nextPos = mulAdd(position, nextVel, dt)
  return { position: nextPos, velocity: nextVel }
}

export function simulateTrajectory(
  planet: Planet,
  start: Vec3,
  velocity: Vec3,
  tanks: Tank[] = [],
  maxTime = 18,
): SimResult {
  const dt = tuning.get('physicsDt')
  let pos = { ...start }
  let vel = { ...velocity }
  const path: Vec3[] = [{ ...pos }]
  let t = 0
  while (t < maxTime) {
    const stepped = stepShot(planet, pos, vel, dt)
    pos = stepped.position
    vel = stepped.velocity
    path.push({ ...pos })
    t += dt
    const hit = collidePoint(planet, pos, tanks)
    if (hit.hit) {
      const impact = hit.inWater
        ? scale(hit.dir, planet.waterRadius)
        : surfacePoint(planet, hit.dir)
      path[path.length - 1] = impact
      return { path, impact, inWater: hit.inWater, escaped: false }
    }
    if (length(pos) > planet.radius * 4.2) {
      return { path, impact: null, inWater: false, escaped: true }
    }
  }
  return { path, impact: pos, inWater: false, escaped: false }
}

export function guidePath(
  planet: Planet,
  tank: Tank,
  power: number,
  tanks: Tank[],
): Vec3[] {
  const start = muzzlePosition(tank)
  const vel = launchVelocity(tank, tank.bearing, tank.elevation, power)
  const sim = simulateTrajectory(planet, start, vel, tanks)
  const count = Math.max(2, Math.floor(sim.path.length * tuning.get('guideFraction')))
  return sim.path.slice(0, count)
}

export function createShot(tank: Tank, power: number, rng: Rng): Shot {
  const varied = applyVariance(tank.bearing, tank.elevation, power, rng)
  const ghost: Tank = { ...tank, bearing: varied.bearing, elevation: varied.elevation }
  const position = muzzlePosition(ghost)
  const velocity = launchVelocity(ghost, varied.bearing, varied.elevation, varied.power)
  return {
    position,
    velocity,
    trail: [{ ...position }],
    age: 0,
    owner: tank.id,
  }
}

export function advanceShot(
  planet: Planet,
  shot: Shot,
  dt: number,
  tanks: Tank[],
): {
  done: boolean
  inWater: boolean
} {
  const sub = Math.max(1, Math.ceil(dt / tuning.get('physicsDt')))
  const step = dt / sub
  for (let i = 0; i < sub; i += 1) {
    const next = stepShot(planet, shot.position, shot.velocity, step)
    shot.position = next.position
    shot.velocity = next.velocity
    shot.age += step
    shot.trail.push({ ...shot.position })
    if (shot.trail.length > 240) shot.trail.shift()
    const hit = collidePoint(planet, shot.position, tanks)
    if (hit.hit) {
      shot.position = hit.inWater
        ? scale(hit.dir, planet.waterRadius)
        : surfacePoint(planet, hit.dir)
      return { done: true, inWater: hit.inWater }
    }
    if (length(shot.position) > planet.radius * 4.2 || shot.age > 18) {
      return { done: true, inWater: false }
    }
  }
  return { done: false, inWater: false }
}
