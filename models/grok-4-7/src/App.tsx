import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { session } from './game/session'
import { Scene } from './render/Scene'
import { Hud } from './ui/Hud'
import { Overlays } from './ui/Overlays'
import './index.css'

export default function App() {
  useEffect(() => {
    session.boot()
    const down = (e: KeyboardEvent) => {
      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)
      ) {
        e.preventDefault()
      }
      session.keyDown(e.code)
    }
    const up = (e: KeyboardEvent) => session.keyUp(e.code)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  return (
    <div className="app">
      <Canvas camera={{ position: [0, 40, 120], fov: 50, near: 0.1, far: 600 }} shadows>
        <Scene />
      </Canvas>
      <Hud />
      <Overlays />
    </div>
  )
}
