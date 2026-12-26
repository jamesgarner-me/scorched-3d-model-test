import { Canvas } from '@react-three/fiber'
import { Scene } from './Scene'

export function GameCanvas() {
  return (
    <div
      className="canvas-wrap"
      onContextMenu={(e) => e.preventDefault()}
    >
      <Canvas
        camera={{ fov: 50, near: 0.1, far: 5000, position: [0, 60, 260] }}
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <Scene />
      </Canvas>
    </div>
  )
}
