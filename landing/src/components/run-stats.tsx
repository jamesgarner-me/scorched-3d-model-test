import type { Telemetry } from '@/lib/models'

const tokenCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat('en', { style: 'percent' })
const dollars = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })

function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/**
 * What the one-shot run took. Anything unmeasured says so, because a blank would
 * read as an oversight and an estimate would sit beside real figures unmarked.
 */
export function RunStats({ telemetry }: { telemetry: Telemetry | undefined }) {
  if (!telemetry || Object.values(telemetry).every((value) => value === null))
    return <p className="text-xs text-foam/65">Run stats not recorded</p>

  const { inputTokens, cachedInputTokens, outputTokens, costUsd, durationSeconds } = telemetry
  const stats = [
    {
      label: 'Input tokens',
      value: inputTokens === null ? null : tokenCount.format(inputTokens),
      // Cached input is far cheaper, so without this the cost looks wrong.
      note:
        inputTokens && cachedInputTokens
          ? `${percent.format(cachedInputTokens / inputTokens)} cached`
          : undefined,
    },
    {
      label: 'Output tokens',
      value: outputTokens === null ? null : tokenCount.format(outputTokens),
    },
    { label: 'Approx. cost', value: costUsd === null ? null : `~${dollars.format(costUsd)}` },
    { label: 'Worked for', value: durationSeconds === null ? null : duration(durationSeconds) },
  ]

  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 py-1 sm:grid-cols-4">
      {stats.map(({ label, value, note }) => (
        <div key={label}>
          <dt className="text-xs text-foam/65">{label}</dt>
          <dd className="text-sm text-foam">
            {value ?? <span className="text-xs text-foam/65">Not recorded</span>}
            {note && <span className="text-xs text-foam/65"> ({note})</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
