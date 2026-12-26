import { useState } from 'react';
import type { Game, UiState } from '../game/game';
import { syncUrl, type Mode } from '../game/mode';
import { AI_PROFILES, type Difficulty } from '../sim/ai';
import { PRESETS, type PresetId } from '../sim/planet';

const MODES: { id: Mode; title: string; detail: string }[] = [
  { id: 'play', title: 'You vs computer', detail: 'You aim and fire the blue tank.' },
  { id: 'demo', title: 'Computer vs computer', detail: 'Sit back and watch both tanks.' },
];

function Choice<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { id: T; label: string; blurb: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{legend}</legend>
      <div className="choice-row">
        {options.map((o) => (
          <label key={o.id} className={o.id === value ? 'on' : ''}>
            <input type="radio" name={legend} checked={o.id === value} onChange={() => onChange(o.id)} />
            {o.label}
          </label>
        ))}
      </div>
      <p>{options.find((o) => o.id === value)?.blurb}</p>
    </fieldset>
  );
}

const presets = Object.values(PRESETS).map(({ id, label, blurb }) => ({ id, label, blurb }));
const levels = (Object.keys(AI_PROFILES) as Difficulty[]).map((id) => ({
  id,
  label: AI_PROFILES[id].label,
  blurb: AI_PROFILES[id].blurb,
}));

/** Shared by the Escape menu and the winner overlay, so both offer exactly the same choices. */
export function NewMatchOptions({ game, ui, quick }: { game: Game; ui: UiState; quick?: boolean }) {
  const [preset, setPreset] = useState<PresetId>(ui.preset);
  const [difficulty, setDifficulty] = useState<Difficulty>(ui.difficulty);

  const begin = (mode: Mode): void => {
    syncUrl(mode);
    game.newMatch({ mode, preset, difficulty });
  };

  return (
    <div className="new-match">
      {quick && (
        <button type="button" className="primary" autoFocus onClick={() => begin(ui.mode)}>
          New Match
        </button>
      )}
      <Choice legend="Planet" options={presets} value={preset} onChange={setPreset} />
      <Choice legend="Computer skill" options={levels} value={difficulty} onChange={setDifficulty} />
      <div className="modes" role="group" aria-label="Start a new match as">
        <h3>Start a new match as</h3>
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`mode ${m.id === ui.mode ? 'current' : ''}`}
            aria-current={m.id === ui.mode}
            onClick={() => begin(m.id)}
          >
            <strong>{m.title}</strong>
            {m.id === ui.mode && <em>Current</em>}
            <span>{m.detail}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
