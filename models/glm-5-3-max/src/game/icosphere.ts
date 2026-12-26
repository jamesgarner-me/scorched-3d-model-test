/**
 * Indexed icosphere generator (subdivided icosahedron with welded vertices).
 * Produces unit-direction positions plus a triangle index buffer; the planet
 * module displaces these along their directions to build terrain.
 */
export interface MeshData {
  positions: Float32Array
  indices: Uint32Array
}

const KEY_STRIDE = 1 << 21

export function createIcosphere(detail: number): MeshData {
  const t = (1 + Math.sqrt(5)) / 2
  const verts: number[] = [
    -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0,
    0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t,
    t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1,
  ]
  // Normalise the base vertices.
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i]
    const y = verts[i + 1]
    const z = verts[i + 2]
    const l = Math.sqrt(x * x + y * y + z * z)
    verts[i] = x / l
    verts[i + 1] = y / l
    verts[i + 2] = z / l
  }

  let faces: number[] = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11,
    1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9,
    4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ]

  const midpoint = (a: number, b: number): number => {
    const key = a < b ? a * KEY_STRIDE + b : b * KEY_STRIDE + a
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const ax = verts[a * 3]
    const ay = verts[a * 3 + 1]
    const az = verts[a * 3 + 2]
    const bx = verts[b * 3]
    const by = verts[b * 3 + 1]
    const bz = verts[b * 3 + 2]
    let mx = (ax + bx) / 2
    let my = (ay + by) / 2
    let mz = (az + bz) / 2
    const l = Math.sqrt(mx * mx + my * my + mz * mz)
    mx /= l
    my /= l
    mz /= l
    const idx = verts.length / 3
    verts.push(mx, my, mz)
    cache.set(key, idx)
    return idx
  }

  let cache = new Map<number, number>()
  for (let d = 0; d < detail; d++) {
    cache = new Map<number, number>()
    const next: number[] = []
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f]
      const b = faces[f + 1]
      const c = faces[f + 2]
      const ab = midpoint(a, b)
      const bc = midpoint(b, c)
      const ca = midpoint(c, a)
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
    }
    faces = next
  }

  return {
    positions: Float32Array.from(verts),
    indices: Uint32Array.from(faces),
  }
}
