/**
 * Procedural planet: an icosphere displaced by seeded fbm/ridged noise,
 * coloured per vertex, with a spatial index for O(1)-ish terrain height
 * queries, tank placement, and persistent crater carving.
 *
 * Pure TypeScript — no Three.js — so it runs headless in unit tests.
 */
import { Rng } from './rng'
import { SimplexNoise, fbm, ridged } from './noise'
import { createIcosphere } from './icosphere'
import { PRESETS, PresetId, PresetDef } from './presets'
import { tuning } from './tuning'
import { maxRangeAngle } from './physics'
import { Vec3, v3, add, scale, norm, cross, dot, clamp, angleBetween } from './vec3'

export interface TankBasis {
  up: Vec3
  north: Vec3
  east: Vec3
}

export interface TankPlacement {
  dir: Vec3
  pos: Vec3
  normal: Vec3
  basis: TankBasis
}

export interface PlanetGenParams {
  seed: number
  presetId: PresetId
  radius: number
  detail?: number
  octaves?: number
  noiseScale?: number
  continentScale?: number
  mountainAmp?: number
  seaPercentile?: number
  /** Surface gravity (defaults to the tuned preset value). */
  gravity?: number
  /** Max shot speed used to bound tank separation (defaults to tuned). */
  speedMax?: number
}

export interface PlanetData {
  seed: number
  presetId: PresetId
  radius: number
  seaLevel: number
  hasWater: boolean
  waterRadius: number
  dirs: Float32Array
  heights: Float32Array
  colors: Float32Array
  jitter: Float32Array
  steep: Float32Array
  indices: Uint32Array
  vertexCount: number
  faceCount: number
  minH: number
  maxH: number
  maxSurface: number
  placements: { blue: TankPlacement; red: TankPlacement }
  /** Bumped every time the terrain is carved so renderers can refresh. */
  version: number
  heightAt(x: number, y: number, z: number): number
  surfaceRadiusAt(x: number, y: number, z: number): number
  normalAt(x: number, y: number, z: number): Vec3
}

/* ------------------------------------------------------------------ */
/* Spatial index over faces for point-in-triangle terrain queries.    */
/* ------------------------------------------------------------------ */

const LAT_B = 36
const LON_B = 72

class SphereFaceIndex {
  private starts: Int32Array
  private items: Int32Array
  private dirs: Float32Array
  private indices: Uint32Array

  constructor(dirs: Float32Array, indices: Uint32Array) {
    this.dirs = dirs
    this.indices = indices
    const nb = LAT_B * LON_B
    const counts = new Int32Array(nb)
    const faceCount = indices.length / 3
    // Each face is registered in its (normalised) centroid bucket and the
    // buckets of its three vertices, so a query with a ±1 neighbourhood
    // always finds the containing face.
    const bucketsOf = new Int32Array(faceCount * 4)
    for (let f = 0; f < faceCount; f++) {
      const a = indices[f * 3] * 3
      const b = indices[f * 3 + 1] * 3
      const c = indices[f * 3 + 2] * 3
      let cx = dirs[a] + dirs[b] + dirs[c]
      let cy = dirs[a + 1] + dirs[b + 1] + dirs[c + 1]
      let cz = dirs[a + 2] + dirs[b + 2] + dirs[c + 2]
      const cl = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1
      cx /= cl
      cy /= cl
      cz /= cl
      bucketsOf[f * 4] = this.bucketOf(cx, cy, cz)
      bucketsOf[f * 4 + 1] = this.bucketOf(dirs[a], dirs[a + 1], dirs[a + 2])
      bucketsOf[f * 4 + 2] = this.bucketOf(dirs[b], dirs[b + 1], dirs[b + 2])
      bucketsOf[f * 4 + 3] = this.bucketOf(dirs[c], dirs[c + 1], dirs[c + 2])
      const seen = new Set<number>()
      for (let k = 0; k < 4; k++) {
        const bucket = bucketsOf[f * 4 + k]
        if (seen.has(bucket)) continue
        seen.add(bucket)
        counts[bucket]++
      }
    }
    this.starts = new Int32Array(nb + 1)
    let acc = 0
    for (let i = 0; i < nb; i++) {
      this.starts[i] = acc
      acc += counts[i]
    }
    this.starts[nb] = acc
    this.items = new Int32Array(acc)
    const cursor = Int32Array.from(this.starts.subarray(0, nb))
    for (let f = 0; f < faceCount; f++) {
      const seen = new Set<number>()
      for (let k = 0; k < 4; k++) {
        const bucket = bucketsOf[f * 4 + k]
        if (seen.has(bucket)) continue
        seen.add(bucket)
        this.items[cursor[bucket]++] = f
      }
    }
  }

