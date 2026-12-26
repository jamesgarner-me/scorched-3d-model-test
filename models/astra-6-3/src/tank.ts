import * as T from 'three'
import { forward } from './game.ts'
import type { World } from './world.ts'
import { rad } from './world.ts'

export function tank(w: World, i: number) {
  const body = new T.Group(),
    head = new T.Group(),
    gun = new T.Group()
  const paint = i ? '#ff3538' : '#148aff',
    light = i ? '#ff7559' : '#50ceff',
    dark = i ? '#9a2231' : '#1753b9'
  const black = '#111828',
    steel = '#324052',
    alloy = '#8a9eb5'
  function part(parent: T.Group, g: T.BufferGeometry, c: string, x: number, y: number, z: number) {
    const mesh = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ color: c, flatShading: true, metalness: 0.14, roughness: 0.69 }),
    )
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  const box = (p: T.Group, c: string, x: number, y: number, z: number, a: number, b: number, d: number) =>
    part(p, new T.BoxGeometry(a, b, d), c, x, y, z)
  function plate(p: T.Group, c: string, points: number[][], z: number, d: number) {
    const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
    return part(
      p,
      new T.ExtrudeGeometry(shape, {
        depth: d,
        bevelEnabled: true,
        bevelSize: 0.12,
        bevelThickness: 0.12,
        bevelSegments: 1,
      }),
      c,
      0,
      0,
      z - d / 2,
    )
  }
  for (const side of [-1, 1]) {
    plate(
      body,
      black,
      [
        [-5.4, 1],
        [-4.6, 0],
        [4.3, 0],
        [5.55, 1.36],
        [5.2, 2.08],
        [-5, 2.08],
      ],
      side * 2.33,
      1.45,
    )
    for (let k = -2; k <= 2; k++) {
      for (const [r, z, c] of [
        [0.85, 3.1, steel],
        [0.53, 3.24, black],
        [0.29, 3.36, alloy],
      ] as const) {
        part(body, new T.CylinderGeometry(r, r, 0.17, 10), c, k * 1.93, 1.06, side * z).rotation.x =
          Math.PI / 2
      }
    }
    box(body, paint, 0, 2.32, side * 2.45, 10.8, 0.44, 1.68)
    for (let k = -4; k <= 4; k++) box(body, steel, k * 1.05, 0.07, side * 2.32, 0.7, 0.24, 1.72)
    box(body, '#ffe895', 5.25, 2.35, side * 2.95, 0.42, 0.46, 0.55)
    box(body, light, -3.4, 2.38, side * 3.34, 0.96, 0.4, 0.06)
  }
  plate(
    body,
    dark,
    [
      [-5, 1.94],
      [4.8, 1.94],
      [4.12, 3.14],
      [-4.4, 3.14],
    ],
    0,
    4.82,
  )
  body.add(head)
  head.position.y = 4.1
  part(head, new T.CylinderGeometry(2.8, 2.9, 0.38, 12), steel, 0, -0.84, 0)
  plate(
    head,
    paint,
    [
      [-3.4, -0.58],
      [3.1, -0.58],
      [3.1, 0.49],
      [2.1, 1.66],
      [-2.39, 1.66],
      [-3.4, 0.65],
    ],
    0,
    4,
  )
  for (const side of [-1, 1]) {
    box(head, light, -1.76, 0.54, side * 2.14, 0.42, 1.94, 0.1)
    box(head, '#ecffff', -1.08, 0.54, side * 2.14, 0.42, 1.94, 0.1)
    box(head, black, 0.93, 0.83, side * 2.14, 1.8, 0.62, 0.14)
    box(head, '#9cffff', 1.04, 0.92, side * 2.23, 1.39, 0.22, 0.1)
  }
  part(head, new T.CylinderGeometry(1.24, 1.47, 0.46, 10), dark, -0.75, 1.91, 0)
  box(head, steel, -1, 2.32, 0, 1.35, 0.42, 1.1)
  box(head, black, -2.24, 2.8, -0.84, 0.1, 3.4, 0.1)
  box(head, light, -2.24, 4.5, -0.84, 0.33, 0.33, 0.33)
  head.add(gun)
  for (const [start, end, r, c] of [
    [1, 4, 0.94, dark],
    [3.4, 7.62, 0.59, steel],
    [4, 4.9, 0.67, light],
    [7.1, 8.94, 0.83, paint],
    [8.6, 9, 0.85, black],
    [9, 9.05, 0.57, steel],
  ] as const)
    part(gun, new T.CylinderGeometry(r, r, end - start, 10), c, (start + end) / 2, 0, 0).rotation.z =
      -Math.PI / 2
  const up = new T.Vector3(...w.bases[i]),
    f = new T.Vector3(...forward(w, i))
  body.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(f, up, f.clone().cross(up)))
  body.position.set(...w.positions[i]).addScaledVector(up, -0.14)
  return {
    body,
    update(bearing: number, elevation: number) {
      head.rotation.y = -bearing * rad
      gun.rotation.z = elevation * rad
    },
  }
}
