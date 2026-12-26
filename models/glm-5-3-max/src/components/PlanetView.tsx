import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useStore } from '../state/store'
import { runtime } from '../state/runtime'
import { PRESETS } from '../game/presets'
import { Rng } from '../game/rng'
import { SimplexNoise, fbm } from '../game/noise'

/** Procedural cloud alpha texture (equirectangular). */
function makeCloudTexture(seed: number): THREE.CanvasTexture {
  const w = 512
  const h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(w, h)
  const noise = new SimplexNoise(new Rng(seed ^ 0xc10d5))
  for (let y = 0; y < h; y++) {
    const lat = (y / (h - 1)) * Math.PI // 0..PI
    const sy = Math.cos(lat)
    const sr = Math.sin(lat)
    for (let x = 0; x < w; x++) {
      const lon = (x / w) * Math.PI * 2
      const sx = sr * Math.cos(lon)
      const sz = sr * Math.sin(lon)
      const n = fbm(noise, sx * 3.1, sy * 3.1, sz * 3.1, 5)
      const a = Math.max(0, Math.min(1, (n + 0.12) * 2.6))
      const i = (y * w + x) * 4
      img.data[i] = 255
      img.data[i + 1] = 255
      img.data[i + 2] = 255
      img.data[i + 3] = Math.floor(a * 235)
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

const atmosphereVertex = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const atmosphereFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(-vViewPos))), 2.6);
    gl_FragColor = vec4(uColor, rim * uStrength);
  }
`

export function PlanetView() {
  const planetVersion = useStore((s) => s.planetVersion)
  const presetId = useStore((s) => s.presetId)
  const preset = PRESETS[presetId]
  const planet = runtime.planet!
  const cloudsRef = useRef<THREE.Mesh>(null)

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const positions = new Float32Array(planet.vertexCount * 3)
    const R = planet.radius
    for (let i = 0; i < planet.vertexCount; i++) {
      const r = R + planet.heights[i]
      positions[i * 3] = planet.dirs[i * 3] * r
      positions[i * 3 + 1] = planet.dirs[i * 3 + 1] * r
      positions[i * 3 + 2] = planet.dirs[i * 3 + 2] * r
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(planet.colors, 3))
    geo.setIndex(new THREE.BufferAttribute(planet.indices, 1))
    geo.computeVertexNormals()
    return geo
    // Rebuild whenever the planet or its carve version changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planet, planetVersion])

  const cloudTexture = useMemo(
    () => (preset.clouds ? makeCloudTexture(planet.seed) : null),
    [preset.clouds, planet.seed],
  )

  useFrame((_, delta) => {
    if (cloudsRef.current) {
      cloudsRef.current.rotation.y += delta * 0.006
    }
  })

  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial vertexColors roughness={0.94} metalness={0.02} />
      </mesh>
      {planet.hasWater ? (
        <mesh>
          <sphereGeometry args={[planet.waterRadius, 96, 64]} />
          <meshStandardMaterial
            color={new THREE.Color(...preset.water)}
            transparent
            opacity={preset.waterOpacity}
            roughness={0.16}
            metalness={0.08}
          />
        </mesh>
      ) : null}
      {cloudTexture ? (
        <mesh ref={cloudsRef}>
          <sphereGeometry args={[planet.radius * 1.055, 64, 48]} />
          <meshStandardMaterial
            map={cloudTexture}
            alphaMap={cloudTexture}
            transparent
            opacity={preset.cloudOpacity}
            depthWrite={false}
            color={new THREE.Color(...preset.cloudColour)}
            roughness={1}
          />
        </mesh>
      ) : null}
      {preset.cloudOpacity > 0 && !preset.clouds ? (
        // Faint dust haze on Mars-like worlds.
        <mesh>
          <sphereGeometry args={[planet.radius * 1.035, 48, 32]} />
          <meshBasicMaterial
            color={new THREE.Color(...preset.cloudColour)}
            transparent
            opacity={preset.cloudOpacity}
            depthWrite={false}
          />
        </mesh>
      ) : null}
      <mesh>
        <sphereGeometry args={[planet.radius * 1.16, 64, 48]} />
        <shaderMaterial
          vertexShader={atmosphereVertex}
          fragmentShader={atmosphereFragment}
          uniforms={{
            uColor: { value: new THREE.Color(...preset.atmosphere) },
            uStrength: { value: preset.atmosphereStrength },
          }}
          transparent
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}
