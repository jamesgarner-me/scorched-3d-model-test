/**
 * The one shared ballistic simulation. The trajectory guide, the live shot
 * and the AI solver all call stepShot/simulate, so they can never disagree.
 *
 * Physics: inverse-square gravity toward the planet centre (magnitude
 * `gravity` at the surface) plus a constant wind acceleration. Pure TS.
 */
import { PlanetData, TankBasis, aimDirection } from './planet'
import { Vec3, v3, add, scale, dot, norm } from './vec3'

export interface ShotParams {
  origin: Vec3
  dir: Vec3
  speed: number
}

export interface TankCollider {
  pos: Vec3
  radius: number
  index: number
}

export interface SimWorld {
  planet: PlanetData
  gravity: number
  wind: Vec3
  tanks: TankCollider[]
  dt: number
  maxTime: number
  /** Fizzle once the shot is beyond radius × this factor and receding. */
  escapeFactor: number
}

export interface ImpactInfo {
  point: Vec3
  inWater: boolean
  /** Index of the tank directly struck, or -1. */
  tankIndex: number
}

export interface ShotState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  t: number
  done: boolean
  impact: ImpactInfo | null
  fizzle: boolean
  steps: number
}

export function makeShotState(p: ShotParams): ShotState {
  return {
    x: p.origin.x,
    y: p.origin.y,
    z: p.origin.z,
    vx: p.dir.x * p.speed,
    vy: p.dir.y * p.speed,
    vz: p.dir.z * p.speed,
    t: 0,
    done: false,
    impact: null,
    fizzle: false,
    steps: 0,
  }
}

/** Muzzle position for a tank aiming along `dir` (shared by guide, AI and live shots). */
export function muzzlePosition(tankPos: Vec3, up: Vec3, dir: Vec3): Vec3 {
  return add(add(tankPos, scale(up, 1.35)), scale(dir, 2.9))
}

function surfaceAt(w: SimWorld, x: number, y: number, z: number): number {
  return w.planet.surfaceRadiusAt(x, y, z)
}

/** Advances one fixed timestep. Mutates `s`; sets done/impact when finished. */
export function stepShot(s: ShotState, w: SimWorld): void {
  if (s.done) return
  const dt = w.dt
  const r = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z) || 1
  // Inverse-square gravity: magnitude `gravity` at the surface.
  const g = (-w.gravity * w.planet.radius * w.planet.radius) / (r * r)
  // Wind lives in an atmosphere shell — it fades exponentially with
  // altitude, so low shots ride the weather while high lobs overfly it.
  const windScale = Math.exp(-Math.max(0, r - w.planet.radius) / (w.planet.radius * 0.15))
  const ax = (s.x / r) * g + w.wind.x * windScale
  const ay = (s.y / r) * g + w.wind.y * windScale
  const az = (s.z / r) * g + w.wind.z * windScale
  s.vx += ax * dt
  s.vy += ay * dt
  s.vz += az * dt
  const px = s.x
  const py = s.y
  const pz = s.z
  s.x += s.vx * dt
  s.y += s.vy * dt
  s.z += s.vz * dt
  s.t += dt
  s.steps++

  // Tank collision (cheap; only two tanks).
  for (const tank of w.tanks) {
    const dx = s.x - tank.pos.x
    const dy = s.y - tank.pos.y
    const dz = s.z - tank.pos.z
    if (dx * dx + dy * dy + dz * dz < tank.radius * tank.radius) {
      s.impact = { point: v3(s.x, s.y, s.z), inWater: false, tankIndex: tank.index }
      s.done = true
      return
    }
  }

  // Terrain/water collision — only when low enough to matter.
  const rNew = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z)
  const rOld = Math.sqrt(px * px + py * py + pz * pz)
  if (Math.min(rNew, rOld) <= w.planet.maxSurface + 1.5) {
    const fOld = rOld - surfaceAt(w, px, py, pz)
    const fNew = rNew - surfaceAt(w, s.x, s.y, s.z)
    if (fNew <= 0) {
      let axp = px, ayp = py, azp = pz // above
      let bxp = s.x, byp = s.y, bzp = s.z // below
      if (fOld <= 0) {
        // Started the step already under the surface (rare, e.g. muzzle
        // clipping a steep slope): impact at the step start.
        axp = px; ayp = py; azp = pz
        bxp = px; byp = py; bzp = pz
      }
      // Bisect for a precise crossing point.
      for (let i = 0; i < 12; i++) {
        const mx = (axp + bxp) / 2
        const my = (ayp + byp) / 2
        const mz = (azp + bzp) / 2
        const rm = Math.sqrt(mx * mx + my * my + mz * mz)
        if (rm - surfaceAt(w, mx, my, mz) > 0) {
          axp = mx; ayp = my; azp = mz
        } else {
          bxp = mx; byp = my; bzp = mz
        }
      }
      const ix = (axp + bxp) / 2
      const iy = (ayp + byp) / 2
      const iz = (azp + bzp) / 2
      const il = Math.sqrt(ix * ix + iy * iy + iz * iz) || 1
      const terrainH = w.planet.heightAt(ix / il, iy / il, iz / il)
      const inWater = w.planet.hasWater && terrainH < w.planet.seaLevel
      s.impact = { point: v3(ix, iy, iz), inWater, tankIndex: -1 }
      s.done = true
      return
    }
  }

  // Fizzle: escaped well past the planet and receding, or out of time.
  if (rNew > w.planet.radius * w.escapeFactor) {
    const radialV = (s.x * s.vx + s.y * s.vy + s.z * s.vz) / rNew
    if (radialV > 0) {
      s.done = true
      s.fizzle = true
      return
    }
  }
  if (s.t >= w.maxTime) {
    s.done = true
    s.fizzle = true
  }
}

