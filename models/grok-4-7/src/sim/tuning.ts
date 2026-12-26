import type { TuneClass } from './types'

export type TuneValue = {
  key: string
  label: string
  section: string
  value: number
  min: number
  max: number
  step: number
  when: TuneClass
}

const defaults: TuneValue[] = [
  {
    key: 'maxHealth',
    label: 'Tank health',
    section: 'Combat',
    value: 400,
    min: 50,
    max: 1000,
    step: 10,
    when: 'new-match',
  },
  {
    key: 'maxDamage',
    label: 'Max blast damage',
    section: 'Combat',
    value: 200,
    min: 20,
    max: 400,
    step: 5,
    when: 'next-shot',
  },
  {
    key: 'blastRadius',
    label: 'Blast radius',
    section: 'Combat',
    value: 7.5,
    min: 2,
    max: 20,
    step: 0.1,
    when: 'next-shot',
  },
  {
    key: 'damageFalloff',
    label: 'Damage falloff',
    section: 'Combat',
    value: 1.35,
    min: 0.4,
    max: 3,
    step: 0.05,
    when: 'next-shot',
  },
  {
    key: 'shotVariance',
    label: 'Shot variance',
    section: 'Combat',
    value: 0.05,
    min: 0,
    max: 0.2,
    step: 0.005,
    when: 'next-shot',
  },
  {
    key: 'minPower',
    label: 'Min muzzle speed',
    section: 'Shot',
    value: 18,
    min: 5,
    max: 40,
    step: 0.5,
    when: 'next-shot',
  },
  {
    key: 'maxPower',
    label: 'Max muzzle speed',
    section: 'Shot',
    value: 52,
    min: 20,
    max: 90,
    step: 0.5,
    when: 'next-shot',
  },
  {
    key: 'chargeSeconds',
    label: 'Charge time (s)',
    section: 'Shot',
    value: 1.4,
    min: 0.4,
    max: 3,
    step: 0.05,
    when: 'live',
  },
  {
    key: 'guideFraction',
    label: 'Guide fraction',
    section: 'Shot',
    value: 0.25,
    min: 0.05,
    max: 0.6,
    step: 0.01,
    when: 'live',
  },
  {
    key: 'guideOpacity',
    label: 'Guide opacity',
    section: 'Shot',
    value: 0.45,
    min: 0.1,
    max: 1,
    step: 0.01,
    when: 'live',
  },
  {
    key: 'defaultPower',
    label: 'Default guide power',
    section: 'Shot',
    value: 0.55,
    min: 0.1,
    max: 1,
    step: 0.01,
    when: 'live',
  },
  {
    key: 'gravityEarth',
    label: 'Earth gravity',
    section: 'Planet',
    value: 22,
    min: 6,
    max: 40,
    step: 0.5,
    when: 'next-shot',
  },
  {
    key: 'gravityMars',
    label: 'Mars gravity',
    section: 'Planet',
    value: 12,
    min: 4,
    max: 30,
    step: 0.5,
    when: 'next-shot',
  },
  {
    key: 'windEarth',
    label: 'Earth wind max',
    section: 'Planet',
    value: 6.5,
    min: 0,
    max: 16,
    step: 0.1,
    when: 'new-match',
  },
  {
    key: 'windMars',
    label: 'Mars wind max',
    section: 'Planet',
    value: 9.5,
    min: 0,
    max: 18,
    step: 0.1,
    when: 'new-match',
  },
  {
    key: 'radiusMin',
    label: 'Min radius',
    section: 'Planet',
    value: 46,
    min: 28,
    max: 70,
    step: 1,
    when: 'regenerate',
  },
  {
    key: 'radiusMax',
    label: 'Max radius',
    section: 'Planet',
    value: 68,
    min: 36,
    max: 90,
    step: 1,
    when: 'regenerate',
  },
  {
    key: 'craterRadius',
    label: 'Crater radius',
    section: 'Terrain',
    value: 4.2,
    min: 1,
    max: 10,
    step: 0.1,
    when: 'next-shot',
  },
  {
    key: 'craterDepth',
    label: 'Crater depth',
    section: 'Terrain',
    value: 2.4,
    min: 0.4,
    max: 6,
    step: 0.1,
    when: 'next-shot',
  },
  {
    key: 'tankFootprint',
    label: 'Tank footprint',
    section: 'Terrain',
    value: 2.1,
    min: 0.6,
    max: 5,
    step: 0.1,
    when: 'next-shot',
  },
  {
    key: 'aimSpeed',
    label: 'Aim speed (deg/s)',
    section: 'Input',
    value: 42,
    min: 10,
    max: 120,
    step: 1,
    when: 'live',
  },
  {
    key: 'physicsDt',
    label: 'Physics dt',
    section: 'Sim',
    value: 1 / 90,
    min: 1 / 180,
    max: 1 / 30,
    step: 0.001,
    when: 'next-shot',
  },
  {
    key: 'meshDetail',
    label: 'Mesh detail',
    section: 'Render',
    value: 96,
    min: 32,
    max: 160,
    step: 8,
    when: 'regenerate',
  },
]

export class TuningRegistry {
  private values = new Map<string, TuneValue>()

  constructor() {
    for (const item of defaults) {
      this.values.set(item.key, { ...item })
    }
  }

  get(key: string): number {
    const item = this.values.get(key)
    if (!item) throw new Error(`Unknown tune key ${key}`)
    return item.value
  }

  set(key: string, value: number): TuneValue {
    const item = this.values.get(key)
    if (!item) throw new Error(`Unknown tune key ${key}`)
    item.value = Math.max(item.min, Math.min(item.max, value))
    return item
  }

  list(): TuneValue[] {
    return [...this.values.values()].map((item) => ({ ...item }))
  }

  snapshot(): Record<string, number> {
    const out: Record<string, number> = {}
    for (const item of this.values.values()) out[item.key] = item.value
    return out
  }
}

export const tuning = new TuningRegistry()
