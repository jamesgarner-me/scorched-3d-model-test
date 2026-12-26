import * as T from 'three'
import { dist, mul, random, smooth, unit } from './world.ts'
import type { V, World } from './world.ts'

const yAxis = new T.Vector3(0, 1, 0)
const color = (value: string) => new T.Color(value)
const earth = [
  [-5, '#105278'],
  [-1, '#23acca'],
  [0, '#84e5cf'],
  [0.45, '#ffe0a1'],
  [1.45, '#e8be73'],
  [2, '#a9c24e'],
  [4, '#8ab943'],
  [8, '#5da244'],
  [11, '#478543'],
  [12.4, '#87836a'],
  [14, '#87736a'],
  [15.9, '#655e64'],
  [16.7, '#a6b4bf'],
  [18, '#e2f5ff'],
  [24, '#fffdfa'],
] as const
const mars = [
  [-12, '#733435'],
  [-2, '#b4482d'],
  [1, '#db5a34'],
  [3, '#ea7642'],
  [7, '#f69458'],
  [10, '#d96037'],
  [12, '#a2422d'],
  [15, '#f79756'],
  [20, '#ffbf80'],
] as const
function ramp(stops: readonly (readonly [number, string])[]) {
  const colors = stops.map((s) => color(s[1]))
  return (x: number) => {
    for (let i = 1; i < stops.length; i++)
      if (x < stops[i][0])
        return colors[i - 1].clone().lerp(colors[i], smooth(stops[i - 1][0], stops[i][0], x))
    return colors[colors.length - 1].clone()
  }
}

