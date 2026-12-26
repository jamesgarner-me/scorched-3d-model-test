import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { runtime } from '../state/runtime'

const TRAIL_MAX = 4096

const trailVertex = /* glsl */ `
  attribute float aAlpha;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 130.0 / max(1.0, -mv.z) * (0.35 + vAlpha * 0.65);
    gl_Position = projectionMatrix * mv;
  }
`

const trailFragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(1.0, 0.72, 0.32, vAlpha * glow);
  }
`

/** The live shot: a glowing shell plus an additive tracer trail. */
export function ProjectileView() {
  const shellRef = useRef<THREE.Mesh>(null)
  const lightRef = useRef<THREE.PointLight>(null)

  const trail = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const positions = new Float32Array(TRAIL_MAX * 3)
    const alphas = new Float32Array(TRAIL_MAX)
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage))
    geo.setDrawRange(0, 0)
    const mat = new THREE.ShaderMaterial({
      vertexShader: trailVertex,
      fragmentShader: trailFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    return { geo, mat, alphas }
  }, [])

  useFrame(() => {
    const shell = shellRef.current
    const light = lightRef.current
    const shot = runtime.shot
    if (!shell) return
    if (!shot) {
      shell.visible = false
      if (light) light.intensity = 0
      trail.geo.setDrawRange(0, 0)
      return
    }
    shell.visible = true
    shell.position.set(shot.state.x, shot.state.y, shot.state.z)
    if (light) {
      light.position.copy(shell.position)
      light.intensity = 26
    }
    const n = shot.trailCount
    const posAttr = trail.geo.getAttribute('position') as THREE.BufferAttribute
    const alphaAttr = trail.geo.getAttribute('aAlpha') as THREE.BufferAttribute
    posAttr.array.set(shot.trail.subarray(0, n * 3))
    for (let i = 0; i < n; i++) {
      // Fade toward the tail.
      trail.alphas[i] = Math.max(0, 1 - (n - i) / 90) * 0.85
    }
    posAttr.needsUpdate = true
    alphaAttr.needsUpdate = true
    trail.geo.setDrawRange(0, n)
  })

  return (
    <group>
      <mesh ref={shellRef} visible={false}>
        <sphereGeometry args={[0.32, 12, 10]} />
        <meshBasicMaterial color="#ffd28a" />
      </mesh>
      <pointLight ref={lightRef} color="#ffb066" intensity={0} distance={55} decay={1.6} />
      <points geometry={trail.geo} material={trail.mat} frustumCulled={false} />
    </group>
  )
}
