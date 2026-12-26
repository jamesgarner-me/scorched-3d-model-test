import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Match } from './game.ts'
import type { Config, Mode } from './game.ts'
import { defaults, len, tuningRegistry } from './world.ts'
import type { Tuning } from './world.ts'
import { Icon, Logo, TankIcon } from './icons.tsx'
import { Scene } from './scene.tsx'
import { paintSky, moon } from './sky.ts'
import { AudioFX } from './sound.ts'
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/orbitron/latin-800.css'
import '@fontsource/orbitron/latin-900.css'
import './style.css'

const audio = new AudioFX()
const seed = () => Math.floor(Math.random() * 2147483647)
const tuning = { ...defaults }

function Sky({ mars }: { mars: boolean }) {
  const sky = useRef<HTMLCanvasElement>(null),
    satellite = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    paintSky(sky.current!, mars)
    moon(satellite.current!)
  }, [mars])
  return (
    <>
      <canvas ref={sky} className="sky" />
      <canvas ref={satellite} className="moon" width="256" height="256" />
    </>
  )
}
function Health({ game, i }: { game: Match; i: number }) {
  return (
    <div className={'health side' + i}>
      <div className="vitals">
        <TankIcon />
        <b>{game.names[i]}</b>
        <strong>
          {game.hp[i]} <span>/ {game.maxHp}</span>
        </strong>
      </div>
      <div className="bar">
        <div style={{ width: (100 * game.hp[i]) / game.maxHp + '%' }} />
      </div>
    </div>
  )
}
function Dial({ game }: { game: Match }) {
  const deg = (Math.atan2(game.wind[2], game.wind[0]) * 180) / Math.PI + 90
  return (
    <div className="wind" title="Wind acceleration relative to the starting view">
      <svg className="dial" viewBox="0 0 80 80">
        <circle cx="40" cy="40" r="38" fill="#0b1424" stroke="#546178" strokeWidth="1.2" />
        {Array.from({ length: 32 }, (_, i) => (
          <path
            d={i % 4 ? 'M40 6v3' : 'M40 5v6'}
            stroke={i % 4 ? '#5c687a' : '#d1d9ed'}
            strokeWidth={i % 4 ? 1 : 2}
            transform={'rotate(' + i * 11.25 + ' 40 40)'}
            key={i}
          />
        ))}
        <path transform={'rotate(' + deg + ' 40 40)'} d="M40 16 56 59 40 49 24 59Z" fill="currentColor" />
      </svg>
      <div>
        <Icon name="wind" />
        {len(game.wind).toFixed(1)} <small>m/s²</small>
      </div>
    </div>
  )
}
function Angle({ bearing, value }: { bearing?: boolean; value: number }) {
  return (
    <div className="angle">
      <div className="stat">
        <Icon name={bearing ? 'bearing' : 'elevation'} />
        {bearing ? 'Bearing' : 'Elevation'}
      </div>
      <div className="reading">{Math.abs(value) < 0.05 ? '0.0' : value.toFixed(1)}°</div>
      <div className={bearing ? 'keys' : 'keys vertical'}>
        <kbd>
          <Icon name="left" />
        </kbd>
        <kbd>
          <Icon name="left" />
        </kbd>
      </div>
    </div>
  )
}
function Hud({ game }: { game: Match }) {
  const { phase, human, charge, side, demo, names, aim } = game
  const aiming = phase === 'aim'
  const text =
    phase === 'flight'
      ? 'Shot in flight'
      : phase === 'impact'
        ? game.shot?.water
          ? 'Splash'
          : game.dealt.some(Boolean)
            ? 'Hit'
            : 'Miss'
        : human
          ? charge === null
            ? 'Your turn'
            : 'Charging'
          : names[side] + (charge === null ? ' aiming' : ' charging')
  return (
    <>
      <header>
        <Logo />
        <div className="score">
          <Health game={game} i={0} />
          <Dial game={game} />
          <Health game={game} i={1} />
        </div>
      </header>
      {names.map((name, i) => (
        <div key={i} id={'marker' + i} className={'marker side' + i}>
          <span>{name}</span>
          <i />
        </div>
      ))}
      {phase === 'impact' &&
        game.dealt.map((d, i) =>
          d > 0 ? (
            <div key={i} className={'damage side' + i}>
              {names[i]} −{d} HP
            </div>
          ) : null,
        )}
      <footer>
        <div className="world">
          <Icon name="globe" />
          <div>
            <b>{game.world.preset}</b>
            <span>Gravity {game.world.gravity} m/s²</span>
          </div>
        </div>
        <div className="console">
          <div className={'turn ' + (side ? 'red' : demo ? 'blue' : '')}>
            <i />
            {demo ? 'Demo · ' : ''}
            {text}
            <i />
          </div>
          <div className="instruments">
            <Angle bearing value={aim.bearing} />
            <Angle value={aim.elevation} />
            <div className="power">
              <div className="stat">
                <Icon name="power" />
                Power<strong>{Math.round(game.power)}%</strong>
              </div>
              <div className="bar">
                <div style={{ width: game.power + '%' }} />
              </div>
              <div className="instruction">
                {aiming && human ? (
                  charge === null ? (
                    <>
                      <span>Hold</span>
                      <kbd>Space</kbd>
                      <span>to fire</span>
                    </>
                  ) : (
                    <>
                      <span>Release</span>
                      <kbd>Space</kbd>
                      <span>to fire</span>
                    </>
                  )
                ) : aiming ? (
                  'Computer targeting'
                ) : phase === 'flight' ? (
                  'Tracking projectile'
                ) : (
                  'Impact confirmed'
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="controls">
          <span>
            <Icon name="mouse" />
            Drag to orbit
          </span>
          <span>
            <Icon name="mouse" />
            Right drag to pan
          </span>
          <span>
            <Icon name="wheel" />
            Scroll to zoom
          </span>
        </div>
      </footer>
    </>
  )
}

type Restart = (c: Config) => void
function Menu({ game, resume, restart }: { game: Match; resume: () => void; restart: Restart }) {
  const [config, set] = useState(game.config)
  const over = game.phase === 'over'
  const title = game.demo ? game.names[1 - game.dead] + ' wins' : game.dead === 1 ? 'You win' : 'CPU wins'
  const choose = (mode: Mode) => restart({ ...config, mode, seed: seed() })
  return (
    <div className="cover" role="dialog" aria-label={over ? 'Match complete' : 'Paused'}>
      <section className="menu">
        <div className="kicker">
          {game.demo ? 'Demo · ' : ''}
          {game.world.preset} / {game.config.difficulty}
        </div>
        <h1>{over ? title : 'Paused'}</h1>
        {!over && (
          <button className="primary" onClick={resume}>
            Resume <kbd>Esc</kbd>
          </button>
        )}
        <h2>New match</h2>
        <label>Planet</label>
        <div className="options">
          {(['Earth', 'Mars'] as const).map((p) => (
            <button key={p} aria-pressed={config.preset === p} onClick={() => set({ ...config, preset: p })}>
              <i className={p} />
              {p}
            </button>
          ))}
        </div>
        <label>Difficulty</label>
        <div className="options">
          {(['Easy', 'Medium', 'Hard'] as const).map((d) => (
            <button
              key={d}
              aria-pressed={config.difficulty === d}
              onClick={() => set({ ...config, difficulty: d })}
            >
              {d}
            </button>
          ))}
        </div>
        {(['play', 'demo'] as const).map((mode) => (
          <button key={mode} className="mode" onClick={() => choose(mode)}>
            {mode === 'demo' ? 'Computer vs computer' : 'You vs computer'}
            {mode === game.config.mode && <small>Current</small>}
            <Icon name="chevron" />
          </button>
        ))}
        {over && (
          <button className="primary" onClick={() => choose(game.config.mode)}>
            New Match <Icon name="chevron" />
          </button>
        )}
      </section>
    </div>
  )
}
function Debug({ game, restart }: { game: Match; restart: Restart }) {
  const [s, set] = useState(String(game.config.seed))
  const m = game.metrics
  return (
    <aside>
      <b>Diagnostics · backquote</b>
      <details open>
        <summary>Performance</summary>
        {(1000 / m.frame).toFixed(0)} FPS / {m.frame.toFixed(1)} ms
        <br />
        Generation {m.gen.toFixed(1)} ms
        <br />
        AI solve {m.solve.toFixed(1)} ms
        <br />
        Crater {m.crater.toFixed(1)} ms
      </details>
      <details open>
        <summary>World</summary>
        <label>
          Seed <input type="number" value={s} onChange={(e) => set(e.target.value)} />
        </label>
        <button onClick={() => restart({ ...game.config, seed: Number(s) })}>Regenerate</button>
      </details>
      {['live', 'next-shot', 'regenerate', 'new-match'].map((kind) => (
        <details key={kind}>
          <summary>{kind}</summary>
          {(Object.keys(tuningRegistry) as (keyof Tuning)[]).map((k) => {
            const [, min, max, step, type] = tuningRegistry[k]
            return type === kind ? (
              <label key={k}>
                {k} {tuning[k]}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  defaultValue={tuning[k]}
                  onChange={(e) => (tuning[k] = Number(e.target.value))}
                />
              </label>
            ) : null
          })}
        </details>
      ))}
    </aside>
  )
}
function App() {
  const [config, setConfig] = useState<Config>(() => ({
    seed: seed(),
    preset: 'Earth',
    difficulty: 'Medium',
    mode: new URLSearchParams(location.search).get('mode') === 'demo' ? 'demo' : 'play',
  }))
  const [game, setGame] = useState<Match | null>(null)
  const [debug, toggleDebug] = useState(false)
  const [progress, setProgress] = useState(0)
  const [, render] = useState(0)
  const refresh = useCallback(() => render((t) => t + 1), [])
  useEffect(() => {
    setProgress(12)
    const a = setTimeout(() => setProgress(48), 120)
    const b = setTimeout(() => {
      const match = new Match(config, tuning)
      match.onSound = (event) => audio.play(event, match.flightTime)
      setGame(match)
      setProgress(86)
    }, 380)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [config])
  const restart: Restart = (c) => {
    const url = new URL(location.href)
    if (c.mode === 'demo') url.searchParams.set('mode', 'demo')
    else url.searchParams.delete('mode')
    history.replaceState(history.state, '', url)
    audio.stop()
    setGame(null)
    setProgress(0)
    setConfig(c)
  }
  const pause = useCallback(() => {
    if (!game || game.phase === 'over') return
    game.pause()
    if (game.paused) audio.stop()
    else audio.unlock()
    refresh()
  }, [game, refresh])
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (!game) return
      audio.unlock()
      if (e.code === 'Escape' && !e.repeat) {
        pause()
        return
      }
      if (import.meta.env.DEV && e.code === 'Backquote' && !e.repeat) toggleDebug((x) => !x)
      if (e.target instanceof HTMLInputElement || game.paused || game.phase === 'over') return
      if (e.code === 'Space' || e.code.startsWith('Arrow')) {
        e.preventDefault()
        if (!e.repeat) game.press(e.code)
      }
    }
    const up = (e: KeyboardEvent) => game?.release(e.code)
    const blur = () => game?.clearInput()
    const unlock = () => audio.unlock()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    window.addEventListener('pointerdown', unlock)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      window.removeEventListener('pointerdown', unlock)
    }
  }, [game, pause])
  const loading = !game || (game.time === 0 && !game.paused)
  const menu = game && (game.paused || game.phase === 'over')
  return (
    <main>
      <Sky mars={config.preset === 'Mars'} />
      {game && <Scene game={game} refresh={refresh} />}
      <div className="shade" />
      {game && game.phase !== 'intro' && <Hud game={game} />}
      {game && (
        <div className="buttons">
          <button
            aria-label={audio.muted ? 'Enable sound' : 'Mute sound'}
            title="Toggle sound"
            onClick={(e) => {
              audio.muted = !audio.muted
              if (audio.muted) audio.stop()
              else audio.unlock()
              refresh()
              e.currentTarget.blur()
            }}
          >
            <Icon name={audio.muted ? 'mute' : 'sound'} />
          </button>
          {!menu && (
            <button aria-label="Pause" title="Pause (Esc)" onClick={pause}>
              <Icon name="pause" />
            </button>
          )}
        </div>
      )}
      {loading && (
        <div className="loading">
          <Logo />
          <div className="bar">
            <div style={{ width: progress + '%' }} />
          </div>
          Generating {config.preset} · {progress}%
        </div>
      )}
      {menu && <Menu game={game} resume={pause} restart={restart} />}
      {import.meta.env.DEV && debug && game && <Debug game={game} restart={restart} />}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