type Instance = { n: V; h: number; s: V; c: string; spin: number }
function instances(geo: T.BufferGeometry, items: Instance[], w: World, remove = true) {
  const mat = new T.MeshLambertMaterial({ flatShading: true })
  const mesh = new T.InstancedMesh(geo, mat, items.length)
  mesh.castShadow = true
  mesh.receiveShadow = true
  const dummy = new T.Object3D()
  function update() {
    let count = 0
    for (const { n, h, s, c, spin } of items) {
      if (remove && w.deformation(n) > 0.08) continue
      dummy.position.set(...mul(n, h + w.radius))
      dummy.quaternion.setFromUnitVectors(yAxis, new T.Vector3(...n))
      dummy.rotateY(spin)
      dummy.scale.set(...s)
      dummy.updateMatrix()
      mesh.setMatrixAt(count, dummy.matrix)
      mesh.setColorAt(count++, color(c))
    }
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
  update()
  return { mesh, update }
}

export function terrain(w: World) {
  const rng = random(w.seed + 203)
  const group = new T.Group()
  const palette = ramp(w.mars ? mars : earth)
  const raw = new T.IcosahedronGeometry(1, 62)
  const vertices = raw.getAttribute('position')
  const lookup = new Map<number, number>(),
    indices: number[] = []
  const nodes: { n: V; h: number; c: T.Color }[] = []
  const rocks: Instance[] = [],
    trees: Instance[] = [],
    froth: Instance[] = []
  const jitter = () => (rng() - 0.5) * 0.008
  const seaColor = ramp([
    [-9, '#0c427f'],
    [-5, '#0869a6'],
    [-2, '#069cbe'],
    [-0.5, '#34cecd'],
    [0, '#b2f6da'],
  ])
  for (let k = 0; k < vertices.count; k++) {
    const x = vertices.getX(k),
      y = vertices.getY(k),
      z = vertices.getZ(k)
    const key = Math.round(x * 1000) * 1e8 + Math.round(y * 1000) * 1e4 + Math.round(z * 1000)
    let id = lookup.get(key)
    if (id === undefined) {
      id = nodes.length
      lookup.set(key, id)
      const n = unit([x + jitter(), y + jitter(), z + jitter()])
      const h = w.height(n)
      const forest = w.noise(x * 12, y * 12, z * 12)
      const c = palette(h + (h > 2.2 ? forest * 1.8 + rng() * 0.9 : 0)).multiplyScalar(0.88 + rng() * 0.21)
      nodes.push({ n, h, c })
      const clear = w.bases.every((b) => dist(b, n) * w.radius > (n[2] > 0.12 ? 24 : 14))
      if (!clear) {
        indices.push(id)
        continue
      }
      if (!w.mars && h > 2.1 && h < 11.2 && forest > 0.04 && rng() < 0.42) {
        const size = (1.5 + 2.9 * rng()) * (1 - 0.36 * Math.max(z, 0))
        const spin = rng() * 6
        trees.push(
          {
            n,
            h: h + size * 0.29,
            s: [size * 0.29, size * 0.95, size * 0.29],
            c: forest > 0.46 ? '#10493c' : '#195b3c',
            spin,
          },
          {
            n,
            h: h + size * 0.62,
            s: [size * 0.24, size * 0.81, size * 0.24],
            c: rng() < 0.6 ? '#247445' : '#398044',
            spin,
          },
        )
      } else if (rng() < (w.mars ? 0.095 : 0.039) && (w.mars || (h > 1 && h < 17))) {
        const size = 0.26 + rng() ** 3 * 1.8
        rocks.push({
          n,
          h: h + 0.06,
          s: [size, size * (0.45 + rng() * 0.6), size * 0.86],
          c: w.mars ? '#9d442d' : h > 11 ? '#81726b' : '#959075',
          spin: rng() * 6,
        })
      } else if (!w.mars && h < -0.45 && rng() < 0.125) {
        const s = 0.42 + rng() * 1.38
        froth.push({ n, h: 0, s: [s, 0.08, 0.14], c: rng() < 0.24 ? '#bbffff' : '#62cfe8', spin: 0 })
      }
    }
    indices.push(id)
  }
  raw.dispose()
  // Construct a complete shared topology, including clearings on the spawn pads.
  const geo = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(nodes.length * 3), 3)
  const colors = new T.BufferAttribute(new Float32Array(nodes.length * 3), 3)
  geo.setAttribute('position', pos)
  geo.setAttribute('color', colors)
  geo.setIndex(indices)
  const land = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  land.receiveShadow = true
  land.castShadow = true
  group.add(land)
  const sea = new T.BufferGeometry()
  const seaColors = new T.BufferAttribute(new Float32Array(nodes.length * 3), 3)
  if (!w.mars) {
    const coords = new T.BufferAttribute(new Float32Array(nodes.length * 3), 3)
    nodes.forEach(({ n }, i) => coords.setXYZ(i, ...mul(n, w.radius)))
    sea.setAttribute('position', coords)
    sea.setAttribute('color', seaColors)
    sea.setIndex(indices)
    sea.computeVertexNormals()
    const water = new T.Mesh(
      sea,
      new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0x295576, shininess: 95 }),
    )
    water.receiveShadow = true
    group.add(water)
  }
  const props = [
    instances(new T.DodecahedronGeometry(1), rocks, w),
    instances(new T.ConeGeometry(1, 1, 6), trees, w),
    instances(new T.OctahedronGeometry(1), froth, w, false),
  ]
  group.add(...props.map((p) => p.mesh))
  const ash = color(w.mars ? '#491e21' : '#412e2b')
  function update() {
    nodes.forEach(({ n, h, c }, i) => {
      const depth = w.deformation(n)
      const shade = depth > 0 ? c.clone().lerp(ash, smooth(0, 2, depth) * 0.91) : c
      colors.setXYZ(i, shade.r, shade.g, shade.b)
      pos.setXYZ(i, ...mul(n, w.radius + h - depth))
      if (!w.mars) {
        const seaTint = seaColor(h - depth)
        seaColors.setXYZ(i, seaTint.r, seaTint.g, seaTint.b)
      }
    })
    pos.needsUpdate = colors.needsUpdate = seaColors.needsUpdate = true
    geo.computeVertexNormals()
    if (w.craters.length) props.forEach((p) => p.update())
  }
  update()
  const clouds: Instance[] = []
  if (!w.mars) {
    for (let i = 0; i < 43; i++) {
      const n = unit([rng() - 0.5, rng() - 0.5, rng() - 0.5])
      if (n[1] > 0.56 || (n[1] > 0.25 && Math.abs(n[0]) < 0.78)) continue
      const size = rng() * 2 + 3
      for (let j = -2; j <= 2; j++) {
        const v = unit([n[0] - j * 0.045 * n[1], n[1] + j * 0.045 * n[0], n[2] + jitter() * 6])
        const r = size * (1.42 - Math.abs(j) * 0.41)
        clouds.push({
          n: v,
          h: 15 + r * 0.26 + rng(),
          s: [r * 1.65, r * 0.93, r * 1.3],
          c: '#e1f3ff',
          spin: rng(),
        })
      }
    }
    const { mesh } = instances(new T.DodecahedronGeometry(1), clouds, w, false)
    mesh.receiveShadow = false
    group.add(mesh)
  }
  return { group, update }
}
