import { useFrame } from '@react-three/fiber'
import { Stars, OrbitControls } from '@react-three/drei'
import { useRef } from 'react'
import * as THREE from 'three'
import { useStore } from '../state/store'
import { runtime } from '../state/runtime'
import { tick } from '../game/controller'
import { PRESETS } from '../game/presets'
import { PlanetView } from './PlanetView'
import { TankView } from './TankView'
import { TrajectoryGuideView } from './TrajectoryGuideView'
import { ProjectileView } from './ProjectileView'
import { EffectsView } from './EffectsView'
import { CameraRig } from './CameraRig'

function GameLoop() {
  useFrame((_, delta) => {
    tick(delta)
  })
  return null
}

function Lights() {
  const presetId = useStore((s) => s.presetId)
  const preset = PRESETS[presetId]
  const sun = useRef<THREE.DirectionalLight>(null)
  return (
    <>
      <ambientLight intensity={preset.ambient} />
      <hemisphereLight
        args={[
          new THREE.Color(...preset.hemiSky),
          new THREE.Color(...preset.hemiGround),
          0.5,
        ]}
      />
      <directionalLight
        ref={sun}
        position={[180, 90, 120]}
        intensity={preset.sunIntensity}
        color={new THREE.Color(...preset.sun)}
      />
    </>
  )
}

export function Scene() {
  const planetVersion = useStore((s) => s.planetVersion)
  const hasPlanet = planetVersion > 0 && runtime.planet !== null
  return (
    <>
      <GameLoop />
      <color attach="background" args={[0x03050c]} />
      <Stars radius={1400} depth={220} count={4200} factor={7} saturation={0} fade speed={0.4} />
      <Lights />
      {hasPlanet ? (
        <>
          <PlanetView />
          <TankView side="blue" />
          <TankView side="red" />
          <TrajectoryGuideView />
          <ProjectileView />
          <EffectsView />
        </>
      ) : null}
      <CameraRig />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.09}
        minDistance={20}
        maxDistance={600}
        rotateSpeed={0.55}
        zoomSpeed={0.7}
        panSpeed={0.6}
        enabled={false}
      />
    </>
  )
}
