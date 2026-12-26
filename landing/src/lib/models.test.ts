import { describe, expect, it } from 'vitest'

import { demoUrl, groupByLab, labs, modelSites, modelSitesSchema } from '@/lib/models'

const identity = {
  folder: 'opus-5',
  name: 'Opus 5',
  lab: 'Anthropic' as const,
  harness: 'Claude Code' as const,
}

const live = { ...identity, status: 'live', url: 'https://scorched-3d-opus-5.vercel.app' }

const pending = {
  folder: 'sonnet-5',
  name: 'Sonnet 5',
  lab: 'Anthropic',
  harness: 'Claude Code',
  status: 'pending',
}

const unattributed = {
  folder: live.folder,
  name: live.name,
  harness: live.harness,
  status: live.status,
  url: live.url,
}

const telemetry = {
  inputTokens: 1000,
  cachedInputTokens: 900,
  outputTokens: 50,
  costUsd: 0.12,
  durationSeconds: 600,
}

const invalidCases: [description: string, data: unknown][] = [
  ['a duplicated folder', [live, { ...live, url: 'https://elsewhere.example' }]],
  ['a duplicated deployment', [live, { ...live, folder: 'opus-5-rerun' }]],
  ['a live build with no URL', [{ ...identity, status: 'live' }]],
  ['a pending build with a URL', [{ ...pending, url: 'https://scorched-3d-sonnet-5.vercel.app' }]],
  ['an insecure URL', [{ ...live, url: 'http://scorched-3d-opus-5.vercel.app' }]],
  ['an unrecognised field', [{ ...live, rank: 1 }]],
  ['a leftover blurb', [{ ...live, blurb: 'one line on what this build does' }]],
  ['an empty directory', []],
  [
    'telemetry with a field left out',
    [{ ...live, telemetry: { ...telemetry, costUsd: undefined } }],
  ],
  ['negative telemetry', [{ ...live, telemetry: { ...telemetry, outputTokens: -1 } }]],
  [
    'more cached input than input',
    [{ ...live, telemetry: { ...telemetry, cachedInputTokens: 1001 } }],
  ],
  ['a build with no harness', [{ ...live, harness: undefined }]],
  ['an unknown harness', [{ ...live, harness: 'cursor' }]],
  ['a build with no lab', [unattributed]],
  ['an unknown lab', [{ ...live, lab: 'Acme' }]],
  ['a lab spelt in the wrong case', [{ ...live, lab: 'XAI' }]],
]

describe('modelSitesSchema', () => {
  // This schema is the only thing standing between a hand-edited JSON file and
  // a directory page full of dead or duplicated links, so its guarantees are
  // worth pinning down individually.
  it('accepts valid entries and orders them by lab, then as listed', () => {
    const grok = {
      folder: 'grok-4.6',
      name: 'Grok 4.6',
      lab: 'xAI',
      harness: null,
      status: 'pending',
    }
    const result = modelSitesSchema.safeParse([grok, pending, live])

    expect(result.success).toBe(true)
    // Sonnet before Opus is not alphabetical, so this fails if a sort returns.
    expect(result.data?.map((site) => site.folder)).toEqual(['sonnet-5', 'opus-5', 'grok-4.6'])
  })

  it('accepts builds with and without telemetry', () => {
    const result = modelSitesSchema.safeParse([{ ...live, telemetry }, pending])

    expect(result.data?.map((site) => site.telemetry)).toEqual([telemetry, undefined])
  })

  it.each(invalidCases)('rejects %s', (_description, data) => {
    expect(modelSitesSchema.safeParse(data).success).toBe(false)
  })
})

describe('demoUrl', () => {
  // Every build reads `?mode=demo`, so the link must carry exactly that query
  // whatever shape the deployment URL takes.
  it('adds the demo query to a bare or pathed deployment URL', () => {
    expect(
      demoUrl({ ...identity, status: 'live', url: 'https://scorched-3d-opus-5.vercel.app' }),
    ).toBe('https://scorched-3d-opus-5.vercel.app/?mode=demo')
    expect(
      demoUrl({ ...identity, status: 'live', url: 'https://example.com/opus/?mode=play' }),
    ).toBe('https://example.com/opus/?mode=demo')
  })
})

describe('labs', () => {
  it('lists labs alphabetically, ignoring case', () => {
    expect(labs).toStrictEqual([...labs].sort((a, b) => a.localeCompare(b, 'en')))
  })
})

describe('modelSites', () => {
  // Parsing runs at module load, so a bad edit fails `next build` instead of
  // reaching production. Importing this at all proves the committed JSON is
  // valid; recency cannot be checked without dates, so the known pair is pinned.
  it('exposes the committed directory data in page order', () => {
    expect(modelSites).toStrictEqual(groupByLab(modelSites).flatMap((group) => group.sites))

    const folders = modelSites.map((site) => site.folder)
    expect(folders).toEqual(expect.arrayContaining(['fable-5.1', 'opus-5']))
    expect(folders.indexOf('fable-5.1')).toBeLessThan(folders.indexOf('opus-5'))
  })
})
