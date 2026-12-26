/**
 * TuningRegistry — the live-editable tuning surface exposed by the debug
 * panel. Every tunable declares when a change takes effect:
 *   live        — applies immediately (guide opacity, camera, volume…)
 *   nextShot    — applies from the next fired shot (damage, variance, wind…)
 *   regenerate  — requires regenerating the planet (noise, detail…)
 *   newMatch    — requires starting a new match (HP, radius ranges…)
 */
export type EffectKind = 'live' | 'nextShot' | 'regenerate' | 'newMatch'

export interface TuningMeta {
  key: string
  label: string
  section: string
  effect: EffectKind
  min: number
  max: number
  step: number
}

export const TUNING_SECTIONS = ['Combat', 'Physics', 'Wind', 'Guide', 'Planet', 'AI', 'Camera', 'Audio'] as const

interface DefaultSpec extends TuningMeta {
  value: number
}

const DEFAULTS: DefaultSpec[] = [
  // Combat
  { key: 'hp', label: 'Tank HP', section: 'Combat', effect: 'newMatch', min: 100, max: 1000, step: 10, value: 400 },
  { key: 'maxDamage', label: 'Max damage', section: 'Combat', effect: 'nextShot', min: 20, max: 500, step: 5, value: 200 },
  { key: 'blastRadius', label: 'Blast radius', section: 'Combat', effect: 'nextShot', min: 2, max: 20, step: 0.5, value: 8 },
  { key: 'damageFalloffExp', label: 'Damage falloff exponent', section: 'Combat', effect: 'nextShot', min: 0.5, max: 4, step: 0.1, value: 1.8 },
  { key: 'craterRadius', label: 'Crater radius', section: 'Combat', effect: 'nextShot', min: 1, max: 16, step: 0.5, value: 6 },
  { key: 'craterDepth', label: 'Crater depth', section: 'Combat', effect: 'nextShot', min: 0.2, max: 8, step: 0.1, value: 2.4 },
  // Physics
  { key: 'speedMin', label: 'Min shot speed', section: 'Physics', effect: 'nextShot', min: 4, max: 30, step: 0.5, value: 10 },
  { key: 'speedMax', label: 'Max shot speed', section: 'Physics', effect: 'nextShot', min: 12, max: 60, step: 0.5, value: 32 },
  { key: 'simDt', label: 'Sim timestep (1/s)', section: 'Physics', effect: 'nextShot', min: 60, max: 480, step: 30, value: 240 },
  { key: 'maxFlightTime', label: 'Max flight time (s)', section: 'Physics', effect: 'nextShot', min: 10, max: 120, step: 1, value: 60 },
  { key: 'escapeFactor', label: 'Fizzle distance (×R)', section: 'Physics', effect: 'nextShot', min: 1.5, max: 6, step: 0.1, value: 3.5 },
  { key: 'variancePower', label: 'Power variance ±', section: 'Physics', effect: 'nextShot', min: 0, max: 0.15, step: 0.005, value: 0.025 },
  { key: 'varianceBearingDeg', label: 'Bearing variance ±°', section: 'Physics', effect: 'nextShot', min: 0, max: 5, step: 0.1, value: 0.8 },
  { key: 'varianceElevationDeg', label: 'Elevation variance ±°', section: 'Physics', effect: 'nextShot', min: 0, max: 5, step: 0.1, value: 0.4 },
  { key: 'powerRamp', label: 'Power ramp (/s)', section: 'Physics', effect: 'live', min: 20, max: 200, step: 5, value: 75 },
  // Wind
  { key: 'windMaxEarth', label: 'Wind max (Earth)', section: 'Wind', effect: 'nextShot', min: 0, max: 8, step: 0.1, value: 2.0 },
  { key: 'windMaxMars', label: 'Wind max (Mars)', section: 'Wind', effect: 'nextShot', min: 0, max: 10, step: 0.1, value: 1.8 },
  // Guide
  { key: 'guideFraction', label: 'Guide arc fraction', section: 'Guide', effect: 'live', min: 0.05, max: 0.45, step: 0.01, value: 0.25 },
  { key: 'guideOpacity', label: 'Guide opacity', section: 'Guide', effect: 'live', min: 0.1, max: 1, step: 0.05, value: 0.45 },
  { key: 'guidePoints', label: 'Guide points', section: 'Guide', effect: 'live', min: 8, max: 96, step: 2, value: 36 },
  // Planet
  { key: 'planetDetail', label: 'Icosphere detail', section: 'Planet', effect: 'regenerate', min: 3, max: 7, step: 1, value: 6 },
  { key: 'noiseScale', label: 'Noise scale', section: 'Planet', effect: 'regenerate', min: 0.6, max: 4, step: 0.1, value: 1.9 },
  { key: 'noiseOctaves', label: 'Noise octaves', section: 'Planet', effect: 'regenerate', min: 2, max: 9, step: 1, value: 6 },
  { key: 'continentScale', label: 'Continent scale', section: 'Planet', effect: 'regenerate', min: 0.2, max: 1.4, step: 0.05, value: 0.55 },
  { key: 'mountainAmp', label: 'Mountain amplitude', section: 'Planet', effect: 'regenerate', min: 0, max: 2.5, step: 0.05, value: 1 },
  { key: 'seaPercentileEarth', label: 'Sea percentile (Earth)', section: 'Planet', effect: 'regenerate', min: 0.05, max: 0.6, step: 0.01, value: 0.34 },
  { key: 'seaPercentileMars', label: 'Sea percentile (Mars)', section: 'Planet', effect: 'regenerate', min: 0, max: 0.2, step: 0.005, value: 0.02 },
  { key: 'radiusMinEarth', label: 'Radius min (Earth)', section: 'Planet', effect: 'newMatch', min: 30, max: 90, step: 1, value: 55 },
  { key: 'radiusMaxEarth', label: 'Radius max (Earth)', section: 'Planet', effect: 'newMatch', min: 40, max: 120, step: 1, value: 80 },
  { key: 'radiusMinMars', label: 'Radius min (Mars)', section: 'Planet', effect: 'newMatch', min: 25, max: 80, step: 1, value: 45 },
  { key: 'radiusMaxMars', label: 'Radius max (Mars)', section: 'Planet', effect: 'newMatch', min: 35, max: 110, step: 1, value: 70 },
  { key: 'gravityEarth', label: 'Gravity (Earth)', section: 'Planet', effect: 'nextShot', min: 3, max: 40, step: 0.5, value: 13 },
  { key: 'gravityMars', label: 'Gravity (Mars)', section: 'Planet', effect: 'nextShot', min: 2, max: 30, step: 0.5, value: 6 },
  // AI
  { key: 'aiErrorEasyDeg', label: 'Easy aim error ±°', section: 'AI', effect: 'nextShot', min: 0, max: 20, step: 0.5, value: 5 },
  { key: 'aiErrorMediumDeg', label: 'Medium aim error ±°', section: 'AI', effect: 'nextShot', min: 0, max: 10, step: 0.25, value: 1.6 },
  { key: 'aiErrorHardDeg', label: 'Hard aim error ±°', section: 'AI', effect: 'nextShot', min: 0, max: 5, step: 0.05, value: 0.45 },
  { key: 'aiLearnEasy', label: 'Easy learning gain', section: 'AI', effect: 'nextShot', min: 0, max: 2, step: 0.05, value: 0.35 },
  { key: 'aiLearnMedium', label: 'Medium learning gain', section: 'AI', effect: 'nextShot', min: 0, max: 2, step: 0.05, value: 0.65 },
  { key: 'aiLearnHard', label: 'Hard learning gain', section: 'AI', effect: 'nextShot', min: 0, max: 2, step: 0.05, value: 0.9 },
  // Camera
  { key: 'camDamping', label: 'Cine damping', section: 'Camera', effect: 'live', min: 1, max: 12, step: 0.5, value: 4.5 },
  { key: 'camFollowStrength', label: 'Aim follow strength', section: 'Camera', effect: 'live', min: 0.5, max: 8, step: 0.1, value: 2.8 },
  // Audio
  { key: 'volume', label: 'Master volume', section: 'Audio', effect: 'live', min: 0, max: 1, step: 0.05, value: 0.8 },
]

export class TuningRegistry {
  values: Record<string, number> = {}
  meta: Record<string, TuningMeta> = {}
  /** Set when a regenerate-classified value has been edited since the last generation. */
  regenDirty = false

  constructor(specs: DefaultSpec[]) {
    for (const s of specs) {
      this.values[s.key] = s.value
      this.meta[s.key] = { key: s.key, label: s.label, section: s.section, effect: s.effect, min: s.min, max: s.max, step: s.step }
    }
  }

  get(key: string): number {
    return this.values[key]
  }

  set(key: string, value: number): void {
    const m = this.meta[key]
    if (!m) return
    const v = Math.max(m.min, Math.min(m.max, value))
    if (v !== this.values[key]) {
      this.values[key] = v
      if (m.effect === 'regenerate') this.regenDirty = true
    }
  }

  list(section: string): TuningMeta[] {
    return Object.values(this.meta).filter((m) => m.section === section)
  }
}

export const tuning = new TuningRegistry(DEFAULTS)
