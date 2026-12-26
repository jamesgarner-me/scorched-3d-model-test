import { useState } from 'react'
import { useStore } from '../state/store'
import { tuning, TUNING_SECTIONS, EffectKind } from '../game/tuning'
import { initMatch, newMatch } from '../game/controller'
import { runtime } from '../state/runtime'

const EFFECT_BADGE: Record<EffectKind, { label: string; cls: string; hint: string }> = {
  live: { label: 'live', cls: 'live', hint: 'applies immediately' },
  nextShot: { label: 'next shot', cls: 'next', hint: 'applies from the next shot' },
  regenerate: { label: 'regenerate', cls: 'regen', hint: 'needs a planet regeneration' },
  newMatch: { label: 'new match', cls: 'new', hint: 'applies to the next match' },
}

function TuningRow({ section }: { section: string }) {
  const [, force] = useState(0)
  const metas = tuning.list(section)
  return (
    <div className="tuning-section">
      {metas.map((m) => (
        <label key={m.key} className="tuning-row" title={`${m.label} — ${EFFECT_BADGE[m.effect].hint}`}>
          <span className="tuning-name">{m.label}</span>
          <input
            type="number"
            value={tuning.get(m.key)}
            min={m.min}
            max={m.max}
            step={m.step}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (!Number.isNaN(v)) {
                tuning.set(m.key, v)
                force((n) => n + 1)
              }
            }}
          />
          <span className={`effect-badge ${EFFECT_BADGE[m.effect].cls}`}>{EFFECT_BADGE[m.effect].label}</span>
        </label>
      ))}
    </div>
  )
}

export function DebugPanel() {
  const open = useStore((s) => s.debugOpen)
  const setOpen = useStore((s) => s.setDebugOpen)
  const metrics = useStore((s) => s.metrics)
  const seed = useStore((s) => s.seed)
  const [seedInput, setSeedInput] = useState('')
  const [, force] = useState(0)

  if (!open) return null
  return (
    <div className="debug-panel">
      <div className="debug-head">
        <span>DEBUG</span>
        <button className="link" onClick={() => setOpen(false)}>
          close
        </button>
      </div>
      <details open>
        <summary>Performance</summary>
        <div className="debug-grid">
          <span>FPS</span><b>{metrics.fps.toFixed(0)}</b>
          <span>frame</span><b>{metrics.frameMs.toFixed(2)} ms</b>
          <span>generation</span><b>{metrics.genMs.toFixed(0)} ms</b>
          <span>AI solve</span><b>{metrics.aiMs.toFixed(1)} ms</b>
          <span>crater update</span><b>{metrics.craterMs.toFixed(1)} ms</b>
          <span>verts</span><b>{runtime.planet ? runtime.planet.vertexCount.toLocaleString() : '–'}</b>
        </div>
      </details>
      <details>
        <summary>Seed</summary>
        <div className="debug-seed">
          <span>current</span>
          <b>{seed}</b>
          <input
            type="text"
            placeholder="seed…"
            value={seedInput}
            onChange={(e) => setSeedInput(e.target.value.replace(/[^0-9]/g, ''))}
          />
          <button
            className="btn small"
            onClick={() => {
              const parsed = parseInt(seedInput, 10)
              if (!Number.isNaN(parsed)) {
                void initMatch({ seed: parsed >>> 0 })
              }
            }}
            title="Regenerate the planet from this seed (restarts the match)"
          >
            Regenerate
          </button>
        </div>
      </details>
      {TUNING_SECTIONS.map((section) => (
        <details key={section}>
          <summary>{section}</summary>
          <TuningRow section={section} />
        </details>
      ))}
      {tuning.regenDirty ? (
        <div className="regen-note">
          A regenerate-classified value changed.
          <button
            className="btn small"
            onClick={() => {
              tuning.regenDirty = false
              force((n) => n + 1)
              newMatch()
            }}
          >
            Regenerate planet
          </button>
        </div>
      ) : null}
    </div>
  )
}
