import type { Harness, Telemetry } from '@/lib/models'

const tokenCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat('en', { style: 'percent' })
const dollars = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })

function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

type Stat = { label: string; value: string | null; note?: string | undefined }

function telemetryStats(telemetry: Telemetry): Stat[] {
  const { inputTokens, cachedInputTokens, outputTokens, costUsd, durationSeconds } = telemetry

  return [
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
}

/**
 * How the one-shot was run and what it took. Anything unmeasured says so,
 * because a blank would read as an oversight and an estimate would sit beside
 * real figures unmarked. A run with no figures at all says it once.
 */
export function RunStats({
  harness,
  telemetry,
}: {
  harness: Harness | null
  telemetry: Telemetry | undefined
}) {
  const measured = telemetry && Object.values(telemetry).some((value) => value !== null)
  const stats: Stat[] = [
    { label: 'Harness', value: harness },
    ...(measured ? telemetryStats(telemetry) : [{ label: 'Run stats', value: null }]),
  ]

  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 py-1 sm:grid-cols-[1fr_1.35fr_1fr_1fr_0.8fr]">
      {stats.map(({ label, value, note }) => (
        // Full width on a phone, so the four figures below it stay in pairs.
        <div key={label} className={measured ? 'max-sm:first:col-span-2' : undefined}>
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
