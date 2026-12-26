import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { RunStats } from '@/components/run-stats'

const telemetry = {
  inputTokens: 4_056_539,
  cachedInputTokens: 3_632_617,
  outputTokens: 141_680,
  costUsd: 6.09,
  durationSeconds: 2230,
}

const shown = () =>
  screen
    .getAllByRole('term')
    .map((term, index) => [term.textContent, screen.getAllByRole('definition')[index]?.textContent])

describe('RunStats', () => {
  it('shows tokens, cost and time for a measured run', () => {
    render(<RunStats telemetry={telemetry} />)

    expect(shown()).toEqual([
      ['Input tokens', '4.1M (90% cached)'],
      ['Output tokens', '141.7K'],
      ['Approx. cost', '~$6.09'],
      ['Worked for', '37 min'],
    ])
  })

  it('handles runs over an hour and runs with no caching', () => {
    render(<RunStats telemetry={{ ...telemetry, cachedInputTokens: 0, durationSeconds: 3900 }} />)

    expect(shown()).toEqual(
      expect.arrayContaining([
        ['Input tokens', '4.1M'],
        ['Worked for', '1 h 5 min'],
      ]),
    )
  })

  // Many tools only let a model time itself, so tokens and cost can be missing.
  it('marks each missing figure rather than showing zero', () => {
    const unknown = { inputTokens: null, cachedInputTokens: null, outputTokens: null }
    render(<RunStats telemetry={{ ...unknown, costUsd: null, durationSeconds: 2230 }} />)

    expect(shown()).toEqual([
      ['Input tokens', 'Not recorded'],
      ['Output tokens', 'Not recorded'],
      ['Approx. cost', 'Not recorded'],
      ['Worked for', '37 min'],
    ])
  })

  // Most early runs were never measured, and must not look like zeroes.
  it('says so when the run was not measured', () => {
    render(<RunStats telemetry={undefined} />)

    expect(screen.getByText('Run stats not recorded')).toBeVisible()
    expect(screen.queryByRole('term')).not.toBeInTheDocument()
  })
})
