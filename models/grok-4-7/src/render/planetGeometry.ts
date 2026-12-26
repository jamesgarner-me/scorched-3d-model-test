import { BufferAttribute, BufferGeometry, Color } from 'three'
import { surfaceRadius, terrainColour } from '../sim/planet'
import { tuning } from '../sim/tuning'
import type { Planet, Tank } from '../sim/types'
import { normalize, vec } from '../sim/vec'

export function buildPlanetGeometry(planet: Planet, tanks: Tank[]): BufferGeometry {
  const detail = Math.round(tuning.get('meshDetail'))
  const width = detail
  const height = Math.round(detail * 0.62)
  const positions: number[] = []
  const colours: number[] = []
  const indices: number[] = []

  for (let y = 0; y <= height; y += 1) {
    const v = y / height
    const lat = (0.5 - v) * Math.PI
    const cy = Math.sin(lat)
    const cr = Math.cos(lat)
    for (let x = 0; x <= width; x += 1) {
      const u = x / width
      const lon = u * Math.PI * 2
      const dir = normalize(vec(cr * Math.cos(lon), cy, cr * Math.sin(lon)))
      const r = surfaceRadius(planet, dir)
      positions.push(dir.x * r, dir.y * r, dir.z * r)
      const [cr0, cg, cb] = terrainColour(planet, dir, tanks)
      const c = new Color(cr0, cg, cb)
      colours.push(c.r, c.g, c.b)
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = y * (width + 1) + x
      const b = a + width + 1
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
