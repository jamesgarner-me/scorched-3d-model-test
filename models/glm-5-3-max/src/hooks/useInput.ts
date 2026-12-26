import { useEffect } from 'react'
import { runtime } from '../state/runtime'
import { getState } from '../state/store'
import {
  startCharge,
  releaseCharge,
  toggleMenu,
  skipFlyover,
  playerActive,
} from '../game/controller'
import { sound } from '../audio/sound'
import { useStore } from '../state/store'

const GAME_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
])

/**
 * Global keyboard input. Arrow keys aim (held), Space charges/fires,
 * Escape opens the pause menu, ` toggles the debug panel. Aiming and firing
 * are ignored in demo mode; camera, pause and sound always work.
 */
export function useInput() {
  useEffect(() => {
    const onGesture = () => sound.ensure()
    window.addEventListener('pointerdown', onGesture)
    window.addEventListener('keydown', onGesture)

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      if (e.code === 'Escape') {
        e.preventDefault()
        toggleMenu()
        return
      }
      if (typing) return
      if (e.code === 'Backquote') {
        e.preventDefault()
        const s = getState()
        s.setDebugOpen(!s.debugOpen)
        return
      }
      if (GAME_KEYS.has(e.code)) {
        e.preventDefault()
        runtime.keys.add(e.code)
      }
      if (e.repeat) return
      if (e.code === 'Space') {
        const s = getState()
        if (s.phase === 'flyover') {
          skipFlyover()
          return
        }
        if (s.phase === 'aiming' && playerActive()) {
          startCharge()
        }
        return
      }
      if (e.code === 'Enter' && getState().phase === 'flyover') {
        skipFlyover()
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (GAME_KEYS.has(e.code)) {
        e.preventDefault()
        runtime.keys.delete(e.code)
      }
      if (e.code === 'Space') {
        const s = getState()
        if (s.phase === 'charging' && playerActive()) {
          releaseCharge()
        }
        return
      }
      if (e.code === 'Enter' && getState().phase === 'flyover') {
        skipFlyover()
      }
    }

    const onBlur = () => {
      // Never leave a charge stuck if the window loses focus.
      runtime.keys.clear()
      const s = getState()
      if (s.phase === 'charging' && playerActive()) {
        releaseCharge()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('pointerdown', onGesture)
      window.removeEventListener('keydown', onGesture)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
}

/** Click-to-skip for the flyover. */
export function useFlyoverSkip() {
  const phase = useStore((s) => s.phase)
  useEffect(() => {
    if (phase !== 'flyover') return
    const onClick = () => skipFlyover()
    window.addEventListener('pointerdown', onClick)
    return () => window.removeEventListener('pointerdown', onClick)
  }, [phase])
}
