import type { CSSProperties } from 'react';
import { sideNames, type Game, type UiState } from '../game/game';

function Health({ ui, side }: { ui: UiState; side: 0 | 1 }) {
  const value = ui.health[side];
  const share = Math.max(0, value / ui.maxHealth);
  const name = sideNames(ui.mode)[side];
  const active = ui.turn === side && ui.phase !== 'flyover' && ui.winner === null;
  return (
    <div className={`health ${side === 0 ? 'blue' : 'red'} ${active ? 'active' : ''}`}>
      <div className="health-head">
        <span className="name">{name}</span>
        <span className="value">{value}</span>
      </div>
      <div
        className="bar"
        role="meter"
        aria-label={`${name} health`}
        aria-valuemin={0}
        aria-valuemax={ui.maxHealth}
        aria-valuenow={value}
      >
        <i className="ghost" style={{ transform: `scaleX(${share})` }} />
        <i style={{ transform: `scaleX(${share})` }} />
      </div>
    </div>
  );
}

function turnText(ui: UiState): { title: string; detail: string } {
  const demo = ui.mode === 'demo';
  const name = sideNames(ui.mode)[ui.turn];
  const mine = !demo && ui.turn === 0;
  switch (ui.phase) {
    case 'aim':
      return { title: 'Your turn', detail: 'Arrows aim. Hold Space to charge, release to fire.' };
    case 'charge':
      return { title: 'Your turn', detail: 'Release Space to fire.' };
    case 'think':
      return { title: `${name}’s turn`, detail: 'Working out the shot' };
    case 'traverse':
      return { title: `${name}’s turn`, detail: 'Taking aim' };
    case 'ai-charge':
      return { title: `${name}’s turn`, detail: 'Charging' };
    case 'flight':
      return { title: mine ? 'Your shot' : `${name}’s shot`, detail: 'In flight' };
    case 'resolve':
      return { title: mine ? 'Your shot' : `${name}’s shot`, detail: 'Impact' };
    default:
      return { title: '', detail: '' };
  }
}

function windWords(relative: number, strength: number): string {
  if (strength === 0) return 'Calm';
  const a = Math.abs(relative);
  if (a < 30) return 'Tailwind';
  if (a > 150) return 'Headwind';
  return relative > 0 ? 'Pushes right' : 'Pushes left';
}

function Wind({ ui }: { ui: UiState }) {
  const words = windWords(ui.windRelative, ui.wind);
  return (
    <div className="wind" role="img" aria-label={`Wind ${ui.wind}, ${words}, relative to the barrel`}>
      <svg viewBox="-50 -50 100 100" aria-hidden="true">
        <circle r="44" className="dial" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} y1="-44" y2={i % 3 ? -40 : -36} transform={`rotate(${i * 30})`} className="tick" />
        ))}
        <path d="M-3.5 9 L-3.5 -7 L-2.2 -7 L-2.2 -25 L2.2 -25 L2.2 -7 L3.5 -7 L3.5 9 Z" className="gun" />
        {ui.wind > 0 && (
          <g transform={`rotate(${ui.windRelative})`} className="arrow">
            <line y1="31" y2="-20" />
            <path d="M0 -34 L8 -18 L-8 -18 Z" />
          </g>
        )}
      </svg>
      <div>
        <span className="label">Wind</span>
        <span className="figure">{ui.wind}</span>
        <span className="words">{words}</span>
      </div>
    </div>
  );
}

function Gunnery({ ui }: { ui: UiState }) {
  const charging = ui.phase === 'charge' || ui.phase === 'ai-charge';
  const shown = charging ? ui.power : ui.lastPower;
  const style = { '--power': shown, '--last': ui.lastPower } as CSSProperties;
  return (
    <div className={`gunnery ${charging ? 'charging' : ''}`} style={style}>
      <dl>
        <div>
          <dt>Bearing</dt>
          <dd>{ui.bearing.toFixed(1)}°</dd>
        </div>
        <div>
          <dt>Elevation</dt>
          <dd>{ui.elevation.toFixed(1)}°</dd>
        </div>
        <div>
          <dt>{charging ? 'Power' : 'Last power'}</dt>
          <dd>{Math.round(shown * 100)}%</dd>
        </div>
      </dl>
      <div
        className="power"
        role="meter"
        aria-label="Power"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ui.power * 100)}
      >
        <i className="fill" />
        <i className="mark" />
      </div>
    </div>
  );
}

export function Hud({ game, ui }: { game: Game; ui: UiState }) {
  const { title, detail } = turnText(ui);
  const demo = ui.mode === 'demo';
  const intro = ui.phase === 'flyover';
  const finished = ui.phase === 'destroy' || ui.phase === 'over';
  const guns = !intro && !finished && ui.phase !== 'flight' && ui.phase !== 'resolve';
  return (
    <div className="hud">
      <header>
        <Health ui={ui} side={0} />
        <div className="centre">
          {demo && ui.phase !== 'over' && <span className="demo-tag">Demo: computer vs computer</span>}
          {title && (
            <div className={`turn ${ui.turn === 0 ? 'blue' : 'red'}`} role="status">
              <strong>{title}</strong>
              <span>{detail}</span>
            </div>
          )}
        </div>
        <Health ui={ui} side={1} />
      </header>

      {intro && (
        <div className="intro">
          <h2>{ui.preset === 'earth' ? 'Earth-like world' : 'Mars-like world'}</h2>
          <p>
            Radius {ui.radius} m, gravity {ui.gravity}
          </p>
          <p className="skip">Space to skip</p>
        </div>
      )}

      {ui.readout && !intro && (
        <div key={ui.readout.id + ui.readout.text} className={`readout ${ui.readout.tone}`} role="status">
          {ui.readout.text}
        </div>
      )}

      <footer>
        {!intro && !finished ? <Wind ui={ui} /> : <span />}
        {guns ? <Gunnery ui={ui} /> : <span />}
        <div className="tools">
          {!finished && <p>Drag to orbit, right-drag to pan, scroll to zoom</p>}
          <div>
            <button
              type="button"
              aria-pressed={ui.muted}
              onClick={(e) => {
                e.currentTarget.blur();
                game.setMuted(!ui.muted);
              }}
            >
              {ui.muted ? 'Sound off' : 'Sound on'}
            </button>
            {ui.phase !== 'over' && (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  game.toggleMenu(true);
                }}
              >
                Pause <kbd>Esc</kbd>
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