  private bucketOf(x: number, y: number, z: number): number {
    const lat = Math.acos(clamp(y, -1, 1)) / Math.PI
    let li = Math.min(LAT_B - 1, Math.floor(lat * LAT_B))
    if (li < 0) li = 0
    const lon = (Math.atan2(z, x) + Math.PI) / (2 * Math.PI)
    let lo = Math.floor(lon * LON_B) % LON_B
    if (lo < 0) lo += LON_B
    return li * LON_B + lo
  }

  /** Finds the face containing the unit direction; -1 if not found. */
  findFace(x: number, y: number, z: number): number {
    const lat = Math.acos(clamp(y, -1, 1)) / Math.PI
    let li = Math.min(LAT_B - 1, Math.floor(lat * LAT_B))
    if (li < 0) li = 0
    const lon = (Math.atan2(z, x) + Math.PI) / (2 * Math.PI)
    let lo = Math.floor(lon * LON_B) % LON_B
    if (lo < 0) lo += LON_B
    for (let dli = -1; dli <= 1; dli++) {
      const rl = li + dli
      if (rl < 0 || rl >= LAT_B) continue
      for (let dlo = -1; dlo <= 1; dlo++) {
        const ro = (lo + dlo + LON_B) % LON_B
        const b = rl * LON_B + ro
        for (let i = this.starts[b]; i < this.starts[b + 1]; i++) {
          const f = this.items[i]
          if (this.pointInFace(f, x, y, z)) return f
        }
      }
    }
    return -1
  }

  private pointInFace(f: number, px: number, py: number, pz: number): boolean {
    const d = this.dirs
    const ix = this.indices
    const a = ix[f * 3] * 3
    const b = ix[f * 3 + 1] * 3
    const c = ix[f * 3 + 2] * 3
    // Sides of the three great-circle edges.
    const s1 =
      (d[a + 1] * d[b + 2] - d[a + 2] * d[b + 1]) * px +
      (d[a + 2] * d[b] - d[a] * d[b + 2]) * py +
      (d[a] * d[b + 1] - d[a + 1] * d[b]) * pz
    const s2 =
      (d[b + 1] * d[c + 2] - d[b + 2] * d[c + 1]) * px +
      (d[b + 2] * d[c] - d[b] * d[c + 2]) * py +
      (d[b] * d[c + 1] - d[b + 1] * d[c]) * pz
    const s3 =
      (d[c + 1] * d[a + 2] - d[c + 2] * d[a + 1]) * px +
      (d[c + 2] * d[a] - d[c] * d[a + 2]) * py +
      (d[c] * d[a + 1] - d[c + 1] * d[a]) * pz
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)
  }
}

/* ------------------------------------------------------------------ */
/* Colour ramp                                                         */
/* ------------------------------------------------------------------ */

function rampColour(
  stops: { h: number; c: [number, number, number] }[],
  h: number,
  out: [number, number, number],
): void {
  if (h <= stops[0].h) {
    out[0] = stops[0].c[0]
    out[1] = stops[0].c[1]
    out[2] = stops[0].c[2]
    return
  }
  for (let i = 1; i < stops.length; i++) {
    if (h <= stops[i].h) {
      const a = stops[i - 1]
      const b = stops[i]
      const t = (h - a.h) / (b.h - a.h || 1)
      out[0] = a.c[0] + (b.c[0] - a.c[0]) * t
      out[1] = a.c[1] + (b.c[1] - a.c[1]) * t
      out[2] = a.c[2] + (b.c[2] - a.c[2]) * t
      return
    }
  }
  const last = stops[stops.length - 1].c
  out[0] = last[0]
  out[1] = last[1]
  out[2] = last[2]
}

/**
 * Paints one terrain vertex into `colors`. Shared by generation and crater
 * recolouring so carved ground wears the right palette immediately.
 */
