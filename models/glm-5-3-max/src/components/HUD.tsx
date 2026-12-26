import { useEffect, useRef, useState } from 'react'
import { useStore, Side } from '../state/store'
import { runtime } from '../state/runtime'
import { PRESETS } from '../game/presets'
import { toggleMenu } from '../game/controller'
import { aimDirection } from '../game/planet'
import { dot, add, scale, norm } from '../game/vec3'

function HealthBar({ side }: { side: Side }) {
  const tank = useStore((s) => s.tanks[side])
  const turn = useStore((s) => s.turn)
  const pct = Math.max(0, (tank.hp / tank.maxHp) * 100)
  const active = turn === side && tank.alive
  return (
    <div className={`health-card ${side} ${active ? 'active' : ''} ${tank.alive ? '' : 'dead'}`}>
      <div className="health-name">
        <span className={`dot ${side}`} />
        {tank.name}
      </div>
      <div className="health-bar">
        <div className={`health-fill ${side}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="health-num">
        {Math.ceil(tank.hp)} / {tank.maxHp}
      </div>
    </div>
  )
}

function WindIndicator() {
  const wind = useStore((s) => s.wind)
  const windStrength = useStore((s) => s.windStrength)
  const turn = useStore((s) => s.turn)
  const tanks = useStore((s) => s.tanks)
  const aim = useStore((s) => s.aim)
  const mode = useStore((s) => s.mode)

  // Wind direction relative to the acting tank's aim (0° = along the barrel).
  const tank = tanks[turn]
  const w = wind
  const up = tank.normal
  const windT = add(w, scale(up, -dot(w, up)))
  const forward =
    turn === 'blue' && mode === 'play'
      ? aimDirection(tank.basis, aim.bearing, 0)
      : norm(add(tanks[turn === 'blue' ? 'red' : 'blue'].pos, scale(up, -dot(tanks[turn === 'blue' ? 'red' : 'blue'].pos, up))))
  const right = { x: 0, y: 0, z: 0 }
  // right = cross(forward, up)
  right.x = forward.y * up.z - forward.z * up.y
  right.y = forward.z * up.x - forward.x * up.z
  right.z = forward.x * up.y - forward.y * up.x
  const angle = Math.atan2(dot(windT, right), dot(windT, forward))
  const deg = (angle * 180) / Math.PI
  const display = (windStrength * 8).toFixed(1)
  const calm = windStrength < 0.02
  return (
    <div className="wind" title="Wind relative to your aim">
      <svg className="wind-arrow" viewBox="-50 -50 100 100" style={{ transform: `rotate(${deg}deg)`, opacity: calm ? 0.25 : 1 }}>
        <path d="M0,-34 L10,-8 L3,-8 L3,30 L-3,30 L-3,-8 L-10,-8 Z" fill="currentColor" />
      </svg>
      <div className="wind-info">
        <div className="wind-label">WIND</div>
        <div className="wind-strength">{calm ? 'calm' : `${display} m/s`}</div>
      </div>
    </div>
  )
}

function TurnBanner() {
  const phase = useStore((s) => s.phase)
  const turn = useStore((s) => s.turn)
  const mode = useStore((s) => s.mode)
  const tanks = useStore((s) => s.tanks)
  const tank = tanks[turn]
  let text = ''
  if (phase === 'flyover') text = 'Surveying the world…'
  else if (phase === 'turnStart' || phase === 'aiming') text = `${tank.name.toUpperCase()}${mode === 'play' && turn === 'blue' ? 'R TURN' : ' IS AIMING…'}`
  else if (phase === 'charging') text = 'RELEASE TO FIRE'
  else if (phase === 'aiThinking') text = `${tank.name.toUpperCase()} IS AIMING…`
  else if (phase === 'flight') text = 'SHOT IN FLIGHT'
  else if (phase === 'impact') text = 'IMPACT'
  else if (phase === 'destruction') text = 'DESTROYED'
  return (
    <div className={`turn-banner ${turn}`}>
      <span className={`dot ${turn}`} />
      {text}
    </div>
  )
}

function Readout() {
  const readout = useStore((s) => s.readout)
  const clearReadout = useStore((s) => s.clearReadout)
  const timer = useRef<number | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!readout) return
    setVisible(true)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setVisible(false)
      clearReadout(readout.id)
    }, 2600)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [readout, clearReadout])
  if (!readout || !visible) return null
  return <div className={`readout ${readout.kind}`}>{readout.text}</div>
}

function PowerMeter() {
  const power = useStore((s) => s.power)
  const charging = useStore((s) => s.charging)
  const lastPower = useStore((s) => s.tanks.blue.lastPower)
  const mode = useStore((s) => s.mode)
  const turn = useStore((s) => s.turn)
  const show = mode === 'play' && turn === 'blue'
  if (!show) return null
  return (
    <div className={`power-meter ${charging ? 'charging' : ''}`}>
      <div className="power-track">
        <div className="power-fill" style={{ width: `${charging ? power : 0}%` }} />
        <div className="power-last" style={{ left: `${lastPower}%` }} title="Last shot power" />
      </div>
      <div className="power-label">
        POWER <span className="power-num">{charging ? Math.round(power) : Math.round(lastPower)}</span>
        {charging ? '' : ' (last)'}
      </div>
    </div>
  )
}

function AimReadout() {
  const aim = useStore((s) => s.aim)
  const mode = useStore((s) => s.mode)
  const turn = useStore((s) => s.turn)
  if (mode !== 'play' || turn !== 'blue') return null
  const brg = Math.round((((aim.bearing * 180) / Math.PI) % 360 + 360) % 360)
  const el = Math.round((aim.elevation * 180) / Math.PI)
  return (
    <div className="aim-readout">
      <span>BRG <b>{String(brg).padStart(3, '0')}°</b></span>
      <span>EL <b>{el}°</b></span>
    </div>
  )
}

export function HUD() {
  const mode = useStore((s) => s.mode)
  const presetId = useStore((s) => s.presetId)
  const phase = useStore((s) => s.phase)
  const hintVisible = useStore((s) => s.hintVisible)
  const paused = useStore((s) => s.paused)
  const preset = PRESETS[presetId]
  const planet = runtime.planet
  return (
    <div className="hud">
      <div className="hud-top">
        <HealthBar side="blue" />
        <div className="hud-centre">
          <TurnBanner />
          <WindIndicator />
          <Readout />
        </div>
        <div className="hud-top-right">
          {mode === 'demo' ? <div className="demo-badge">DEMO · COMPUTER VS COMPUTER</div> : null}
          <HealthBar side="red" />
        </div>
      </div>

      <div className="hud-bottom">
        <AimReadout />
        <div className="hud-bottom-centre">
          {hintVisible && phase === 'aiming' ? (
            <div className="hint">
              ← → bearing · ↑ ↓ elevation · hold <b>SPACE</b> to charge, release to fire · drag to
              orbit · wheel to zoom
            </div>
          ) : null}
          {mode === 'demo' && phase !== 'gameOver' ? (
            <div className="hint">Spectating — the computers are playing. Drag to orbit.</div>
          ) : null}
          <PowerMeter />
        </div>
        <div className="hud-bottom-right">
          <div className="planet-chip" title={preset.blurb}>
            {preset.label} · R {planet ? Math.round(planet.radius) : '–'}
          </div>
          <button className="icon-btn" onClick={toggleMenu} title="Menu (Escape)">
            {paused ? '▶' : '⏸'}
          </button>
        </div>
      </div>
    </div>
  )
}
