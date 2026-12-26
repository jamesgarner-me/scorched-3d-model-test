import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/Game';
import type { ImpactReport, Match } from '../sim/match';
import { useTick } from './useTick';

function readout(game: Game, r: ImpactReport): { title: string; detail: string } {
  const lines = r.damage.map((d, i) => (d > 0 ? `${game.tankName(i)} −${d}` : '')).filter(Boolean).join('   ');
  if (r.hit.kind === 'lost') return { title: 'Lost to space', detail: 'The shell never came down' };
  if (r.hit.kind === 'tank') return { title: r.hit.tank === r.shooter ? 'Own goal' : 'Direct hit', detail: lines };
  if (r.hit.kind === 'water') return { title: 'Splash', detail: lines || 'No damage' };
  return lines ? { title: 'Blast damage', detail: lines } : { title: 'Miss', detail: 'No damage' };
}

export function Hud({ game, match }: { game: Game; match: Match }) {
  const wind = useRef<HTMLDivElement>(null);
  const windText = useRef<HTMLElement>(null);
  const power = useRef<HTMLDivElement>(null);
  const powerText = useRef<HTMLElement>(null);
  const last = useRef<HTMLDivElement>(null);
  const bearing = useRef<HTMLElement>(null);
  const elevation = useRef<HTMLElement>(null);
  const [report, setReport] = useState<ImpactReport | null>(null);

  useEffect(() => game.onEvent((e) => {
    if (e.type === 'impact') setReport(e.report);
    if (e.type === 'turn') setReport(null);
  }), [game]);

  useTick(() => {
    const t = match.tanks[match.active];
    const charging = match.phase === 'charging' || match.phase === 'thinking';
    const p = charging ? match.charge : match.phase === 'flight' ? t.lastPower : 0;
    wind.current!.style.transform = `rotate(${game.view.windAngle}rad)`;
    windText.current!.textContent = (game.view.windSpeed * 20).toFixed(0);
    power.current!.style.transform = `scaleX(${p})`;
    power.current!.dataset.hot = String(p > 0.85);
    powerText.current!.textContent = `${Math.round((p || t.lastPower) * 100)}%`;
    last.current!.style.left = `${t.lastPower * 100}%`;
    bearing.current!.textContent = `${t.bearing.toFixed(1).padStart(5, '0')}°`;
    elevation.current!.textContent = `${t.elevation.toFixed(1)}°`;
  });

  const { phase, active } = match;
  const mine = match.tanks[active].controller === 'human';
  const name = game.tankName(active);
  const status =
    phase === 'intro' ? 'Surveying the planet'
    : phase === 'aiming' ? 'Your turn'
    : phase === 'charging' ? 'Charging'
    : phase === 'thinking' ? `${name} is aiming`
    : phase === 'flight' ? (mine ? 'Your shot' : `${name} fires`)
    : phase === 'resolving' ? 'Impact'
    : `${game.tankName(1 - match.winner!)}${!game.demo && match.winner === 1 ? ' are' : ' is'} destroyed`;
  const out = report && readout(game, report);
  const showAim = phase !== 'intro' && phase !== 'over' && phase !== 'destruction';

  return (
    <div className="hud" data-phase={phase} data-active={active}>
      {match.tanks.map((t) => (
        <div key={t.id} className={`health side${t.id} ${phase !== 'intro' && active === t.id ? 'active' : ''}`} data-testid={`health-${t.id}`}>
          <div className="who"><b>{game.tankName(t.id)}</b><span>{Math.max(0, t.health)}</span></div>
          <div className="bar"><div style={{ transform: `scaleX(${t.health / match.maxHealth})` }} /></div>
        </div>
      ))}
      <div className="top">
        {game.demo && <div className="demo-tag" data-testid="demo-tag">Demo: computer vs computer</div>}
        <div className={`status side${active}`} data-testid="status" aria-live="polite">{status}</div>
      </div>
      <div className="buttons" hidden={phase === 'over'}>
        <button onClick={(e) => { e.currentTarget.blur(); game.setPaused(true); }}>Pause</button>
        <button onClick={(e) => { e.currentTarget.blur(); game.toggleMute(); }} aria-pressed={game.sfx.muted}>{game.sfx.muted ? 'Unmute' : 'Mute'}</button>
      </div>
      {out && phase !== 'over' && (
        <div className="readout" data-testid="readout"><b>{out.title}</b><span>{out.detail}</span></div>
      )}
      <div className="wind" title="Direction the wind blows, seen from the camera">
        <div className="dial"><div ref={wind} className="needle"><svg viewBox="0 0 24 24"><path d="M12 2l6 9h-4v11h-4V11H6z" /></svg></div></div>
        <p><span>Wind</span><b ref={windText} data-testid="wind" /></p>
      </div>
      <div className={`gun ${showAim ? '' : 'hidden'}`}>
        <p><span>Bearing</span><b ref={bearing} data-testid="bearing" /></p>
        <div className="meter">
          <div className="scale"><div ref={power} className="fill" /><div ref={last} className="last" title="Last shot" /></div>
          <p><span>Power</span><b ref={powerText} data-testid="power" /></p>
        </div>
        <p><span>Elevation</span><b ref={elevation} data-testid="elevation" /></p>
      </div>
      {phase === 'aiming' && match.turnCount <= 3 && (
        <p className="hint">Scroll out to find the red tank, then turn with the arrow keys until the dotted line points at it. Hold <kbd>Space</kbd> to charge, release to fire.</p>
      )}
      {(phase === 'thinking' || (game.demo && phase === 'flight')) && match.turnCount <= 3 && <p className="hint">Drag to look around.</p>}
    </div>
  );
}
