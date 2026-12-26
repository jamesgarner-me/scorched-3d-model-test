import { useEffect, useRef, type ReactNode } from 'react';
import { sideNames, type Game, type UiState } from '../game/game';
import { NewMatchOptions } from './NewMatchOptions';

/** Focus moves in on open and Tab cycles inside, so the game underneath cannot be reached by keyboard. */
function Dialog({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.contains(document.activeElement)) el.querySelector<HTMLElement>('button')?.focus();
    const trap = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>('button, input:checked')];
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', trap);
    return () => el.removeEventListener('keydown', trap);
  }, []);
  return (
    <div className={`veil ${className}`}>
      <div ref={ref} className="panel" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

export function Menu({ game, ui }: { game: Game; ui: UiState }) {
  return (
    <Dialog label="Paused" className="menu">
      <h2>Paused</h2>
      <div className="menu-actions">
        <button type="button" className="primary" autoFocus onClick={() => game.toggleMenu(false)}>
          Resume <kbd>Esc</kbd>
        </button>
        <button type="button" aria-pressed={ui.muted} onClick={() => game.setMuted(!ui.muted)}>
          {ui.muted ? 'Sound off' : 'Sound on'}
        </button>
      </div>
      <NewMatchOptions game={game} ui={ui} />
    </Dialog>
  );
}

export function Winner({ game, ui }: { game: Game; ui: UiState }) {
  const demo = ui.mode === 'demo';
  const side = ui.winner ?? 0;
  const title = demo ? `${sideNames('demo')[side]} wins` : side === 0 ? 'You win' : 'The AI wins';
  const rest = `${ui.health[side]} of ${ui.maxHealth} health left`;
  return (
    <Dialog label="Match over" className={`winner ${side === 0 ? 'blue' : 'red'}`}>
      {demo && <span className="demo-tag">Demo: computer vs computer</span>}
      <h2>{title}</h2>
      <p className="tally">{rest}</p>
      <NewMatchOptions game={game} ui={ui} quick />
    </Dialog>
  );
}

export function Loading({ ui }: { ui: UiState }) {
  const percent = Math.round(ui.progress * 100);
  return (
    <div className={`loading ${ui.preset} ${ui.loading ? '' : 'done'}`} aria-hidden={!ui.loading}>
      <div className="loading-body">
        <h1>Planetary Artillery</h1>
        <div className="globe" style={{ '--done': ui.progress } as React.CSSProperties}>
          <i />
        </div>
        <div
          className="progress"
          role="progressbar"
          aria-label="Generating planet"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ transform: `scaleX(${ui.progress})` }} />
        </div>
        <p>
          <span>{ui.stage}</span>
          <span>{percent}%</span>
        </p>
      </div>
    </div>
  );
}