export function paintTerrainVertex(
  preset: PresetDef,
  dirs: Float32Array,
  heights: Float32Array,
  jitter: Float32Array,
  steep: Float32Array,
  seaLevel: number,
  i: number,
  colors: Float32Array,
): void {
  const tmp: [number, number, number] = [0, 0, 0]
  const h = heights[i] - seaLevel
  rampColour(preset.stops, h, tmp)
  let r = tmp[0]
  let g = tmp[1]
  let b = tmp[2]
  const s = steep[i]
  if (s > 0.28) {
    const w = Math.min(1, (s - 0.28) / 0.4) * 0.75
    r = r * (1 - w) + preset.cliff[0] * w
    g = g * (1 - w) + preset.cliff[1] * w
    b = b * (1 - w) + preset.cliff[2] * w
  }
  if (preset.hasSnow) {
    const lat = Math.abs(dirs[i * 3 + 1])
    const snowT = clamp(
      (h - preset.snowLine) / 2 + clamp((lat - preset.snowLatitude) / 0.18, 0, 1) * 1.4,
      0,
      1,
    )
    if (snowT > 0) {
      r = r * (1 - snowT) + 0.93 * snowT
      g = g * (1 - snowT) + 0.95 * snowT
      b = b * (1 - snowT) + 0.98 * snowT
    }
  }
  const j = 1 + jitter[i] * 0.055
  colors[i * 3] = clamp(r * j, 0, 1)
  colors[i * 3 + 1] = clamp(g * j, 0, 1)
  colors[i * 3 + 2] = clamp(b * j, 0, 1)
}

/* ------------------------------------------------------------------ */
/* Generation                                                          */
/* ------------------------------------------------------------------ */

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface GenProgress {
  (fraction: number, label: string): void
}

