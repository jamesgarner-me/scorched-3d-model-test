#!/usr/bin/env node
//
// run-telemetry.mjs
//
// Prints the `telemetry` block for landing/src/data/models.json from the log of
// a headless Claude Code run (`--output-format json` or `stream-json`).
//
// Usage:
//   node scripts/run-telemetry.mjs <log-file>

import { readFileSync } from 'node:fs'

function fail(message) {
  console.error(message)
  process.exit(1)
}

const file = process.argv[2]
if (!file) fail('Usage: node scripts/run-telemetry.mjs <log-file>')

const parse = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const text = readFileSync(file, 'utf8')
const whole = parse(text)
const events = whole === undefined ? text.split('\n').map(parse) : [whole].flat()
const results = events.filter((event) => event?.type === 'result')

if (results.length !== 1) fail(`Expected one result in ${file}, found ${results.length}.`)
const [result] = results
if (result.is_error) fail('The run ended in an error, so its numbers do not describe a full build.')

// `modelUsage` and not `usage`: only the former includes helper calls such as
// the advisor, which `total_cost_usd` charges for.
const usage = Object.values(result.modelUsage ?? {})
if (usage.length === 0) fail('The result has no modelUsage.')
const sum = (key) => usage.reduce((total, model) => total + (model[key] ?? 0), 0)

const cachedInputTokens = sum('cacheReadInputTokens')
const telemetry = {
  inputTokens: sum('inputTokens') + sum('cacheCreationInputTokens') + cachedInputTokens,
  cachedInputTokens,
  outputTokens: sum('outputTokens'),
  costUsd: Math.round(result.total_cost_usd * 100) / 100,
  durationSeconds: Math.round(result.duration_ms / 1000),
}

console.log(`"telemetry": ${JSON.stringify(telemetry, null, 2)}`)