export interface SimResult {
  state: ShotState
  impact: ImpactInfo | null
  fizzle: boolean
  time: number
  /** Flattened sampled trace [x,y,z, …] at roughly uniform step intervals. */
  points: number[]
  /** Sampling interval in steps between consecutive points. */
  every: number
}

/** Runs a shot to completion (impact, fizzle or timeout). */
export function simulate(params: ShotParams, world: SimWorld, maxPoints = 600): SimResult {
  const s = makeShotState(params)
  const points: number[] = []
  const totalStepsEst = Math.ceil(world.maxTime / world.dt)
  const every = Math.max(1, Math.ceil(totalStepsEst / maxPoints))
  let i = 0
  while (!s.done) {
    stepShot(s, world)
    if (i % every === 0) points.push(s.x, s.y, s.z)
    i++
    if (points.length > maxPoints * 3 + 8) break
  }
  return { state: s, impact: s.impact, fizzle: s.fizzle, time: s.t, points, every }
}

/**
 * Trajectory guide points: the first `fraction` of the arc (by flight time),
 * never including the landing point. Returns positions as a flat array.
 */
export function guidePoints(result: SimResult, fraction: number, maxPoints: number): number[] {
  const totalSteps = result.state.steps
  if (totalSteps <= 1 || result.points.length < 6) return result.points.slice(0, 6)
  const cutoffStep = Math.floor(totalSteps * fraction)
  const cutoffIdx = Math.floor(cutoffStep / result.every)
  // Never include the landing point: drop the last sampled point if the
  // cutoff reaches it, and always stop one sample short of the impact.
  const lastIdx = Math.min(cutoffIdx, result.points.length / 3 - 1)
  const usable = Math.max(0, lastIdx - (cutoffIdx >= result.points.length / 3 - 1 ? 1 : 0))
  const count = Math.max(2, Math.min(maxPoints, usable))
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * (usable - 1)
    const i0 = Math.floor(t)
    const i1 = Math.min(usable - 1, i0 + 1)
    const f = t - i0
    out.push(
      result.points[i0 * 3] + (result.points[i1 * 3] - result.points[i0 * 3]) * f,
      result.points[i0 * 3 + 1] + (result.points[i1 * 3 + 1] - result.points[i0 * 3 + 1]) * f,
      result.points[i0 * 3 + 2] + (result.points[i1 * 3 + 2] - result.points[i0 * 3 + 2]) * f,
    )
  }
  return out
}

/** Speed for a power percentage (0..100). */
export function speedForPower(power: number, speedMin: number, speedMax: number): number {
  return speedMin + (clampNum(power, 0, 100) / 100) * (speedMax - speedMin)
}

/**
 * Angular distance (rad) a shot at `speed` and 45° elevation travels before
 * returning to the launch radius, from the orbit geometry of the inverse-
 * square field. Used to bound tank separation so every duel is winnable.
 */
export function maxRangeAngle(speed: number, gravity: number, radius: number): number {
  const mu = gravity * radius * radius
  const eps = (speed * speed) / 2 - mu / radius
  if (eps >= 0) return Math.PI // escape — can reach anywhere
  const a = mu / (2 * -eps)
  const h = radius * speed * Math.cos(Math.PI / 4)
  const e = Math.sqrt(Math.max(0, 1 + (2 * eps * h * h) / (mu * mu)))
  const p = (h * h) / mu
  const cosT0 = p / radius / e - 1 / e
  if (e < 1e-9 || Math.abs(cosT0) > 1) return Math.PI
  const t0 = Math.acos(cosT0)
  void a
  return 2 * (Math.PI - t0)
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Convenience: build shot params from a tank basis + aim angles. */
export function shotFromAim(
  tankPos: Vec3,
  basis: TankBasis,
  bearing: number,
  elevation: number,
  power: number,
  speedMin: number,
  speedMax: number,
): ShotParams {
  const dir = aimDirection(basis, bearing, elevation)
  return {
    origin: muzzlePosition(tankPos, basis.up, dir),
    dir,
    speed: speedForPower(power, speedMin, speedMax),
  }
}

/** Tangent-frame helper used by tests and the AI. */
export function tangentForward(up: Vec3, target: Vec3): Vec3 {
  return norm(add(target, scale(up, -dot(target, up))))
}