export async function generatePlanet(
  params: PlanetGenParams,
  onProgress?: GenProgress,
): Promise<PlanetData> {
  const t0 = performance.now()
  const preset = PRESETS[params.presetId]
  const detail = params.detail ?? tuning.get('planetDetail')
  const octaves = params.octaves ?? tuning.get('noiseOctaves')
  const noiseScale = params.noiseScale ?? tuning.get('noiseScale')
  const continentScale = params.continentScale ?? tuning.get('continentScale')
  const mountainAmp = params.mountainAmp ?? tuning.get('mountainAmp')
  const seaPercentile = params.seaPercentile ?? (params.presetId === 'earth' ? tuning.get('seaPercentileEarth') : tuning.get('seaPercentileMars'))

  const rng = new Rng(params.seed)
  const noiseA = new SimplexNoise(new Rng(params.seed ^ 0x1234567))
  const noiseB = new SimplexNoise(new Rng(params.seed ^ 0x89abcd))
  const noiseC = new SimplexNoise(new Rng(params.seed ^ 0x517cc1b7))

  const stage = async (frac: number, label: string, work?: () => void) => {
    const start = performance.now()
    if (work) work()
    // Keep the loading screen visible and animated even on fast machines.
    const elapsed = performance.now() - start
    if (elapsed < 130) await delay(130 - elapsed)
    onProgress?.(frac, label)
  }

  let mesh: { positions: Float32Array; indices: Uint32Array }
  await stage(0.08, 'Weaving the world frame…', () => {
    mesh = createIcosphere(detail)
  })
  const dirs = mesh!.positions
  const indices = mesh!.indices
  const vertexCount = dirs.length / 3

  const heights = new Float32Array(vertexCount)
  const jitter = new Float32Array(vertexCount)
  const steep = new Float32Array(vertexCount)
  const colors = new Float32Array(vertexCount * 3)

  // --- Heightfield ---------------------------------------------------
  const cFreq = continentScale * noiseScale
  const dFreq = noiseScale * 2.3
  const mFreq = noiseScale * 1.35
  const relief = preset.relief
  const CHUNK = 4096
  let done = 0
  while (done < vertexCount) {
    const end = Math.min(vertexCount, done + CHUNK)
    const start = performance.now()
    for (let i = done; i < end; i++) {
      const dx = dirs[i * 3]
      const dy = dirs[i * 3 + 1]
      const dz = dirs[i * 3 + 2]
      const continent = fbm(noiseA, dx * cFreq, dy * cFreq, dz * cFreq, Math.min(4, octaves))
      const detailN = fbm(noiseB, dx * dFreq, dy * dFreq, dz * dFreq, octaves)
      const mountains = ridged(noiseC, dx * mFreq, dy * mFreq, dz * mFreq, Math.min(5, octaves))
      const mask = clamp((continent + 0.25) * 1.6, 0, 1)
      const h =
        continent * 3.1 * relief +
        detailN * 1.15 * relief +
        mask * mountains * 6.2 * relief * mountainAmp
      heights[i] = h
      jitter[i] = rng.next() * 2 - 1
    }
    done = end
    const elapsed = performance.now() - start
    if (elapsed < 60) await delay(60 - elapsed)
    onProgress?.(0.08 + 0.5 * (done / vertexCount), 'Raising continents and carving oceans…')
  }

  // --- Sea level -----------------------------------------------------
  const sorted = Float32Array.from(heights).sort()
  const seaLevel = sorted[Math.floor(clamp(seaPercentile, 0, 0.99) * (vertexCount - 1))]
  const hasWater = seaLevel > sorted[0] + 0.01
  let minH = sorted[0]
  let maxH = sorted[vertexCount - 1]

  // --- Spatial index ---------------------------------------------------
  let index: SphereFaceIndex | null = null
  await stage(0.66, 'Indexing the terrain…', () => {
    index = new SphereFaceIndex(dirs, indices)
  })

  const heightAt = (x: number, y: number, z: number): number => {
    const l = Math.sqrt(x * x + y * y + z * z) || 1
    const f = index!.findFace(x / l, y / l, z / l)
    if (f < 0) {
      // Fallback: nearest vertex (rare, e.g. exactly at a pole).
      let best = -1
      let bestDot = -2
      for (let i = 0; i < vertexCount; i++) {
        const d = dirs[i * 3] * x + dirs[i * 3 + 1] * y + dirs[i * 3 + 2] * z
        if (d > bestDot) {
          bestDot = d
          best = i
        }
      }
      return best >= 0 ? heights[best] : 0
    }
    const a = indices[f * 3]
    const b = indices[f * 3 + 1]
    const c = indices[f * 3 + 2]
    const ax = dirs[a * 3]
    const ay = dirs[a * 3 + 1]
    const az = dirs[a * 3 + 2]
    const bx = dirs[b * 3]
    const by = dirs[b * 3 + 1]
    const bz = dirs[b * 3 + 2]
    const cx = dirs[c * 3]
    const cy = dirs[c * 3 + 1]
    const cz = dirs[c * 3 + 2]
    // Barycentric interpolation in the triangle plane.
    const v0x = bx - ax, v0y = by - ay, v0z = bz - az
    const v1x = cx - ax, v1y = cy - ay, v1z = cz - az
    const v2x = x / l - ax, v2y = y / l - ay, v2z = z / l - az
    const d00 = v0x * v0x + v0y * v0y + v0z * v0z
    const d01 = v0x * v1x + v0y * v1y + v0z * v1z
    const d11 = v1x * v1x + v1y * v1y + v1z * v1z
    const d20 = v2x * v0x + v2y * v0y + v2z * v0z
    const d21 = v2x * v1x + v2y * v1y + v2z * v1z
    const denom = d00 * d11 - d01 * d01 || 1e-9
    const u = (d11 * d20 - d01 * d21) / denom
    const v = (d00 * d21 - d01 * d20) / denom
    const w = 1 - u - v
    return heights[a] * Math.max(0, w) + heights[b] * Math.max(0, u) + heights[c] * Math.max(0, v)
  }

  const surfaceRadiusAt = (x: number, y: number, z: number): number => {
    const h = heightAt(x, y, z)
    return params.radius + Math.max(h, hasWater ? seaLevel : h)
  }

  const normalAt = (x: number, y: number, z: number): Vec3 => {
    const l = Math.sqrt(x * x + y * y + z * z) || 1
    const dx = x / l, dy = y / l, dz = z / l
    // Tangent basis at the direction.
    let t1x = -dz, t1y = 0, t1z = dx
    const t1l = Math.sqrt(t1x * t1x + t1y * t1y + t1z * t1z)
    if (t1l < 1e-6) {
      t1x = 1; t1y = 0; t1z = 0
    } else {
      t1x /= t1l; t1z /= t1l
    }
    const t2x = dy * t1z - dz * t1y
    const t2y = dz * t1x - dx * t1z
    const t2z = dx * t1y - dy * t1x
    const e = 0.012
    const h0 = heightAt(dx, dy, dz)
    const h1 = heightAt(dx + t1x * e, dy + t1y * e, dz + t1z * e)
    const h2 = heightAt(dx + t2x * e, dy + t2y * e, dz + t2z * e)
    const R = params.radius
    const p0x = dx * (R + h0), p0y = dy * (R + h0), p0z = dz * (R + h0)
    const p1x = (dx + t1x * e) * (R + h1), p1y = (dy + t1y * e) * (R + h1), p1z = (dz + t1z * e) * (R + h1)
    const p2x = (dx + t2x * e) * (R + h2), p2y = (dy + t2y * e) * (R + h2), p2z = (dz + t2z * e) * (R + h2)
    const e1x = p1x - p0x, e1y = p1y - p0y, e1z = p1z - p0z
    const e2x = p2x - p0x, e2y = p2y - p0y, e2z = p2z - p0z
    let nx = e1y * e2z - e1z * e2y
    let ny = e1z * e2x - e1x * e2z
    let nz = e1x * e2y - e1y * e2x
    if (nx * dx + ny * dy + nz * dz < 0) {
      nx = -nx; ny = -ny; nz = -nz
    }
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
    return v3(nx / nl, ny / nl, nz / nl)
  }

  // --- Tank placement -------------------------------------------------
  const seaMargin = 0.8
  const slopeOK = (dir: Vec3): boolean => dot(normalAt(dir.x, dir.y, dir.z), dir) > 0.86
  const landOK = (dir: Vec3): boolean => {
    const h = heightAt(dir.x, dir.y, dir.z)
    return hasWater ? h > seaLevel + seaMargin : h > minH + 0.4
  }
  let blueDir: Vec3 | null = null
  let redDir: Vec3 | null = null
  await stage(0.74, 'Scouting landing sites…', () => {
    for (let i = 0; i < 600 && !blueDir; i++) {
      const d = rng.sphereDir()
      if (landOK(d) && slopeOK(d)) blueDir = d
    }
    if (!blueDir) blueDir = rng.sphereDir()
    // Bound separation by the maximum ballistic range so the enemy is always
    // reachable at full power (curvature included).
    const gravity =
      params.gravity ?? tuning.get(params.presetId === 'earth' ? 'gravityEarth' : 'gravityMars')
    const rawSpeedMax =
      params.speedMax ?? tuning.get('speedMax')
    const speedMax = Math.min(rawSpeedMax, Math.sqrt(2 * gravity * params.radius) * 0.82)
    const travel = maxRangeAngle(speedMax, gravity, params.radius)
    const maxSep = Math.min((155 * Math.PI) / 180, Math.max((40 * Math.PI) / 180, travel * 0.85))
    const minSep = Math.min((100 * Math.PI) / 180, maxSep * 0.72)
    for (let pass = 0; pass < 3 && !redDir; pass++) {
      const lo = pass === 0 ? minSep : minSep * (0.7 - pass * 0.2)
      const hi = pass === 0 ? maxSep : Math.PI - 0.05
      for (let i = 0; i < 900 && !redDir; i++) {
        const d = rng.sphereDir()
        const sep = angleBetween(d, blueDir)
        if (sep >= lo && sep <= hi && landOK(d) && slopeOK(d)) redDir = d
      }
    }
    if (!redDir) {
      // Guaranteed fallback: antipode-ish of blue, nudged to the nearest valid spot.
      redDir = norm(v3(-blueDir.x, -blueDir.y, -blueDir.z))
      for (let i = 0; i < 300; i++) {
        const d = norm(add(redDir, scale(v3(rng.gauss(), rng.gauss(), rng.gauss()), 0.3)))
        if (landOK(d) && slopeOK(d)) {
          redDir = d
          break
        }
      }
    }
  })

  // --- Flatten terrain under tanks ------------------------------------
  await stage(0.82, 'Levelling gun platforms…', () => {
    for (const dir of [blueDir!, redDir!]) {
      const target = heightAt(dir.x, dir.y, dir.z) - 0.12
      const flatR = 2.8 / params.radius
      const cosFlat = Math.cos(flatR * 1.6)
      for (let i = 0; i < vertexCount; i++) {
        const d = dirs[i * 3] * dir.x + dirs[i * 3 + 1] * dir.y + dirs[i * 3 + 2] * dir.z
        if (d < cosFlat) continue
        const ang = Math.acos(clamp(d, -1, 1))
        const t = clamp(1 - ang / flatR, 0, 1)
        const w = t * t * (3 - 2 * t)
        heights[i] = heights[i] * (1 - w) + target * w
      }
    }
    minH = Infinity
    maxH = -Infinity
    for (let i = 0; i < vertexCount; i++) {
      if (heights[i] < minH) minH = heights[i]
      if (heights[i] > maxH) maxH = heights[i]
    }
  })

  const makePlacement = (dir: Vec3): TankPlacement => {
    const h = heightAt(dir.x, dir.y, dir.z)
    const pos = scale(dir, params.radius + h)
    const normal = normalAt(dir.x, dir.y, dir.z)
    return { dir, pos, normal, basis: makeBasis(normal) }
  }

  // --- Steepness + colours ---------------------------------------------
  await stage(0.9, 'Painting the terrain…', () => {
    // Steepness from accumulated face normals.
    const nx = new Float32Array(vertexCount)
    const ny = new Float32Array(vertexCount)
    const nz = new Float32Array(vertexCount)
    for (let f = 0; f < indices.length; f += 3) {
      const a = indices[f] * 3
      const b = indices[f + 1] * 3
      const c = indices[f + 2] * 3
      const ax = dirs[a] * (params.radius + heights[indices[f]])
      const ay = dirs[a + 1] * (params.radius + heights[indices[f]])
      const az = dirs[a + 2] * (params.radius + heights[indices[f]])
      const bx = dirs[b] * (params.radius + heights[indices[f + 1]])
      const by = dirs[b + 1] * (params.radius + heights[indices[f + 1]])
      const bz = dirs[b + 2] * (params.radius + heights[indices[f + 1]])
      const cx = dirs[c] * (params.radius + heights[indices[f + 2]])
      const cy = dirs[c + 1] * (params.radius + heights[indices[f + 2]])
      const cz = dirs[c + 2] * (params.radius + heights[indices[f + 2]])
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
      const fx = e1y * e2z - e1z * e2y
      const fy = e1z * e2x - e1x * e2z
      const fz = e1x * e2y - e1y * e2x
      nx[indices[f]] += fx; ny[indices[f]] += fy; nz[indices[f]] += fz
      nx[indices[f + 1]] += fx; ny[indices[f + 1]] += fy; nz[indices[f + 1]] += fz
      nx[indices[f + 2]] += fx; ny[indices[f + 2]] += fy; nz[indices[f + 2]] += fz
    }
    for (let i = 0; i < vertexCount; i++) {
      const nl = Math.sqrt(nx[i] * nx[i] + ny[i] * ny[i] + nz[i] * nz[i]) || 1
      const radial = (nx[i] * dirs[i * 3] + ny[i] * dirs[i * 3 + 1] + nz[i] * dirs[i * 3 + 2]) / nl
      steep[i] = clamp(1 - Math.abs(radial), 0, 1)
    }
  })

  const paintVertex = (i: number): void => {
    paintTerrainVertex(preset, dirs, heights, jitter, steep, seaLevel, i, colors)
  }

  await new Promise<void>((resolve) => {
    let i = 0
    const step = () => {
      const end = Math.min(vertexCount, i + 8192)
      for (; i < end; i++) paintVertex(i)
      onProgress?.(0.9 + 0.098 * (i / vertexCount), 'Painting the terrain…')
      if (i < vertexCount) setTimeout(step, 0)
      else resolve()
    }
    setTimeout(step, 0)
  })

  const planet: PlanetData = {
    seed: params.seed,
    presetId: params.presetId,
    radius: params.radius,
    seaLevel,
    hasWater,
    waterRadius: params.radius + seaLevel,
    dirs,
    heights,
    colors,
    jitter,
    steep,
    indices,
    vertexCount,
    faceCount: indices.length / 3,
    minH,
    maxH,
    maxSurface: params.radius + maxH,
    placements: { blue: makePlacement(blueDir!), red: makePlacement(redDir!) },
    version: 0,
    heightAt,
    surfaceRadiusAt,
    normalAt,
  }
  onProgress?.(1, 'World ready')
  void t0
  return planet
}

