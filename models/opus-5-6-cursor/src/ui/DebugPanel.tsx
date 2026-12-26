import { useEffect, useReducer, useState } from 'react';
import type { Game, UiState } from '../game/game';
import { TUNING_DEFS } from '../sim/tuning';

const SECTIONS = [...new Set(TUNING_DEFS.map((d) => d.section))];

/** Development-only tuning overlay, toggled with the backtick key. */
export default function DebugPanel({ game, ui }: { game: Game; ui: UiState }) {
  const [open, setOpen] = useState(false);
  const [seed, setSeed] = useState('');
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.code === 'Backquote' || e.key === '`') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(refresh, 250);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open) return null;
  const { metrics, tuning } = game;
  const rows: [string, string][] = [
    ['FPS', metrics.fps.toFixed(0)],
    ['Frame', `${metrics.frameMs.toFixed(1)} ms`],
    ['Generation', `${metrics.generationMs.toFixed(0)} ms`],
    ['AI solve', `${metrics.aiMs.toFixed(1)} ms`],
    ['Crater update', `${metrics.craterMs.toFixed(1)} ms`],
  ];
  return (
    <aside className="debug" aria-label="Debug panel">
      <details open>
        <summary>Performance</summary>
        {rows.map(([k, v]) => (
          <div key={k} className="row">
            <span>{k}</span>
            <output>{v}</output>
          </div>
        ))}
      </details>
      <details open>
        <summary>Planet seed</summary>
        <div className="row">
          <span>Current</span>
          <output>{ui.seed}</output>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            game.newMatch({ seed: seed || ui.seed });
          }}
        >
          <input
            value={seed}
            placeholder={ui.seed}
            aria-label="Seed"
            onChange={(e) => setSeed(e.target.value)}
          />
          <button type="submit">Regenerate</button>
        </form>
      </details>
      {SECTIONS.map((section) => (
        <details key={section}>
          <summary>{section}</summary>
          {TUNING_DEFS.filter((d) => d.section === section).map((d) => (
            <label key={d.key} className="row">
              <span>
                {d.label} <small className={d.applies}>{d.applies}</small>
              </span>
              <input
                type="number"
                min={d.min}
                max={d.max}
                step={d.step}
                defaultValue={tuning.values[d.key]}
                onChange={(e) => {
                  if (e.target.value !== '') tuning.set(d.key, Number(e.target.value));
                }}
              />
            </label>
          ))}
        </details>
      ))}
    </aside>
  );
}
