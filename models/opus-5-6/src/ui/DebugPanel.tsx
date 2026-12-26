import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/Game';
import type { TuningKey } from '../sim/tuning';
import { useTick } from './useTick';

/** Development-only tuning panel. Toggle with the backquote key. */
export default function DebugPanel({ game }: { game: Game }) {
  const [open, setOpen] = useState(false);
  const [, redraw] = useState(0);
  const [seed, setSeed] = useState('');
  const perf = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Backquote') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useTick(() => {
    const m = game.metrics;
    if (perf.current) {
      perf.current.textContent =
        `FPS         ${m.fps.toFixed(0)}\nFrame       ${m.frameMs.toFixed(1)} ms\nGeneration  ${m.generationMs.toFixed(0)} ms\nAI solve    ${m.aiSolveMs.toFixed(1)} ms\nCrater      ${m.craterMs.toFixed(1)} ms`;
    }
  });
  if (!open) return <button className="debug-toggle" onClick={(e) => { e.currentTarget.blur(); setOpen(true); }}>Debug `</button>;

  const t = game.tuning;
  const sections = new Map<string, TuningKey[]>();
  for (const k of t.keys()) sections.set(t.def(k).section, [...(sections.get(t.def(k).section) ?? []), k]);
  const parsed = /^\d+$/.test(seed.trim()) ? Number(seed.trim()) >>> 0 : undefined;
  return (
    <aside className="debug">
      <header><b>Debug</b><button onClick={() => setOpen(false)}>Close</button></header>
      <details open><summary>Performance</summary><pre ref={perf} /></details>
      <details open>
        <summary>Planet</summary>
        <p>Seed <code data-testid="seed">{game.seed}</code></p>
        <input aria-label="Seed" placeholder="Enter a seed" value={seed} onChange={(e) => setSeed(e.target.value)} />
        <button disabled={parsed === undefined} onClick={() => void game.newMatch({ seed: parsed, preset: game.settings.preset })}>Load seed</button>
        <button onClick={() => void game.newMatch({ seed: game.seed, preset: game.settings.preset })}>Regenerate</button>
        <button onClick={() => void game.newMatch()}>New match</button>
      </details>
      {[...sections].map(([name, keys]) => (
        <details key={name}>
          <summary>{name}</summary>
          {keys.map((k) => {
            const d = t.def(k);
            return (
              <label key={k}>
                <span>{d.label} <em className={d.cls}>{d.cls}</em></span>
                <input type="number" min={d.min} max={d.max} step={d.step} defaultValue={t.get(k)}
                  onChange={(e) => { if (e.target.value !== '') t.set(k, e.target.valueAsNumber); }}
                  onBlur={(e) => { e.target.value = String(t.get(k)); redraw((n) => n + 1); }} />
              </label>
            );
          })}
        </details>
      ))}
    </aside>
  );
}
