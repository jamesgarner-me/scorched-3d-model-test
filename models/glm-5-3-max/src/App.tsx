import { useEffect } from 'react'
import { useStore } from './state/store'
import { initMatch, readModeFromUrl } from './game/controller'
import { useInput, useFlyoverSkip } from './hooks/useInput'
import { GameCanvas } from './components/GameCanvas'
import { LoadingScreen } from './components/LoadingScreen'
import { HUD } from './components/HUD'
import { EscapeMenu } from './components/EscapeMenu'
import { WinnerOverlay } from './components/WinnerOverlay'
import { DebugPanel } from './components/DebugPanel'

export default function App() {
  useInput()
  useFlyoverSkip()
  const phase = useStore((s) => s.phase)

  useEffect(() => {
    const mode = readModeFromUrl()
    void initMatch({ mode })
  }, [])

  const inMatch = phase !== 'boot' && phase !== 'loading'

  return (
    <div className="app">
      <GameCanvas />
      {phase === 'boot' || phase === 'loading' ? <LoadingScreen /> : null}
      {inMatch ? <HUD /> : null}
      {inMatch && phase === 'flyover' ? (
        <div className="skip-hint">click or press space to skip</div>
      ) : null}
      <EscapeMenu />
      <WinnerOverlay />
      <DebugPanel />
    </div>
  )
}