/* ------------------------------------------------------------------ */
/* Crater carving                                                      */
/* ------------------------------------------------------------------ */

export interface CarveResult {
  ms: number
  changed: number[]
}

/**
 * Carves a persistent crater into the terrain. Vertices under a tank
 * footprint and vertices below sea level are never touched, and a subtle
 * rim is raised around the bowl.
 */
export function carveCrater(
  planet: PlanetData,
  impactDir: Vec3,
  craterRadius: number,
  depth: number,
  protectedDirs: Vec3[],
  footprintUnits = 3.4,
): CarveResult {
  const t0 = performance.now()
  const changed: number[] = []
  const angRad = craterRadius / planet.radius
  const cosOuter = Math.cos(angRad * 1.25)
  const footAng = footprintUnits / planet.radius
  const cosFoot = Math.cos(footAng)
  const dirs = planet.dirs
  const heights = planet.heights
  const sea = planet.seaLevel
  const hasWater = planet.hasWater

  for (let i = 0; i < planet.vertexCount; i++) {
    const d = dirs[i * 3] * impactDir.x + dirs[i * 3 + 1] * impactDir.y + dirs[i * 3 + 2] * impactDir.z
    if (d < cosOuter) continue
    // Never carve under a tank.
    let protectedV = false
    for (const p of protectedDirs) {
      if (dirs[i * 3] * p.x + dirs[i * 3 + 1] * p.y + dirs[i * 3 + 2] * p.z > cosFoot) {
        protectedV = true
        break
      }
    }
    if (protectedV) continue
    // Never carve through water (underwater vertices stay put).
    if (hasWater && heights[i] < sea) continue

    const ang = Math.acos(clamp(d, -1, 1))
    const t = ang / angRad
    if (t < 1) {
      const bowl = Math.pow(1 - t * t, 1.6)
      heights[i] -= depth * bowl
      changed.push(i)
    } else if (t < 1.25) {
      const rim = 1 - (t - 1) / 0.25
      heights[i] += depth * 0.22 * rim * rim
      changed.push(i)
    }
  }
  if (changed.length > 0) {
    // Recolour carved vertices with the shared palette so fresh craters
    // expose the right rock immediately.
    const preset = PRESETS[planet.presetId]
    for (const i of changed) {
      paintTerrainVertex(
        preset,
        planet.dirs,
        planet.heights,
        planet.jitter,
        planet.steep,
        planet.seaLevel,
        i,
        planet.colors,
      )
    }
    planet.minH = Math.min(planet.minH, ...changed.map((i) => planet.heights[i]))
    planet.maxH = Math.max(planet.maxH, ...changed.map((i) => planet.heights[i]))
    planet.maxSurface = planet.radius + planet.maxH
    planet.version++
  }
  return { ms: performance.now() - t0, changed }
}

