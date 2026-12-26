import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, DoubleSide, Group, MathUtils, Mesh, Vector3 } from 'three'
import { session } from '../game/session'
import { offsetOnSurface, planetExtent } from '../sim/planet'
import { tuning } from '../sim/tuning'
import type { Tank } from '../sim/types'
import { normalize } from '../sim/vec'
import { useSession } from '../hooks/useSession'
import { buildPlanetGeometry } from './planetGeometry'

function PlanetBody() {
  const snap = useSession()
  const mesh = useRef<Mesh>(null)
  const stamp = snap.planet
    ? `${snap.matchId}:${snap.planet.seed}:${snap.planet.craters.length}:${snap.planet.radius}`
    : 'none'
  const geometry = useMemo(() => {
    if (!snap.planet || !snap.blue || !snap.red) return null
    return buildPlanetGeometry(snap.planet, [snap.blue, snap.red])
    // Rebuild when craters or match identity change, not every HUD tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp])

  useEffect(() => {
    return () => {
      geometry?.dispose()
    }
  }, [geometry])

  if (!geometry || !snap.planet) return null
  return (
    <mesh ref={mesh} geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.86} metalness={0.04} />
    </mesh>
  )
}

function Water() {
  const snap = useSession()
  if (!snap.planet || snap.planet.preset !== 'earth') return null
  return (
    <mesh>
      <sphereGeometry args={[snap.planet.waterRadius, 64, 48]} />
      <meshStandardMaterial
        color="#1c6ea4"
        transparent
        opacity={0.62}
        roughness={0.18}
        metalness={0.22}
      />
    </mesh>
  )
}

function Atmosphere() {
  const snap = useSession()
  if (!snap.planet) return null
  const mars = snap.planet.preset === 'mars'
  return (
    <mesh scale={1.045}>
      <sphereGeometry args={[planetExtent(snap.planet), 48, 32]} />
      <meshBasicMaterial
        color={mars ? '#c46a3a' : '#7eb6ff'}
        transparent
        opacity={mars ? 0.16 : 0.12}
        side={DoubleSide}
        depthWrite={false}
      />
    </mesh>
  )
}

function Clouds() {
  const snap = useSession()
  const ref = useRef<Mesh>(null)
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.015
  })
  if (!snap.planet || snap.planet.preset !== 'earth') return null
  return (
    <mesh ref={ref} scale={1.03}>
      <sphereGeometry
        args={[snap.planet.radius + snap.planet.amplitude * 0.95, 48, 32]}
      />
      <meshStandardMaterial
        color="#f4f7fb"
        transparent
        opacity={0.18}
        depthWrite={false}
      />
    </mesh>
  )
}

function TankView({ tank, accent }: { tank: Tank; accent: string }) {
  const up = normalize(tank.position)
  const group = useRef<Group>(null)
  useEffect(() => {
    if (!group.current) return
    group.current.position.set(tank.position.x, tank.position.y, tank.position.z)
    group.current.up.set(up.x, up.y, up.z)
    group.current.lookAt(
      tank.position.x + up.x,
      tank.position.y + up.y,
      tank.position.z + up.z,
    )
  }, [tank.position, up.x, up.y, up.z])

  const barrelPitch = MathUtils.degToRad(tank.elevation)
  const yaw = MathUtils.degToRad(tank.bearing)
  return (
    <group ref={group}>
      <mesh position={[0, 0.35, 0]} castShadow>
        <boxGeometry args={[1.5, 0.55, 2.1]} />
        <meshStandardMaterial color={accent} roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[0, 0.78, 0]} rotation={[0, yaw, 0]} castShadow>
        <cylinderGeometry args={[0.48, 0.55, 0.42, 12]} />
        <meshStandardMaterial color="#d9dde3" roughness={0.4} />
        <mesh position={[0, 0.15, 0.85]} rotation={[Math.PI / 2 - barrelPitch, 0, 0]}>
          <cylinderGeometry args={[0.09, 0.12, 1.7, 10]} />
          <meshStandardMaterial color="#2b2f36" />
        </mesh>
      </mesh>
      {!tank.alive && (
        <mesh position={[0, 0.9, 0]}>
          <sphereGeometry args={[0.7, 10, 10]} />
          <meshStandardMaterial color="#222" />
        </mesh>
      )}
    </group>
  )
}

function Guide() {
  const snap = useSession()
  const points = snap.guide
  if (points.length < 2) return null
  const opacity = tuning.get('guideOpacity')
  return (
    <group>
      {points.map((p, i) =>
        i % 2 === 0 ? (
          <mesh key={`${snap.matchId}-${i}`} position={[p.x, p.y, p.z]}>
            <sphereGeometry args={[0.16, 8, 8]} />
            <meshBasicMaterial color="#ffe08a" transparent opacity={opacity} />
          </mesh>
        ) : null,
      )}
    </group>
  )
}

function Projectile() {
  const snap = useSession()
  if (!snap.shot) return null
  const p = snap.shot.position
  return (
    <group>
      <mesh position={[p.x, p.y, p.z]}>
        <sphereGeometry args={[0.28, 12, 12]} />
        <meshStandardMaterial
          color="#fff4c2"
          emissive="#ffb703"
          emissiveIntensity={1.4}
        />
      </mesh>
      {snap.shot.trail
        .filter((_, i) => i % 3 === 0)
        .map((t, i) => (
          <mesh key={i} position={[t.x, t.y, t.z]}>
            <sphereGeometry args={[0.08, 6, 6]} />
            <meshBasicMaterial color="#ffd166" transparent opacity={0.45} />
          </mesh>
        ))}
    </group>
  )
}

