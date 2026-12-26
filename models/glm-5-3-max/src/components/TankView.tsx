import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useStore, Side, getState } from '../state/store'
import { runtime } from '../state/runtime'

const BLUE = '#3f8cff'
const RED = '#ff5040'
const WRECK = '#232323'

export function TankView({ side }: { side: Side }) {
  const tank = useStore((s) => s.tanks[side])
  const mode = useStore((s) => s.mode)
  const groupRef = useRef<THREE.Group>(null)
  const barrelRef = useRef<THREE.Group>(null)
  const smokeRef = useRef<number>(0)

  const quaternion = useMemo(() => {
    const b = tank.basis
    const m = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(b.east.x, b.east.y, b.east.z),
      new THREE.Vector3(b.up.x, b.up.y, b.up.z),
      new THREE.Vector3(b.north.x, b.north.y, b.north.z),
    )
    return new THREE.Quaternion().setFromRotationMatrix(m)
  }, [tank.basis])

  const bodyColour = tank.alive ? (side === 'blue' ? BLUE : RED) : WRECK
  const darkColour = tank.alive ? '#2c2f36' : '#141414'

  useFrame((_, delta) => {
    const barrel = barrelRef.current
    if (!barrel) return
    // Aim the barrel: the player's tank follows the live aim; AI tanks swing
    // toward their solved shot while thinking and keep it while firing.
    const s = getState()
    let bearing = 0
    let elevation = Math.PI / 4
    const isActor = s.turn === side
    if (isActor && side === 'blue' && mode === 'play' && (s.phase === 'aiming' || s.phase === 'charging')) {
      bearing = s.aim.bearing
      elevation = s.aim.elevation
    } else if (isActor && runtime.aiPending && (s.phase === 'aiThinking' || s.phase === 'turnStart')) {
      bearing = runtime.aiPending.shot.bearing
      elevation = runtime.aiPending.shot.elevation
    } else {
      // Park the barrel pointing at the enemy.
      const enemy = s.tanks[side === 'blue' ? 'red' : 'blue']
      const toEnemy = new THREE.Vector3(
        enemy.pos.x - tank.pos.x,
        enemy.pos.y - tank.pos.y,
        enemy.pos.z - tank.pos.z,
      )
      const b = tank.basis
      const eastDot = toEnemy.x * b.east.x + toEnemy.y * b.east.y + toEnemy.z * b.east.z
      const northDot = toEnemy.x * b.north.x + toEnemy.y * b.north.y + toEnemy.z * b.north.z
      bearing = Math.atan2(eastDot, northDot)
      elevation = Math.PI / 5
    }
    // Smooth swing.
    const k = 1 - Math.exp(-10 * delta)
    const current = barrel.rotation.y
    let target = bearing
    // Shortest angular path.
    while (target - current > Math.PI) target -= Math.PI * 2
    while (target - current < -Math.PI) target += Math.PI * 2
    barrel.rotation.y += (target - current) * k
    const curE = barrel.rotation.x
    barrel.rotation.x += (-elevation - curE) * k

    // Wrecked tanks smoulder.
    if (!tank.alive) {
      smokeRef.current += delta
      if (smokeRef.current > 0.22) {
        smokeRef.current = 0
        runtime.effects.push({
          kind: 'smoke',
          pos: { x: tank.pos.x, y: tank.pos.y, z: tank.pos.z },
          up: { x: tank.normal.x, y: tank.normal.y, z: tank.normal.z },
          scale: 0.5,
        })
      }
    }
  })

  return (
    <group
      ref={groupRef}
      position={[tank.pos.x, tank.pos.y, tank.pos.z]}
      quaternion={quaternion}
    >
      {/* Hull */}
      <mesh position={[0, 0.85, 0]} castShadow={false}>
        <boxGeometry args={[2.1, 0.85, 3.1]} />
        <meshStandardMaterial color={bodyColour} roughness={0.55} metalness={0.25} />
      </mesh>
      {/* Tracks */}
      <mesh position={[-1.15, 0.5, 0]}>
        <boxGeometry args={[0.6, 0.85, 3.3]} />
        <meshStandardMaterial color={darkColour} roughness={0.9} />
      </mesh>
      <mesh position={[1.15, 0.5, 0]}>
        <boxGeometry args={[0.6, 0.85, 3.3]} />
        <meshStandardMaterial color={darkColour} roughness={0.9} />
      </mesh>
      {/* Turret */}
      <mesh position={[0, 1.45, 0]}>
        <cylinderGeometry args={[0.78, 0.92, 0.62, 20]} />
        <meshStandardMaterial color={bodyColour} roughness={0.5} metalness={0.3} />
      </mesh>
      <mesh position={[0, 1.78, 0]}>
        <sphereGeometry args={[0.34, 14, 10]} />
        <meshStandardMaterial color={darkColour} roughness={0.6} metalness={0.4} />
      </mesh>
      {/* Barrel pivot — matches the physics muzzle: up*1.35 + dir*2.9 */}
      <group ref={barrelRef} position={[0, 1.35, 0]}>
        <mesh position={[0, 0, 1.45]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.1, 0.13, 2.9, 12]} />
          <meshStandardMaterial color="#3a3d44" roughness={0.45} metalness={0.6} />
        </mesh>
        <mesh position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.17, 0.17, 0.5, 12]} />
          <meshStandardMaterial color={darkColour} roughness={0.5} metalness={0.5} />
        </mesh>
      </group>
      {/* Antenna */}
      <mesh position={[-0.55, 1.9, -0.9]} rotation={[0.25, 0, -0.2]}>
        <cylinderGeometry args={[0.02, 0.02, 1.4, 6]} />
        <meshStandardMaterial color="#666" roughness={0.8} />
      </mesh>
    </group>
  )
}
