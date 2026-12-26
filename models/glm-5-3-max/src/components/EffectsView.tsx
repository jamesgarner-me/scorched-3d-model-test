import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { runtime, EffectSpawn } from '../state/runtime'

/**
 * Pooled particle effects: explosions, splashes, muzzle flashes, smoke,
 * destruction fire/debris and shockwave rings. All instanced, no per-frame
 * allocation.
 */

const FIRE_MAX = 420
const SMOKE_MAX = 320
const DEBRIS_MAX = 56
const RING_MAX = 6
const FLASH_MAX = 3

interface Particle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
  size: number
  r: number
  g: number
  b: number
  gravity: number
  drag: number
  alive: boolean
}

interface Debris {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  wx: number
  wy: number
  wz: number
  life: number
  alive: boolean
}

interface Ring {
  pos: THREE.Vector3
  normal: THREE.Vector3
  t: number
  maxT: number
  scale: number
  colour: THREE.Color
  alive: boolean
}

function makeParticles(n: number): Particle[] {
  return Array.from({ length: n }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    life: 0, maxLife: 1, size: 1, r: 1, g: 1, b: 1,
    gravity: 0, drag: 0, alive: false,
  }))
}

export function EffectsView() {
  const fire = useRef<Particle[]>(makeParticles(FIRE_MAX))
  const smoke = useRef<Particle[]>(makeParticles(SMOKE_MAX))
  const debris = useRef<Debris[]>(
    Array.from({ length: DEBRIS_MAX }, () => ({
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0,
      life: 0, alive: false,
    })),
  )
  const rings = useRef<Ring[]>(
    Array.from({ length: RING_MAX }, () => ({
      pos: new THREE.Vector3(),
      normal: new THREE.Vector3(0, 1, 0),
      t: 0,
      maxT: 1,
      scale: 1,
      colour: new THREE.Color(),
      alive: false,
    })),
  )
  const flash = useRef<(THREE.PointLight | null)[]>([])
  const flashT = useRef<number[]>(Array.from({ length: FLASH_MAX }, () => 0))

  const fireMesh = useRef<THREE.InstancedMesh>(null)
  const smokeMesh = useRef<THREE.InstancedMesh>(null)
  const debrisMesh = useRef<THREE.InstancedMesh>(null)
  const ringGroup = useRef<THREE.Group>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const tmpColor = useMemo(() => new THREE.Color(), [])

  const spawnParticle = (
    pool: Particle[],
    pos: THREE.Vector3,
    up: THREE.Vector3,
    opts: {
      speed: number
      upBias: number
      spread: number
      life: [number, number]
      size: [number, number]
      colour: [number, number, number]
      colourEnd?: [number, number, number]
      gravity: number
      drag: number
    },
    rng: () => number,
  ) => {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]
      if (p.alive) continue
      p.alive = true
      p.x = pos.x + (rng() - 0.5) * opts.spread
      p.y = pos.y + (rng() - 0.5) * opts.spread
      p.z = pos.z + (rng() - 0.5) * opts.spread
      const dir = new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize()
      dir.addScaledVector(up, opts.upBias).normalize()
      const sp = opts.speed * (0.35 + rng() * 0.65)
      p.vx = dir.x * sp
      p.vy = dir.y * sp
      p.vz = dir.z * sp
      p.maxLife = opts.life[0] + rng() * (opts.life[1] - opts.life[0])
      p.life = p.maxLife
      p.size = opts.size[0] + rng() * (opts.size[1] - opts.size[0])
      p.r = opts.colour[0]
      p.g = opts.colour[1]
      p.b = opts.colour[2]
      p.gravity = opts.gravity
      p.drag = opts.drag
      return
    }
  }

  const spawnRing = (pos: THREE.Vector3, normal: THREE.Vector3, scale: number, colour: THREE.Color) => {
    for (const r of rings.current) {
      if (r.alive) continue
      r.alive = true
      r.pos.copy(pos)
      r.normal.copy(normal)
      r.t = 0
      r.maxT = 0.55
      r.scale = scale
      r.colour.copy(colour)
      return
    }
  }

  const spawnFlash = (pos: THREE.Vector3, intensity: number) => {
    for (let i = 0; i < FLASH_MAX; i++) {
      if (flashT.current[i] <= 0) {
        flashT.current[i] = 0.35
        const light = flash.current[i]
        if (light) {
          light.position.copy(pos)
          light.intensity = intensity
        }
        return
      }
    }
  }

  const handleSpawn = (e: EffectSpawn) => {
    const pos = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z)
    const up = new THREE.Vector3(e.up.x, e.up.y, e.up.z).normalize()
    const rng = Math.random
    const s = e.scale
    switch (e.kind) {
      case 'muzzle':
        spawnFlash(pos, 30 * s)
        spawnParticle(fire.current, pos, up, {
          speed: 9 * s, upBias: 0.6, spread: 0.4, life: [0.12, 0.25], size: [0.3, 0.7],
          colour: [1, 0.8, 0.45], gravity: 0, drag: 4,
        }, rng)
        break
      case 'explosion': {
        spawnFlash(pos, 90 * s)
        spawnRing(pos, up, 7 * s, new THREE.Color(1, 0.72, 0.36))
        spawnParticle(fire.current, pos, up, {
          speed: 11 * s, upBias: 0.55, spread: 1.2, life: [0.35, 0.85], size: [0.5, 1.5 * s],
          colour: [1, 0.62, 0.22], gravity: 0.35, drag: 2.4,
        }, rng)
        spawnParticle(fire.current, pos, up, {
          speed: 18 * s, upBias: 0.3, spread: 0.6, life: [0.15, 0.4], size: [0.22, 0.5],
          colour: [1, 0.9, 0.6], gravity: 0.2, drag: 1.5,
        }, rng)
        spawnParticle(smoke.current, pos, up, {
          speed: 3.2 * s, upBias: 0.9, spread: 1.6, life: [1.1, 2.2], size: [1.2, 2.6 * s],
          colour: [0.28, 0.26, 0.25], gravity: -0.15, drag: 1.1,
        }, rng)
        break
      }
      case 'splash': {
        spawnRing(pos, up, 6 * s, new THREE.Color(0.65, 0.85, 1))
        spawnFlash(pos, 24 * s)
        spawnParticle(fire.current, pos, up, {
          speed: 10 * s, upBias: 1.6, spread: 1.6, life: [0.4, 0.9], size: [0.3, 0.8],
          colour: [0.65, 0.85, 1], gravity: 1.1, drag: 0.6,
        }, rng)
        spawnParticle(smoke.current, pos, up, {
          speed: 2.4 * s, upBias: 1.2, spread: 1.4, life: [0.7, 1.4], size: [0.9, 1.8],
          colour: [0.75, 0.87, 0.98], gravity: -0.1, drag: 1.2,
        }, rng)
        break
      }
      case 'airburst':
        spawnFlash(pos, 16)
        spawnParticle(fire.current, pos, up, {
          speed: 5, upBias: 0.2, spread: 0.4, life: [0.2, 0.5], size: [0.25, 0.55],
          colour: [1, 0.85, 0.55], gravity: 0, drag: 2,
        }, rng)
        break
      case 'smoke':
        spawnParticle(smoke.current, pos, up, {
          speed: 1.1, upBias: 1.4, spread: 1.1, life: [1.6, 2.8], size: [0.8, 1.6],
          colour: [0.2, 0.2, 0.2], gravity: -0.2, drag: 0.8,
        }, rng)
        break
      case 'destruction': {
        spawnFlash(pos, 220 * s)
        spawnRing(pos, up, 16 * s, new THREE.Color(1, 0.6, 0.3))
        spawnParticle(fire.current, pos, up, {
          speed: 14 * s, upBias: 0.7, spread: 2.2, life: [0.5, 1.3], size: [0.7, 2.2 * s],
          colour: [1, 0.55, 0.18], gravity: 0.3, drag: 2,
        }, rng)
        spawnParticle(fire.current, pos, up, {
          speed: 24 * s, upBias: 0.4, spread: 1, life: [0.2, 0.55], size: [0.3, 0.7],
          colour: [1, 0.92, 0.65], gravity: 0.15, drag: 1.2,
        }, rng)
        spawnParticle(smoke.current, pos, up, {
          speed: 4 * s, upBias: 1, spread: 2.6, life: [1.8, 3.4], size: [1.6, 3.6 * s],
          colour: [0.22, 0.2, 0.2], gravity: -0.18, drag: 0.9,
        }, rng)
        // Debris chunks with planet gravity and a ground bounce.
        let count = 0
        for (const d of debris.current) {
          if (d.alive) continue
          if (count++ >= 34) break
          d.alive = true
          d.x = pos.x
          d.y = pos.y
          d.z = pos.z
          const dir = new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize()
          dir.addScaledVector(up, 0.9).normalize()
          const sp = 8 + rng() * 16
          d.vx = dir.x * sp
          d.vy = dir.y * sp
          d.vz = dir.z * sp
          d.wx = (rng() - 0.5) * 9
          d.wy = (rng() - 0.5) * 9
          d.wz = (rng() - 0.5) * 9
          d.rx = rng() * Math.PI
          d.ry = rng() * Math.PI
          d.rz = rng() * Math.PI
          d.life = 3.4
        }
        break
      }
    }
  }

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    // Consume queued spawns.
    while (runtime.effects.length > 0) {
      const e = runtime.effects.shift()!
      handleSpawn(e)
    }

    const updatePool = (pool: Particle[], mesh: THREE.InstancedMesh | null) => {
      if (!mesh) return
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i]
        if (!p.alive) {
          dummy.position.set(0, -99999, 0)
          dummy.scale.setScalar(0.0001)
          dummy.updateMatrix()
          mesh.setMatrixAt(i, dummy.matrix)
          continue
        }
        p.life -= dt
        if (p.life <= 0) {
          p.alive = false
          dummy.position.set(0, -99999, 0)
          dummy.scale.setScalar(0.0001)
          dummy.updateMatrix()
          mesh.setMatrixAt(i, dummy.matrix)
          continue
        }
        // Planet-centred gravity scaled per particle.
        const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) || 1
        const g = 14 * p.gravity
        p.vx -= (p.x / r) * g * dt
        p.vy -= (p.y / r) * g * dt
        p.vz -= (p.z / r) * g * dt
        const dragF = Math.exp(-p.drag * dt)
        p.vx *= dragF
        p.vy *= dragF
        p.vz *= dragF
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.z += p.vz * dt
        const t = p.life / p.maxLife // 1 → 0
        const grow = p.gravity < 0 ? 1 + (1 - t) * 1.6 : 0.6 + t * 0.4
        dummy.position.set(p.x, p.y, p.z)
        dummy.scale.setScalar(p.size * grow * Math.min(1, t * 3))
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        tmpColor.setRGB(p.r * (0.4 + t * 0.6), p.g * (0.4 + t * 0.6), p.b * (0.4 + t * 0.6))
        mesh.setColorAt(i, tmpColor)
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }

    updatePool(fire.current, fireMesh.current)
    updatePool(smoke.current, smokeMesh.current)

    // Debris
    const dm = debrisMesh.current
    if (dm) {
      const planet = runtime.planet
      for (let i = 0; i < debris.current.length; i++) {
        const d = debris.current[i]
        if (!d.alive) {
          dummy.position.set(0, -99999, 0)
          dummy.scale.setScalar(0.0001)
          dummy.updateMatrix()
          dm.setMatrixAt(i, dummy.matrix)
          continue
        }
        d.life -= dt
        if (d.life <= 0) {
          d.alive = false
          continue
        }
        if (planet) {
          const r = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z) || 1
          const g = 14 / 1
          d.vx -= (d.x / r) * g * dt
          d.vy -= (d.y / r) * g * dt
          d.vz -= (d.z / r) * g * dt
          const surface = planet.surfaceRadiusAt(d.x, d.y, d.z)
          if (r < surface + 0.2) {
            // Bounce.
            const nx = d.x / r, ny = d.y / r, nz = d.z / r
            const vn = d.vx * nx + d.vy * ny + d.vz * nz
            if (vn < 0) {
              d.vx -= 1.6 * vn * nx
              d.vy -= 1.6 * vn * ny
              d.vz -= 1.6 * vn * nz
              d.vx *= 0.55; d.vy *= 0.55; d.vz *= 0.55
              d.wx *= 0.5; d.wy *= 0.5; d.wz *= 0.5
            }
          }
        }
        d.x += d.vx * dt
        d.y += d.vy * dt
        d.z += d.vz * dt
        d.rx += d.wx * dt
        d.ry += d.wy * dt
        d.rz += d.wz * dt
        dummy.position.set(d.x, d.y, d.z)
        dummy.rotation.set(d.rx, d.ry, d.rz)
        dummy.scale.setScalar(Math.min(1, d.life * 2))
        dummy.updateMatrix()
        dm.setMatrixAt(i, dummy.matrix)
      }
      dm.instanceMatrix.needsUpdate = true
    }

    // Rings
    if (ringGroup.current) {
      ringGroup.current.children.forEach((child, i) => {
        const r = rings.current[i]
        const mesh = child as THREE.Mesh
        if (!r || !r.alive) {
          mesh.visible = false
          return
        }
        r.t += dt
        if (r.t >= r.maxT) {
          r.alive = false
          mesh.visible = false
          return
        }
        const t = r.t / r.maxT
        mesh.visible = true
        mesh.position.copy(r.pos).addScaledVector(r.normal, 0.3)
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), r.normal)
        const s = r.scale * (0.25 + t * 1.1)
        mesh.scale.setScalar(s)
        const mat = mesh.material as THREE.MeshBasicMaterial
        mat.opacity = (1 - t) * 0.75
        mat.color.copy(r.colour)
      })
    }

    // Flash lights decay
    for (let i = 0; i < FLASH_MAX; i++) {
      if (flashT.current[i] > 0) {
        flashT.current[i] -= dt
        const light = flash.current[i]
        if (light) light.intensity *= Math.exp(-9 * dt)
        if (flashT.current[i] <= 0 && light) light.intensity = 0
      }
    }
    void state
  })

  return (
    <group>
      <instancedMesh ref={fireMesh} args={[undefined, undefined, FIRE_MAX]} frustumCulled={false}>
        <sphereGeometry args={[0.16, 8, 6]} />
        <meshBasicMaterial transparent blending={THREE.AdditiveBlending} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={smokeMesh} args={[undefined, undefined, SMOKE_MAX]} frustumCulled={false}>
        <sphereGeometry args={[0.2, 8, 6]} />
        <meshBasicMaterial transparent opacity={0.55} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={debrisMesh} args={[undefined, undefined, DEBRIS_MAX]} frustumCulled={false}>
        <boxGeometry args={[0.34, 0.34, 0.34]} />
        <meshStandardMaterial color="#2a2622" roughness={0.9} />
      </instancedMesh>
      <group ref={ringGroup}>
        {Array.from({ length: RING_MAX }).map((_, i) => (
          <mesh key={i} visible={false} rotation={[0, 0, 0]}>
            <ringGeometry args={[0.82, 1, 40]} />
            <meshBasicMaterial
              transparent
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
      {Array.from({ length: FLASH_MAX }).map((_, i) => (
        <pointLight
          key={i}
          ref={(el) => {
            flash.current[i] = el
          }}
          color="#ffc27a"
          intensity={0}
          distance={90}
          decay={1.7}
        />
      ))}
    </group>
  )
}
