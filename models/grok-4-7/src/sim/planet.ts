import { fbm } from './noise'
import { Rng } from './rng'
import { tuning } from './tuning'
import type { Crater, Planet, PresetId, Tank, Wind } from './types'
import {
  angleBetween,
  clamp,
  distance,
  length,
  normalize,
  scale,
  vec,
  type Vec3,
} from './vec'

export function surfaceRadius(planet: Planet, dir: Vec3): number {
  return planet.radius + heightAt(planet, dir)
}

export function surfacePoint(planet: Planet, dir: Vec3): Vec3 {
  const n = normalize(dir)
  return scale(n, surfaceRadius(planet, n))
}

export function baseHeight(planet: Planet, dir: Vec3): number {
  const n = normalize(dir)
  const p = scale(n, 2.15)
  const continents = fbm(planet.seed, p, 5, 2.05, 0.52)
  const ridges = Math.abs(fbm(planet.seed + 91, scale(n, 4.4), 4, 2.2, 0.5))
  const detail = fbm(planet.seed + 17, scale(n, 9.5), 3, 2.1, 0.45)
  const shaped =
    planet.preset === 'earth'
      ? continents * 0.78 + ridges * 0.28 + detail * 0.12
      : continents * 0.62 + ridges * 0.42 + detail * 0.18
  return shaped * planet.amplitude
}

export function craterDelta(planet: Planet, dir: Vec3, tanks: Tank[] = []): number {
  const n = normalize(dir)
  let delta = 0
  for (const crater of planet.craters) {
    const ang = angleBetween(n, crater.dir)
    const dist = ang * planet.radius
    if (dist >= crater.radius) continue
    const t = 1 - dist / crater.radius
    delta -= crater.depth * t * t * (3 - 2 * t)
  }
  if (delta === 0) return 0
  const footprint = tuning.get('tankFootprint')
  for (const tank of tanks) {
    if (!tank.alive) continue
    const dist = distance(scale(n, planet.radius), scale(tank.dir, planet.radius))
    if (dist < footprint) return 0
  }
  return delta
}

export function heightAt(planet: Planet, dir: Vec3, tanks: Tank[] = []): number {
  return baseHeight(planet, dir) + craterDelta(planet, dir, tanks)
}

export function isWater(planet: Planet, dir: Vec3, tanks: Tank[] = []): boolean {
  if (planet.preset !== 'earth') return false
  return heightAt(planet, dir, tanks) < planet.seaLevel
}

export function makeWind(rng: Rng, preset: PresetId, radius: number): Wind {
  const max = preset === 'earth' ? tuning.get('windEarth') : tuning.get('windMars')
  const strength = rng.range(max * 0.25, max)
  const headingDeg = rng.range(0, 360)
  const heading = (headingDeg * Math.PI) / 180
  const vector = {
    x: Math.cos(heading) * strength,
    y: rng.signed() * strength * 0.08,
    z: Math.sin(heading) * strength,
  }
  void radius
  return { vector, strength, headingDeg }
}

export function generatePlanet(
  seed: number,
  preset: PresetId,
  onProgress?: (t: number, label: string) => void,
): Planet {
  onProgress?.(0.08, 'Seeding world')
  const rng = new Rng(seed)
  const radius = rng.range(tuning.get('radiusMin'), tuning.get('radiusMax'))
  const amplitude = preset === 'earth' ? rng.range(5.2, 7.4) : rng.range(6.4, 9.2)
  const seaLevel = preset === 'earth' ? amplitude * 0.02 : -amplitude * 2
  onProgress?.(0.28, 'Raising continents')
  const gravity =
    preset === 'earth' ? tuning.get('gravityEarth') : tuning.get('gravityMars')
  const wind = makeWind(rng, preset, radius)
  onProgress?.(0.55, 'Stirring atmosphere')
  const planet: Planet = {
    seed,
    preset,
    radius,
    amplitude,
    seaLevel,
    waterRadius: radius + seaLevel,
    gravity,
    wind,
    craters: [],
  }
  onProgress?.(0.82, 'Settling crust')
  return planet
}

function randomDir(rng: Rng): Vec3 {
  const z = rng.range(-1, 1)
  const a = rng.range(0, Math.PI * 2)
  const r = Math.sqrt(1 - z * z)
  return { x: r * Math.cos(a), y: z, z: r * Math.sin(a) }
}

