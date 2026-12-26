import { z } from 'zod'

import modelsData from '@/data/models.json'

/** Every lab with a section on the page, in the alphabetical order they appear. */
export const labs = ['Anthropic', 'Google', 'OpenAI', 'xAI', 'Z.ai'] as const

export type Lab = (typeof labs)[number]

/** Coding agents a model can be run in, spelt as they should read on the page. */
export const harnesses = ['Claude Code', 'Codex', 'Cursor'] as const

export type Harness = (typeof harnesses)[number]

const tokens = z.int().nonnegative()

/** What the one-shot run took, null where unknown. The fields are defined in the README. */
const telemetrySchema = z
  .strictObject({
    /** All input, cache reads and writes included. */
    inputTokens: tokens.nullable(),
    /** The part of `inputTokens` read from cache. */
    cachedInputTokens: tokens.nullable(),
    outputTokens: tokens.nullable(),
    /** At list price. */
    costUsd: z.number().nonnegative().nullable(),
    /** Wall clock, from prompt to finish. */
    durationSeconds: z.int().positive().nullable(),
  })
  .refine((run) => (run.cachedInputTokens ?? 0) <= (run.inputTokens ?? Infinity), {
    path: ['cachedInputTokens'],
    message: 'cannot exceed inputTokens, which includes it',
  })

export type Telemetry = z.infer<typeof telemetrySchema>

const identity = {
  /** Folder under `models/` in the monorepo that this deployment is built from. */
  folder: z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, 'must be a lowercase folder name'),
  /** Model name as it should read on the page. */
  name: z.string().min(1),
  /** Lab that made the model, spelt exactly as it should read on the page. */
  lab: z.enum(labs),
  /** Coding agent the model ran in, or null when that was not recorded. */
  harness: z.enum(harnesses).nullable(),
  /** Left out when the run was not measured. Never an estimate. */
  telemetry: telemetrySchema.optional(),
}

/**
 * Status and URL are modelled as a discriminated union rather than an optional
 * field, so a build with somewhere to go is a different type from one without
 * and the page cannot render a link to `undefined`.
 */
export const modelSiteSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...identity,
    status: z.literal('live'),
    url: z.url({ protocol: /^https$/, normalize: true }),
  }),
  z.strictObject({
    ...identity,
    status: z.literal('pending'),
  }),
])

export type ModelSite = z.infer<typeof modelSiteSchema>
export type LiveModelSite = Extract<ModelSite, { status: 'live' }>

/** Every build reads `?mode=demo` as computer versus computer. */
export function demoUrl(site: LiveModelSite): string {
  const url = new URL(site.url)
  url.searchParams.set('mode', 'demo')
  return url.toString()
}

const uniqueBy = <T>(items: readonly T[], key: (item: T) => string | undefined) => {
  const seen = new Set<string>()
  return items.every((item) => {
    const value = key(item)
    if (value === undefined) return true
    if (seen.has(value)) return false
    seen.add(value)
    return true
  })
}

export type LabGroup = { lab: Lab; sites: ModelSite[] }

/**
 * Labs run alphabetically and those with no builds are left out. Within a lab
 * the given order is kept, which for `models.json` means newest model first.
 */
export function groupByLab(sites: readonly ModelSite[]): LabGroup[] {
  return labs
    .map((lab) => ({ lab, sites: sites.filter((site) => site.lab === lab) }))
    .filter((group) => group.sites.length > 0)
}

/**
 * Parsed into page order, so everything derived from the list agrees with what
 * is on screen. Order within a lab comes from the JSON, which must list that
 * lab's newest model first. It records recency and not ranking: this is a
 * directory, and nothing about its order says which build is better.
 */
export const modelSitesSchema = z
  .array(modelSiteSchema)
  .min(1)
  .check((ctx) => {
    if (!uniqueBy(ctx.value, (site) => site.folder)) {
      ctx.issues.push({
        code: 'custom',
        message: 'every build must reference a distinct folder',
        input: ctx.value,
      })
    }

    if (!uniqueBy(ctx.value, (site) => (site.status === 'live' ? site.url : undefined))) {
      ctx.issues.push({
        code: 'custom',
        message: 'two builds cannot share one deployment',
        input: ctx.value,
      })
    }
  })
  .transform((sites) => groupByLab(sites).flatMap((group) => group.sites))

function parseModelSites(data: unknown): ModelSite[] {
  const result = modelSitesSchema.safeParse(data)

  // Thrown at module load, which fails `next build` rather than shipping a
  // directory with a dead or duplicated link in it.
  if (!result.success) {
    throw new Error(`Invalid src/data/models.json:\n${z.prettifyError(result.error)}`)
  }

  return result.data
}

export const modelSites = parseModelSites(modelsData)
