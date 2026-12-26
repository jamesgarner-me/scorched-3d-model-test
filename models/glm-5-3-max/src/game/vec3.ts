/**
 * Minimal immutable 3-vector maths. Deliberately dependency-free (no Three.js)
 * so the whole rules/simulation layer can run headless and be unit-tested.
 */
export interface Vec3 {
  x: number
  y: number
  z: number
}

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z })

export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })

export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })

export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s })

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z

export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})

export const len = (a: Vec3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)

export const len2 = (a: Vec3): number => a.x * a.x + a.y * a.y + a.z * a.z

export const dist = (a: Vec3, b: Vec3): number => len(sub(a, b))

/** Normalises in place-free fashion; a zero vector returns (0, 1, 0). */
export const norm = (a: Vec3): Vec3 => {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
  if (l < 1e-12) return { x: 0, y: 1, z: 0 }
  return { x: a.x / l, y: a.y / l, z: a.z / l }
}

export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
})

/** Angle between two vectors in radians (0..PI). */
export const angleBetween = (a: Vec3, b: Vec3): number =>
  Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b) || 1))))

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v

export const DEG = 180 / Math.PI
export const RAD = Math.PI / 180
