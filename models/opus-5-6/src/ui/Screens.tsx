import { useRef, useState } from 'react';
import type { Game } from '../game/Game';
import type { Difficulty } from '../sim/ai';
import type { Match } from '../sim/match';
import type { Preset } from '../sim/planet';
import { useTick } from './useTick';

const PLANETS: { id: Preset; name: string; note: string }[] = [
  { id: 'earth', name: 'Earth-like', note: 'Strong gravity, light wind. Lakes swallow shells.' },
  { id: 'mars', name: 'Mars-like', note: 'Weak gravity, hard wind. Long, drifting shots.' },
];
const LEVELS: { id: Difficulty; name: string; note: string }[] = [
  { id: 'easy', name: 'Easy', note: 'Misses widely and overcorrects.' },
  { id: 'medium', name: 'Medium', note: 'Walks its shots toward you.' },
  { id: 'hard', name: 'Hard', note: 'Reads the wind and learns fast.' },
];

function Options<T extends string>({ label, value, set, items }: { label: string; value: T; set: (v: T) => void; items: { id: T; name: string; note: string }[] }) {
  return (
    <fieldset className="options">
      <legend>{label}</legend>
      <div className="row">
        {items.map((o) => (
          <label key={o.id} className={`option ${o.id} ${value === o.id ? 'on' : ''}`}>
            <input type="radio" name={label} checked={value === o.id} onChange={() => set(o.id)} />
            {o.name}
          </label>
        ))}
      </div>
      <p className="note">{items.find((o) => o.id === value)!.note}</p>
    </fieldset>
  );
}

function Setup({ game, action }: { game: Game; action: string }) {
  const [preset, setPreset] = useState(game.settings.preset);
  const [difficulty, setDifficulty] = useState(game.settings.difficulty);
  if (game.demo) return <button className="primary" onClick={() => void game.newMatch()}>{action}</button>;
  return (
    <>
      <Options label="Planet" value={preset} set={(p) => { setPreset(p); game.settings.preset = p; game.notify(); }} items={PLANETS} />
      <Options label="Opponent" value={difficulty} set={setDifficulty} items={LEVELS} />
      <button className="primary" onClick={() => void game.newMatch({ preset, difficulty })}>{action}</button>
    </>
  );
}

function Controls() {
  return (
    <dl className="controls">
      <div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>Turn the turret</dd></div>
      <div><dt><kbd>↑</kbd><kbd>↓</kbd></dt><dd>Raise or lower the gun</dd></div>
      <div><dt><kbd className="wide">Space</kbd></dt><dd>Hold to charge, release to fire</dd></div>
      <div><dt>Drag</dt><dd>Orbit. Right-drag pans, wheel zooms</dd></div>
      <div><dt><kbd>F</kbd></dt><dd>Return the camera to the tank</dd></div>
      <div><dt><kbd>Esc</kbd><kbd>M</kbd></dt><dd>Pause, mute</dd></div>
    </dl>
  );
}

export function Menu({ game }: { game: Game }) {
  return (
    <main className="screen menu">
      <div className={`orb ${game.settings.preset}`} aria-hidden />
      <section className="panel">
        <h1>Planetary Artillery</h1>
        <p className="lede">Two tanks on a very small world. Fire over the horizon, allow for the wind, and hit the other one first.</p>
        <Setup game={game} action="Start match" />
        <Controls />
      </section>
    </main>
  );
}

export function Loading({ game }: { game: Game }) {
  const bar = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLParagraphElement>(null);
  const shown = useRef(0);
  useTick(() => {
    shown.current += (game.progress - shown.current) * 0.2;
    bar.current!.style.transform = `scaleX(${shown.current})`;
    const p = game.progress;
    label.current!.textContent = p < 0.6 ? 'Raising terrain' : p < 0.7 ? 'Placing tanks' : p < 0.9 ? 'Shaping slopes' : 'Lighting the sky';
  });
  return (
    <main className="screen loading" role="status" aria-label="Generating planet">
      <div className={`globe ${game.settings.preset}`} aria-hidden />
      <h2>Generating {game.settings.preset === 'earth' ? 'an Earth-like' : 'a Mars-like'} planet</h2>
      <div className="track"><div ref={bar} /></div>
      <p ref={label} />
    </main>
  );
}

export function Paused({ game }: { game: Game }) {
  return (
    <div className="screen veil">
      <section className="panel" role="dialog" aria-label="Paused">
        <h2>Paused</h2>
        <button className="primary" onClick={() => game.setPaused(false)}>Resume</button>
        <button onClick={() => game.toggleMute()}>Sound: {game.sfx.muted ? 'off' : 'on'}</button>
        <Controls />
        <details>
          <summary>Start over</summary>
          <Setup game={game} action="New match" />
        </details>
      </section>
    </div>
  );
}

export function Over({ game, match }: { game: Game; match: Match }) {
  const w = match.winner!;
  const title = game.demo ? `${game.tankName(w)} wins` : w === 0 ? 'You win' : 'AI wins';
  const shots = Math.ceil((match.turnCount + (w === 0 ? 1 : 0)) / 2);
  return (
    <div className="screen over">
      <section className={`panel side${w}`} role="dialog" aria-label="Match over">
        {game.demo && <p className="demo-tag">Demo: computer vs computer</p>}
        <h2>{title}</h2>
        <p className="lede">
          {w === 1 && !game.demo ? 'Your' : `The ${game.tankName(1 - w)}`} tank was destroyed in {shots} {shots === 1 ? 'shot' : 'shots'}. {w === 0 && !game.demo ? 'You' : `The ${game.tankName(w)} tank`} finished with {match.tanks[w].health} of {match.maxHealth} health.
        </p>
        <Setup game={game} action="New Match" />
      </section>
    </div>
  );
}
