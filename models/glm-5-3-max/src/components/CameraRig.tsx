import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { getState } from '../state/store'
import { runtime } from '../state/runtime'
import { tuning } from '../game/tuning'
import { aimDirection } from '../game/planet'

const FLYOVER_DUR = 4.6

function sphericalPos(theta: number, phi: number, dist: number, out: THREE.Vector3): THREE.Vector3 {
  const sinPhi = Math.sin(phi)
  out.set(dist * sinPhi * Math.cos(theta), dist * Math.cos(phi), dist * sinPhi * Math.sin(theta))
  return out
}

/**
 * Camera director. Orbit controls are live while the player can act; during
 * the flyover, shot chase, impact hold, destruction and game over the camera
 * is driven cinematically. While aiming, the camera gently eases behind the
 * acting tank's turret unless the user has recently dragged the view.
 */
export function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const look = useRef(new THREE.Vector3(0, 0, 0))
  const desiredPos = useRef(new THREE.Vector3(0, 60, 260))
  const desiredLook = useRef(new THREE.Vector3(0, 0, 0))
  const prevPhase = useRef<string>('')
  const gameOverAngle = useRef(0)
  const destructionAngle = useRef(0)
  const tangent1 = useRef(new THREE.Vector3(1, 0, 0))
  const tangent2 = useRef(new THREE.Vector3(0, 0, 1))

  useEffect(() => {
    if (!controls) return
    const onStart = () => {
      runtime.lastUserOrbit = performance.now()
      runtime.followUntil = 0
    }
    controls.addEventListener('start', onStart)
    return () => controls.removeEventListener('start', onStart)
  }, [controls])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const s = getState()
    const planet = runtime.planet
    if (!planet) return

    const cine =
      s.phase === 'flyover' ||
      s.phase === 'flight' ||
      s.phase === 'impact' ||
      s.phase === 'destruction' ||
      s.phase === 'gameOver'

    // Entering impact/destruction: freeze a nice viewing pose.
    if (s.phase !== prevPhase.current) {
      if (s.phase === 'impact') {
        const p = runtime.impactHold.pos
        const up = new THREE.Vector3(p.x, p.y, p.z).normalize()
        const side = new THREE.Vector3().crossVectors(up, camera.position).normalize()
        if (side.lengthSq() < 0.01) side.set(1, 0, 0)
        desiredPos.current.copy(p).addScaledVector(up, 7).addScaledVector(side, 10)
        desiredLook.current.copy(p)
      } else if (s.phase === 'destruction') {
        const p = runtime.destruction.pos
        const up = new THREE.Vector3(p.x, p.y, p.z).normalize()
        tangent1.current.crossVectors(up, new THREE.Vector3(0, 1, 0))
        if (tangent1.current.lengthSq() < 0.01) tangent1.current.set(1, 0, 0)
        tangent1.current.normalize()
        tangent2.current.crossVectors(up, tangent1.current).normalize()
        destructionAngle.current = Math.atan2(
          camera.position.x * tangent2.current.x + camera.position.y * tangent2.current.y + camera.position.z * tangent2.current.z,
          camera.position.x * tangent1.current.x + camera.position.y * tangent1.current.y + camera.position.z * tangent1.current.z,
        )
      } else if (s.phase === 'gameOver') {
        gameOverAngle.current = Math.atan2(camera.position.z, camera.position.x)
      }
      prevPhase.current = s.phase
    }

    if (cine) {
      if (controls && controls.enabled) {
        controls.target.copy(look.current)
        controls.enabled = false
      }
      const R = planet.radius
      if (s.phase === 'flyover') {
        const t = Math.min(1, runtime.flyover.t / FLYOVER_DUR)
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        sphericalPos(-0.6 + ease * 5.4, 1.32 - ease * 0.34, R * (2.75 - ease * 0.85), desiredPos.current)
        desiredLook.current.set(0, 0, 0)
      } else if (s.phase === 'flight' && runtime.shot) {
        const sh = runtime.shot.state
        const p = new THREE.Vector3(sh.x, sh.y, sh.z)
        const v = new THREE.Vector3(sh.vx, sh.vy, sh.vz)
        const speed = v.length() || 1
        const up = p.clone().normalize()
        desiredPos.current
          .copy(p)
          .addScaledVector(v.divideScalar(speed), -(8 + speed * 0.18))
          .addScaledVector(up, 3.4)
        desiredLook.current.copy(p).addScaledVector(v, 5)
      } else if (s.phase === 'impact') {
        // desired pose frozen on entry
      } else if (s.phase === 'destruction') {
        destructionAngle.current += dt * 0.28
        const p = runtime.destruction.pos
        const up = new THREE.Vector3(p.x, p.y, p.z).normalize()
        desiredPos.current
          .copy(p)
          .addScaledVector(tangent1.current, Math.cos(destructionAngle.current) * R * 0.3)
          .addScaledVector(tangent2.current, Math.sin(destructionAngle.current) * R * 0.3)
          .addScaledVector(up, R * 0.2)
        desiredLook.current.copy(p)
      } else if (s.phase === 'gameOver') {
        gameOverAngle.current += dt * 0.05
        sphericalPos(gameOverAngle.current, 1.08, R * 2.35, desiredPos.current)
        desiredLook.current.set(0, 0, 0)
      }
      const k = 1 - Math.exp(-tuning.get('camDamping') * dt)
      camera.position.lerp(desiredPos.current, k)
      look.current.lerp(desiredLook.current, Math.min(1, k * 1.3))
      // Planet-centric up avoids gimbal flips near the poles.
      camera.up.copy(camera.position).normalize()
      camera.lookAt(look.current)
    } else {
      // Orbit mode.
      if (controls && !controls.enabled) {
        controls.target.copy(look.current)
        controls.enabled = true
        controls.update()
      }
      if (controls) {
        const follow = runtime.followUntil > performance.now()
        if (follow) {
          const tank = s.tanks[s.turn]
          const enemy = s.tanks[s.turn === 'blue' ? 'red' : 'blue']
          // Forward: the player's current aim, or toward the enemy for AI turns.
          let f: THREE.Vector3
          if (s.turn === 'blue' && s.mode === 'play') {
            const d = aimDirection(tank.basis, s.aim.bearing, 0)
            f = new THREE.Vector3(d.x, d.y, d.z)
          } else {
            f = new THREE.Vector3(
              enemy.pos.x - tank.pos.x,
              enemy.pos.y - tank.pos.y,
              enemy.pos.z - tank.pos.z,
            )
            const up = new THREE.Vector3(tank.normal.x, tank.normal.y, tank.normal.z)
            f.addScaledVector(up, -f.dot(up))
            if (f.lengthSq() < 0.01) f.set(0, 0, 1)
            f.normalize()
          }
          const up = new THREE.Vector3(tank.normal.x, tank.normal.y, tank.normal.z)
          const dist = THREE.MathUtils.clamp(camera.position.distanceTo(new THREE.Vector3(tank.pos.x, tank.pos.y, tank.pos.z)), planet.radius * 0.22, planet.radius * 0.85)
          const pos = new THREE.Vector3(tank.pos.x, tank.pos.y, tank.pos.z)
            .addScaledVector(f, -dist * 0.92)
            .addScaledVector(up, dist * 0.4)
          const lookTarget = new THREE.Vector3(tank.pos.x, tank.pos.y, tank.pos.z).addScaledVector(f, dist * 1.1)
          const k = 1 - Math.exp(-tuning.get('camFollowStrength') * dt)
          camera.position.lerp(pos, k)
          controls.target.lerp(lookTarget, Math.min(1, k * 1.2))
        } else {
          look.current.copy(controls.target)
        }
        controls.update()
      }
    }

    // Camera shake on big impacts.
    if (runtime.camShake > 0.001) {
      runtime.camShake = Math.max(0, runtime.camShake - dt * 0.55)
      const amp = runtime.camShake * runtime.camShake * 0.045
      camera.rotation.z += (Math.random() - 0.5) * amp
      camera.rotation.x += (Math.random() - 0.5) * amp * 0.6
    }
  })

  return null
}
