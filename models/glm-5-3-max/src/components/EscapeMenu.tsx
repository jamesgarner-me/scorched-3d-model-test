import { useStore } from '../state/store'
import { closeMenu, newMatch, toggleMenu } from '../game/controller'
import { sound } from '../audio/sound'
import { Difficulty } from '../game/ai'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="menu-row">
      <span className="menu-label">{label}</span>
      <div className="menu-options">{children}</div>
    </div>
  )
}

function Option({
  active,
  onClick,
  children,
}: {
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button className={`option ${active ? 'active' : ''}`} onClick={onClick}>
      {active ? '● ' : ''}
      {children}
    </button>
  )
}

export function EscapeMenu() {
  const paused = useStore((s) => s.paused)
  const mode = useStore((s) => s.mode)
  const difficulty = useStore((s) => s.difficulty)
  const nextPreset = useStore((s) => s.nextPreset)
  const soundOn = useStore((s) => s.soundOn)
  const setDifficulty = useStore((s) => s.setDifficulty)
  const setNextPreset = useStore((s) => s.setNextPreset)
  const toggleSound = useStore((s) => s.toggleSound)
  const setDebugOpen = useStore((s) => s.setDebugOpen)
  const debugOpen = useStore((s) => s.debugOpen)

  if (!paused) return null
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && closeMenu()}>
      <div className="menu-card">
        <h2>PAUSED</h2>
        <Row label="Sound">
          <Option active={soundOn} onClick={() => { sound.ui(); toggleSound() }}>
            {soundOn ? 'On' : 'Off'}
          </Option>
        </Row>
        <Row label="AI difficulty">
          {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
            <Option
              key={d}
              active={difficulty === d}
              onClick={() => {
                sound.ui()
                setDifficulty(d)
              }}
            >
              {d[0].toUpperCase() + d.slice(1)}
            </Option>
          ))}
        </Row>
        <Row label="Next planet">
          {(['earth', 'mars', 'random'] as const).map((p) => (
            <Option
              key={p}
              active={nextPreset === p}
              onClick={() => {
                sound.ui()
                setNextPreset(p)
              }}
            >
              {p === 'earth' ? 'Earth-like' : p === 'mars' ? 'Mars-like' : 'Random'}
            </Option>
          ))}
        </Row>
        <div className="menu-sep" />
        <div className="menu-row menu-new">
          <span className="menu-label">New match</span>
          <div className="menu-options">
            <Option active={mode === 'play'} onClick={() => newMatch('play')}>
              You vs computer
            </Option>
            <Option active={mode === 'demo'} onClick={() => newMatch('demo')}>
              Computer vs computer
            </Option>
          </div>
        </div>
        <button className="btn primary resume" onClick={toggleMenu}>
          Resume
        </button>
        <div className="menu-foot">
          <button
            className="link"
            onClick={() => {
              sound.ui()
              setDebugOpen(!debugOpen)
            }}
          >
            {debugOpen ? 'Hide' : 'Show'} debug panel (`) 
          </button>
          <span className="menu-hint">Left-drag orbit · wheel zoom · right-drag pan</span>
        </div>
      </div>
    </div>
  )
}
