import { session } from '../game/session'
import { useSession } from '../hooks/useSession'
import type { Difficulty, MatchMode, PresetId } from '../sim/types'
import { DebugPanel } from './DebugPanel'

export function Overlays() {
  const snap = useSession()
  return (
    <>
      {snap.phase === 'boot' && <StartScreen />}
      {snap.phase === 'loading' && <Loading />}
      {snap.phase === 'ended' && <Winner />}
      {snap.menuOpen && snap.phase !== 'ended' && <ModeMenu />}
      {import.meta.env.DEV && <DebugPanel />}
    </>
  )
}

function StartScreen() {
  const snap = useSession()
  return (
    <div className="overlay">
      <div className="card">
        <h1>Planetary Artillery</h1>
        <p>Pick a world and difficulty, then start a fresh planet.</p>
        <div className="choices">
          <PresetPick />
          <DifficultyPick />
        </div>
        <ModeButtons current={snap.mode} />
      </div>
    </div>
  )
}

function Loading() {
  const snap = useSession()
  return (
    <div className="overlay">
      <div className="card">
        <h1>Planetary Artillery</h1>
        <p>Generating a fresh world. Curvature, gravity and wind decide the duel.</p>
        <div className="progress">
          <div style={{ width: `${Math.round(snap.loadProgress * 100)}%` }} />
        </div>
        <p className="muted">
          {snap.loadLabel} · {Math.round(snap.loadProgress * 100)}%
        </p>
      </div>
    </div>
  )
}

function Winner() {
  const snap = useSession()
  const winner = snap.winner === 'blue' ? snap.blue : snap.red
  return (
    <div className="overlay">
      <div className="card">
        <h1>{snap.mode === 'demo' ? 'Demo over' : 'Match over'}</h1>
        <p>
          {winner?.name ?? 'Nobody'} wins
          {snap.mode === 'demo' ? ' the computer duel.' : '.'}
        </p>
        <ModeButtons current={snap.mode} />
      </div>
    </div>
  )
}

function ModeMenu() {
  const snap = useSession()
  return (
    <div className="overlay">
      <div className="card">
        <h1>New match</h1>
        <p>Choose a mode. The current planet and shots are discarded.</p>
        <PresetPick />
        <DifficultyPick />
        <ModeButtons current={snap.mode} />
        <button type="button" className="ghost" onClick={() => session.closeMenu()}>
          Resume
        </button>
      </div>
    </div>
  )
}

function ModeButtons({ current }: { current: MatchMode }) {
  const snap = useSession()
  const start = (mode: MatchMode) => {
    session.startMatch(mode, snap.preset, snap.difficulty)
  }
  return (
    <div className="mode-row">
      <button
        type="button"
        className={current === 'player' ? 'marked' : ''}
        onClick={() => start('player')}
      >
        You vs computer
      </button>
      <button
        type="button"
        className={current === 'demo' ? 'marked' : ''}
        onClick={() => start('demo')}
      >
        Computer vs computer
      </button>
    </div>
  )
}

function PresetPick() {
  const snap = useSession()
  const pick = (preset: PresetId) => session.setPreset(preset)
  return (
    <div className="mode-row">
      <button
        type="button"
        className={snap.preset === 'earth' ? 'marked' : ''}
        onClick={() => pick('earth')}
      >
        Earth-like
      </button>
      <button
        type="button"
        className={snap.preset === 'mars' ? 'marked' : ''}
        onClick={() => pick('mars')}
      >
        Mars-like
      </button>
    </div>
  )
}

function DifficultyPick() {
  const snap = useSession()
  const pick = (difficulty: Difficulty) => session.setDifficulty(difficulty)
  return (
    <div className="mode-row">
      {(['easy', 'medium', 'hard'] as Difficulty[]).map((level) => (
        <button
          key={level}
          type="button"
          className={snap.difficulty === level ? 'marked' : ''}
          onClick={() => pick(level)}
        >
          {level}
        </button>
      ))}
    </div>
  )
}
