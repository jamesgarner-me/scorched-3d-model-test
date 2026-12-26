import { useStore } from '../state/store'

export function LoadingScreen() {
  const loading = useStore((s) => s.loading)
  const pct = Math.round(loading.progress * 100)
  return (
    <div className="loading-screen">
      <div className="loading-planet" />
      <h1 className="loading-title">PLANETARY ARTILLERY</h1>
      <p className="loading-sub">A turn-based duel on a small world</p>
      <div className="loading-bar">
        <div className="loading-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="loading-row">
        <span className="loading-label">{loading.label}</span>
        <span className="loading-pct">{pct}%</span>
      </div>
    </div>
  )
}
