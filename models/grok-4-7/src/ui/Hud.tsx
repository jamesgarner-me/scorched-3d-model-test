import { session } from '../game/session'
import { useSession } from '../hooks/useSession'

export function Hud() {
  const snap = useSession()
  if (!snap.blue || !snap.red || snap.phase === 'loading' || snap.phase === 'boot')
    return null
  const actor = snap.current === 'blue' ? snap.blue : snap.red
  const wind = snap.planet?.wind
  return (
    <div className="hud">
      <div className="hud-top">
        <Health
          name={snap.blue.name}
          value={snap.blue.health}
          max={snap.blue.maxHealth}
          colour="#3a86ff"
        />
        <div className="hud-centre">
          <div className="mode-pill">{snap.mode === 'demo' ? 'DEMO' : 'MATCH'}</div>
          <div>{snap.status}</div>
          {wind && (
            <div className="wind">
              Wind {wind.strength.toFixed(1)} · {wind.headingDeg.toFixed(0)}°
            </div>
          )}
        </div>
        <Health
          name={snap.red.name}
          value={snap.red.health}
          max={snap.red.maxHealth}
          colour="#e63946"
        />
      </div>
      <div className="hud-bottom">
        <div>
          Bearing {actor.bearing.toFixed(1)}° · Elevation {actor.elevation.toFixed(1)}°
        </div>
        <div className="power">
          <div
            className="power-fill"
            style={{ width: `${Math.round(snap.power * 100)}%` }}
          />
          <span>
            Power {snap.charging ? `${Math.round(snap.power * 100)}%` : 'hold Space'}
          </span>
        </div>
        <div className="hud-actions">
          <button type="button" onClick={() => session.togglePause()}>
            {snap.paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" onClick={() => session.toggleSound()}>
            Sound {snap.soundOn ? 'on' : 'off'}
          </button>
        </div>
      </div>
      {snap.damage && snap.phase !== 'aiming' && (
        <div className="damage">{snap.damage.text}</div>
      )}
      {snap.paused && <div className="banner">Paused</div>}
    </div>
  )
}

function Health({
  name,
  value,
  max,
  colour,
}: {
  name: string
  value: number
  max: number
  colour: string
}) {
  return (
    <div className="health">
      <div className="health-name">{name}</div>
      <div className="health-bar">
        <div style={{ width: `${(value / max) * 100}%`, background: colour }} />
      </div>
      <div>{Math.round(value)}</div>
    </div>
  )
}