/* ------------------------------------------------------------------ */
/* Tank frame helpers                                                   */
/* ------------------------------------------------------------------ */

/** Local compass frame on the surface: bearing 0 = north, +90 = east. */
export function makeBasis(up: Vec3): TankBasis {
  const worldUp = v3(0, 1, 0)
  let north = add(worldUp, scale(up, -dot(up, worldUp)))
  if (dot(north, north) < 1e-6) north = v3(1, 0, 0)
  north = norm(north)
  const east = norm(cross(north, up))
  return { up, north, east }
}

/** Aim direction from bearing (rad, from north toward east) and elevation (rad above horizon). */
export function aimDirection(basis: TankBasis, bearing: number, elevation: number): Vec3 {
  const cb = Math.cos(bearing)
  const sb = Math.sin(bearing)
  const ce = Math.cos(elevation)
  const se = Math.sin(elevation)
  return norm(
    v3(
      (basis.north.x * cb + basis.east.x * sb) * ce + basis.up.x * se,
      (basis.north.y * cb + basis.east.y * sb) * ce + basis.up.y * se,
      (basis.north.z * cb + basis.east.z * sb) * ce + basis.up.z * se,
    ),
  )
}

/** Bearing (rad) from a tank's north to the great-circle direction toward a target. */
export function bearingToward(basis: TankBasis, target: Vec3): number {
  const flat = norm(add(target, scale(basis.up, -dot(target, basis.up))))
  return Math.atan2(dot(flat, basis.east), dot(flat, basis.north))
}
