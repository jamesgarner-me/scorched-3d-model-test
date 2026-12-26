export type Vec3 = { x: number; y: number; z: number }

export function vec(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z }
}

export function clone(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z }
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

export function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s }
}

export function mulAdd(a: Vec3, b: Vec3, s: number): Vec3 {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s }
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

export function lengthSq(v: Vec3): number {
  return dot(v, v)
}

export function length(v: Vec3): number {
  return Math.sqrt(lengthSq(v))
}

export function normalize(v: Vec3): Vec3 {
  const len = length(v)
  if (len < 1e-12) return { x: 0, y: 1, z: 0 }
  return scale(v, 1 / len)
}

export function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  }
}

export function distance(a: Vec3, b: Vec3): number {
  return length(sub(a, b))
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function angleBetween(a: Vec3, b: Vec3): number {
  const d = clamp(dot(normalize(a), normalize(b)), -1, 1)
  return Math.acos(d)
}

export function tangentBasis(up: Vec3): { east: Vec3; north: Vec3 } {
  const nUp = normalize(up)
  const helper = Math.abs(nUp.y) < 0.92 ? vec(0, 1, 0) : vec(1, 0, 0)
  const east = normalize(cross(helper, nUp))
  const north = normalize(cross(nUp, east))
  return { east, north }
}

export function aimDirection(up: Vec3, bearingDeg: number, elevationDeg: number): Vec3 {
  const { east, north } = tangentBasis(up)
  const bearing = (bearingDeg * Math.PI) / 180
  const elevation = (elevationDeg * Math.PI) / 180
  const forward = add(scale(north, Math.cos(bearing)), scale(east, Math.sin(bearing)))
  return normalize(
    add(scale(forward, Math.cos(elevation)), scale(normalize(up), Math.sin(elevation))),
  )
}

export function bearingTo(from: Vec3, to: Vec3): number {
  const up = normalize(from)
  const { east, north } = tangentBasis(up)
  const radial = scale(up, dot(to, up))
  const tangent = sub(to, radial)
  const n = normalize(tangent)
  const deg = (Math.atan2(dot(n, east), dot(n, north)) * 180) / Math.PI
  return (deg + 360) % 360
}
