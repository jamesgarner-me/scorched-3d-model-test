/**
 * Planet presets. Earth-like and Mars-like worlds look and play differently:
 * distinct gravity, wind regimes, colour palettes, water and atmosphere.
 */
export type PresetId = 'earth' | 'mars'

export interface ColourStop {
  /** Height relative to sea level, in world units. */
  h: number
  /** sRGB 0..1 */
  c: [number, number, number]
}

export interface PresetDef {
  id: PresetId
  label: string
  blurb: string
  /** Surface gravity acceleration (units/s^2). */
  gravity: number
  /** Maximum wind acceleration magnitude for a turn. */
  windMax: number
  /** Planet radius is rolled between these at match start. */
  radiusMin: number
  radiusMax: number
  /** Quantile of terrain heights used as sea level (0.34 = oceans). */
  seaPercentile: number
  /** Mountain relief multiplier. */
  relief: number
  /** Terrain colour ramp, heights relative to sea level. */
  stops: ColourStop[]
  /** Cliff colour blended in on steep slopes. */
  cliff: [number, number, number]
  /** Snow above this height (relative to sea) and latitude. */
  snowLine: number
  snowLatitude: number
  hasSnow: boolean
  /** Water body colour and opacity. */
  water: [number, number, number]
  waterOpacity: number
  /** Cloud layer (Earth) or dust haze (Mars). */
  clouds: boolean
  cloudColour: [number, number, number]
  cloudOpacity: number
  /** Atmosphere rim colour and strength. */
  atmosphere: [number, number, number]
  atmosphereStrength: number
  /** Lighting mood. */
  sun: [number, number, number]
  sunIntensity: number
  ambient: number
  hemiSky: [number, number, number]
  hemiGround: [number, number, number]
}

const EARTH_STOPS: ColourStop[] = [
  { h: -12, c: [0.05, 0.13, 0.2] },
  { h: -1.2, c: [0.16, 0.32, 0.38] },
  { h: -0.15, c: [0.72, 0.66, 0.47] },
  { h: 0.35, c: [0.66, 0.6, 0.42] },
  { h: 1.6, c: [0.29, 0.48, 0.22] },
  { h: 3.6, c: [0.2, 0.38, 0.17] },
  { h: 5.6, c: [0.38, 0.33, 0.21] },
  { h: 7.6, c: [0.46, 0.43, 0.39] },
  { h: 9.6, c: [0.9, 0.93, 0.96] },
  { h: 14, c: [0.96, 0.98, 1.0] },
]

const MARS_STOPS: ColourStop[] = [
  { h: -12, c: [0.16, 0.09, 0.06] },
  { h: -0.8, c: [0.32, 0.17, 0.1] },
  { h: 0.1, c: [0.45, 0.23, 0.12] },
  { h: 2.2, c: [0.58, 0.29, 0.15] },
  { h: 4.5, c: [0.68, 0.38, 0.2] },
  { h: 7.5, c: [0.8, 0.55, 0.33] },
  { h: 11, c: [0.89, 0.72, 0.5] },
  { h: 16, c: [0.93, 0.82, 0.66] },
]

export const PRESETS: Record<PresetId, PresetDef> = {
  earth: {
    id: 'earth',
    label: 'Earth-like',
    blurb: 'Oceans, green continents, clouds and snow-capped peaks.',
    gravity: 13,
    windMax: 2.0,
    radiusMin: 55,
    radiusMax: 80,
    seaPercentile: 0.34,
    relief: 1,
    stops: EARTH_STOPS,
    cliff: [0.36, 0.33, 0.29],
    snowLine: 8.2,
    snowLatitude: 0.72,
    hasSnow: true,
    water: [0.12, 0.35, 0.55],
    waterOpacity: 0.78,
    clouds: true,
    cloudColour: [1, 1, 1],
    cloudOpacity: 0.85,
    atmosphere: [0.42, 0.68, 1.0],
    atmosphereStrength: 1.15,
    sun: [1.0, 0.96, 0.88],
    sunIntensity: 2.4,
    ambient: 0.32,
    hemiSky: [0.55, 0.75, 1.0],
    hemiGround: [0.22, 0.28, 0.18],
  },
  mars: {
    id: 'mars',
    label: 'Mars-like',
    blurb: 'Rust-red basins, dust storms and almost no water.',
    gravity: 6,
    windMax: 1.8,
    radiusMin: 45,
    radiusMax: 70,
    seaPercentile: 0.02,
    relief: 1.35,
    stops: MARS_STOPS,
    cliff: [0.24, 0.13, 0.08],
    snowLine: 99,
    snowLatitude: 99,
    hasSnow: false,
    water: [0.18, 0.28, 0.32],
    waterOpacity: 0.7,
    clouds: false,
    cloudColour: [0.85, 0.6, 0.4],
    cloudOpacity: 0.1,
    atmosphere: [0.9, 0.55, 0.32],
    atmosphereStrength: 0.95,
    sun: [1.0, 0.85, 0.7],
    sunIntensity: 2.1,
    ambient: 0.38,
    hemiSky: [0.85, 0.6, 0.4],
    hemiGround: [0.35, 0.18, 0.1],
  },
}