export function placeTanks(planet: Planet, seed: number): { blue: Tank; red: Tank } {
  const rng = new Rng(seed ^ 0x9e3779b9)
  const maxHealth = tuning.get('maxHealth')
  const picks: Vec3[] = []
  for (let i = 0; i < 400 && picks.length < 2; i += 1) {
    const dir = randomDir(rng)
    if (isWater(planet, dir)) continue
    if (heightAt(planet, dir) > planet.amplitude * 0.82) continue
    if (picks.some((p) => angleBetween(p, dir) < 1.15)) continue
    if (picks.length === 1 && angleBetween(picks[0], dir) < 1.55) continue
    picks.push(dir)
  }
  if (picks.length < 2) {
    picks[0] = normalize(vec(0.2, 0.9, 0.3))
    picks[1] = normalize(vec(-0.4, -0.7, 0.5))
  }
  const make = (id: 'blue' | 'red', dir: Vec3, name: string): Tank => ({
    id,
    name,
    health: maxHealth,
    maxHealth,
    dir,
    position: surfacePoint(planet, dir),
    bearing: 0,
    elevation: 45,
    lastPower: tuning.get('defaultPower'),
    alive: true,
  })
  const blue = make('blue', picks[0], 'Blue')
  const red = make('red', picks[1], 'Red')
  blue.bearing = 0
  red.bearing = 180
  return { blue, red }
}

export function refreshTankPositions(planet: Planet, tanks: Tank[]): void {
  for (const tank of tanks) {
    tank.position = surfacePoint(planet, tank.dir)
  }
}

export function applyCrater(
  planet: Planet,
  impactDir: Vec3,
  tanks: Tank[],
): { cratered: boolean; ms: number } {
  const t0 = performance.now()
  if (isWater(planet, impactDir, tanks)) {
    return { cratered: false, ms: performance.now() - t0 }
  }
  const crater: Crater = {
    dir: normalize(impactDir),
    radius: tuning.get('craterRadius'),
    depth: tuning.get('craterDepth'),
  }
  planet.craters.push(crater)
  refreshTankPositions(planet, tanks)
  return { cratered: true, ms: performance.now() - t0 }
}

export function terrainColour(
  planet: Planet,
  dir: Vec3,
  tanks: Tank[] = [],
): [number, number, number] {
  const h = heightAt(planet, dir, tanks)
  if (planet.preset === 'earth') {
    if (h < planet.seaLevel) {
      const deep = clamp((planet.seaLevel - h) / (planet.amplitude * 0.6), 0, 1)
      return [0.05 + deep * 0.02, 0.18 + (1 - deep) * 0.12, 0.38 + (1 - deep) * 0.18]
    }
    const land = clamp((h - planet.seaLevel) / (planet.amplitude * 0.9), 0, 1)
    if (land > 0.78) return [0.86, 0.9, 0.93]
    if (land > 0.55) return [0.42, 0.38, 0.28]
    if (land < 0.12) return [0.76, 0.7, 0.42]
    return [0.22 + land * 0.1, 0.46 - land * 0.08, 0.18]
  }
  const land = clamp((h + planet.amplitude) / (planet.amplitude * 2), 0, 1)
  if (land > 0.72) return [0.72, 0.42, 0.28]
  if (land < 0.28) return [0.38, 0.16, 0.1]
  return [0.62, 0.28, 0.16]
}

export function collidePoint(
  planet: Planet,
  position: Vec3,
  tanks: Tank[] = [],
): {
  hit: boolean
  dir: Vec3
  inWater: boolean
} {
  const r = length(position)
  const dir = normalize(position)
  const ground = surfaceRadius(planet, dir)
  const water = planet.preset === 'earth' ? planet.waterRadius : -Infinity
  const floor = Math.max(ground, water)
  if (r <= floor + 0.12) {
    const inWater = planet.preset === 'earth' && water > ground && r <= water + 0.12
    return { hit: true, dir, inWater }
  }
  void tanks
  return { hit: false, dir, inWater: false }
}

export function planetExtent(planet: Planet): number {
  return planet.radius + planet.amplitude + 4
}

export function offsetOnSurface(planet: Planet, dir: Vec3, extra: number): Vec3 {
  return scale(normalize(dir), surfaceRadius(planet, dir) + extra)
}
