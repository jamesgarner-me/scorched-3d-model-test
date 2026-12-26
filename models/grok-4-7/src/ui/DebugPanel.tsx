import { useState } from 'react'
import { session } from '../game/session'
import { useSession } from '../hooks/useSession'
import { tuning } from '../sim/tuning'

export function DebugPanel() {
  const snap = useSession()
  const [open, setOpen] = useState(false)
  const [seedText, setSeedText] = useState(String(snap.seed))
  const items = tuning.list()
  const sections = [...new Set(items.map((item) => item.section))]

  return (
    <div className="debug">
      <button type="button" onClick={() => setOpen((v) => !v)}>
        Debug
      </button>
      {open && (
        <div className="debug-body">
          <p>
            FPS {snap.perf.fps.toFixed(0)} · frame {snap.perf.frameMs.toFixed(1)} ms ·
            gen {snap.perf.generationMs.toFixed(0)} ms · AI{' '}
            {snap.perf.aiSolveMs.toFixed(0)} ms · crater{' '}
            {snap.perf.craterUpdateMs.toFixed(1)} ms
          </p>
          <label>
            Seed
            <input value={seedText} onChange={(e) => setSeedText(e.target.value)} />
          </label>
          <button
            type="button"
            onClick={() => {
              const seed = Number(seedText) >>> 0
              session.startMatch(snap.mode, snap.preset, snap.difficulty, seed)
            }}
          >
            Regenerate seed
          </button>
          {sections.map((section) => (
            <details key={section} open>
              <summary>{section}</summary>
              {items
                .filter((item) => item.section === section)
                .map((item) => (
                  <label key={item.key} className="tune">
                    <span>
                      {item.label} <em>{item.when}</em>
                    </span>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      step={item.step}
                      value={item.value}
                      onChange={(e) => {
                        tuning.set(item.key, Number(e.target.value))
                        session.snapshot()
                        if (item.when === 'regenerate' || item.when === 'new-match') {
                          session.startMatch(
                            snap.mode,
                            snap.preset,
                            snap.difficulty,
                            snap.seed,
                          )
                        }
                      }}
                    />
                    <strong>{item.value}</strong>
                  </label>
                ))}
            </details>
          ))}
        </div>
      )}
    </div>
  )
}
