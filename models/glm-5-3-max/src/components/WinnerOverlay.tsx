import { useStore } from '../state/store'
import { newMatch } from '../game/controller'

export function WinnerOverlay() {
  const phase = useStore((s) => s.phase)
  const winner = useStore((s) => s.winner)
  const mode = useStore((s) => s.mode)
  const tanks = useStore((s) => s.tanks)
  const shotsFired = useStore((s) => s.shotsFired)

  if (phase !== 'gameOver' || !winner) return null
  const tank = tanks[winner]
  const youWin = mode === 'play' && winner === 'blue'
  const title = youWin ? 'YOU WIN' : `${tank.name.toUpperCase()} WINS`
  const sub =
    mode === 'demo'
      ? `The demo is over — ${tank.name} takes the planet after ${shotsFired} shots.`
      : youWin
        ? `The red tank is scrap after ${shotsFired} shots.`
        : `Your tank is scrap after ${shotsFired} shots. Better luck on the next world.`

  return (
    <div className="overlay winner">
      <div className="winner-card">
        <div className={`winner-dot ${winner}`} />
        <h1>{title}</h1>
        <p>{sub}</p>
        <button className="btn primary big" onClick={() => newMatch()}>
          New Match
        </button>
        <div className="winner-modes">
          <span>Or switch mode:</span>
          <div className="menu-options">
            <button className={`option ${mode === 'play' ? 'active' : ''}`} onClick={() => newMatch('play')}>
              {mode === 'play' ? '● ' : ''}You vs computer
            </button>
            <button className={`option ${mode === 'demo' ? 'active' : ''}`} onClick={() => newMatch('demo')}>
              {mode === 'demo' ? '● ' : ''}Computer vs computer
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