function Explosion() {
  const snap = useSession()
  const ref = useRef<Mesh>(null)
  useFrame((_, dt) => {
    if (ref.current) {
      ref.current.scale.multiplyScalar(1 + dt * 2.4)
      const mat = ref.current.material
      if (!Array.isArray(mat) && 'opacity' in mat) {
        mat.opacity = Math.max(0, (mat.opacity as number) - dt * 0.7)
      }
    }
  })
  if (!snap.explosion) return null
  const e = snap.explosion
  return (
    <group position={[e.x, e.y, e.z]}>
      <mesh ref={ref}>
        <sphereGeometry args={[e.big ? 1.8 : 1.1, 16, 16]} />
        <meshBasicMaterial
          color={e.water ? '#8ecae6' : e.big ? '#ff6b35' : '#ffb703'}
          transparent
          opacity={0.9}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      {e.big &&
        Array.from({ length: 10 }).map((_, i) => (
          <mesh
            key={i}
            position={[Math.sin(i) * 1.4, 0.6 + (i % 3) * 0.4, Math.cos(i * 1.7) * 1.4]}
          >
            <boxGeometry args={[0.18, 0.18, 0.18]} />
            <meshStandardMaterial color="#3a2a22" />
          </mesh>
        ))}
    </group>
  )
}

function CameraRig() {
  const orbit = useRef({ theta: 0.6, phi: 1.05, radius: 28, pan: new Vector3() })
  const dragging = useRef<{ x: number; y: number; pan: boolean } | null>(null)

  useEffect(() => {
    const onDown = (ev: PointerEvent) => {
      dragging.current = {
        x: ev.clientX,
        y: ev.clientY,
        pan: ev.button === 2 || ev.shiftKey,
      }
    }
    const onUp = () => {
      dragging.current = null
    }
    const onMove = (ev: PointerEvent) => {
      if (!dragging.current) return
      const dx = ev.clientX - dragging.current.x
      const dy = ev.clientY - dragging.current.y
      dragging.current.x = ev.clientX
      dragging.current.y = ev.clientY
      if (dragging.current.pan) {
        orbit.current.pan.x += dx * 0.03
        orbit.current.pan.y -= dy * 0.03
      } else {
        orbit.current.theta -= dx * 0.005
        orbit.current.phi = MathUtils.clamp(orbit.current.phi + dy * 0.005, 0.18, 2.7)
      }
    }
    const onWheel = (ev: WheelEvent) => {
      orbit.current.radius = MathUtils.clamp(
        orbit.current.radius + ev.deltaY * 0.03,
        10,
        160,
      )
    }
    const onCtx = (ev: Event) => ev.preventDefault()
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('contextmenu', onCtx)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('contextmenu', onCtx)
    }
  }, [])

  useFrame(({ camera }, delta) => {
    session.tick(Math.min(delta, 0.05))
    const state = session.snapshot()
    if (!state.planet) return
    const extent = planetExtent(state.planet)
    if (state.phase === 'flyover') {
      const t = state.flyoverT / 4.2
      const ang = t * Math.PI * 1.6
      camera.position.set(
        Math.cos(ang) * extent * 2.3,
        extent * (0.7 - t * 0.25),
        Math.sin(ang) * extent * 2.3,
      )
      camera.lookAt(0, 0, 0)
      camera.up.set(0, 1, 0)
      return
    }

    let focus = new Vector3()
    if (state.phase === 'flying' && state.shot) {
      focus.set(state.shot.position.x, state.shot.position.y, state.shot.position.z)
    } else if (state.explosion) {
      focus.set(state.explosion.x, state.explosion.y, state.explosion.z)
    } else if (state.blue && state.red) {
      const tank = state.current === 'blue' ? state.blue : state.red
      const p = offsetOnSurface(state.planet, tank.dir, 1.2)
      focus.set(p.x, p.y, p.z)
    }

    const o = orbit.current
    const offset = new Vector3(
      Math.sin(o.phi) * Math.cos(o.theta),
      Math.cos(o.phi),
      Math.sin(o.phi) * Math.sin(o.theta),
    ).multiplyScalar(o.radius)
    const desired = focus.clone().add(offset).add(o.pan)
    if (state.shake > 0) {
      desired.x += (Math.random() - 0.5) * state.shake * 1.4
      desired.y += (Math.random() - 0.5) * state.shake * 1.4
    }
    camera.position.lerp(desired, 0.12)
    camera.up.set(0, 1, 0)
    camera.lookAt(focus)
  })
  return null
}

export function Scene() {
  const snap = useSession()
  const bg = snap.planet?.preset === 'mars' ? '#2a120c' : '#071018'
  return (
    <>
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[bg, 90, 240]} />
      <ambientLight intensity={0.42} />
      <directionalLight position={[40, 60, 20]} intensity={1.35} castShadow />
      <hemisphereLight
        args={[snap.planet?.preset === 'mars' ? '#e8a07a' : '#b9dcff', '#1b1b1b', 0.55]}
      />
      <CameraRig />
      {snap.planet && (
        <>
          <PlanetBody />
          <Water />
          <Atmosphere />
          <Clouds />
          {snap.blue && <TankView tank={snap.blue} accent="#3a86ff" />}
          {snap.red && <TankView tank={snap.red} accent="#e63946" />}
          <Guide />
          <Projectile />
          <Explosion />
        </>
      )}
    </>
  )
}
