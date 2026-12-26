/** When an edited value takes effect. */
export type Applies = 'live' | 'next-shot' | 'regenerate' | 'new-match';

export interface TuningDef<K extends string = string> {
  key: K;
  label: string;
  section: string;
  value: number;
  min: number;
  max: number;
  step: number;
  applies: Applies;
}

const def = <K extends string>(
  key: K,
  section: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  applies: Applies,
): TuningDef<K> => ({ key, section, label, value, min, max, step, applies });

export const TUNING_DEFS = [
  def('maxHealth', 'Match', 'Tank health', 400, 50, 1000, 10, 'new-match'),
  def('minSeparation', 'Match', 'Min separation (°)', 58, 30, 120, 1, 'regenerate'),
  def('maxSeparation', 'Match', 'Max separation (°)', 98, 40, 160, 1, 'regenerate'),
  def('maxDamage', 'Shot', 'Max damage', 200, 10, 600, 5, 'next-shot'),
  def('blastRadius', 'Shot', 'Blast radius', 7.5, 2, 24, 0.25, 'next-shot'),
  def('craterRadius', 'Shot', 'Crater radius', 4.6, 1, 14, 0.1, 'next-shot'),
  def('shotVariance', 'Shot', 'Shot variance', 0.05, 0, 0.3, 0.005, 'next-shot'),
  def('muzzleSpeed', 'Shot', 'Full-power speed', 28, 10, 45, 0.5, 'next-shot'),
  def('chargeSeconds', 'Shot', 'Charge time (s)', 2.6, 0.5, 6, 0.1, 'live'),
  def('defaultPower', 'Shot', 'First-shot power', 0.5, 0.1, 1, 0.01, 'new-match'),
  def('flightTimeScale', 'Shot', 'Flight time scale', 1.45, 0.25, 4, 0.05, 'live'),
  def('guideFraction', 'Guide', 'Arc fraction', 0.25, 0.05, 0.25, 0.01, 'live'),
  def('guideOpacity', 'Guide', 'Opacity', 0.45, 0.05, 1, 0.05, 'live'),
  def('gravityScale', 'Planet', 'Gravity scale', 1, 0.3, 2.5, 0.05, 'new-match'),
  def('windScale', 'Planet', 'Wind scale', 1, 0, 4, 0.05, 'new-match'),
  def('radiusScale', 'Planet', 'Radius scale', 1, 0.6, 1.5, 0.05, 'regenerate'),
  def('reliefScale', 'Planet', 'Relief scale', 1, 0.2, 2, 0.05, 'regenerate'),
  def('waterCover', 'Planet', 'Water cover (Earth)', 0.44, 0, 0.8, 0.01, 'regenerate'),
  def('aimRate', 'Controls', 'Bearing rate (°/s)', 55, 5, 180, 1, 'live'),
  def('elevationRate', 'Controls', 'Elevation rate (°/s)', 36, 5, 120, 1, 'live'),
  def('orbitSpeed', 'Camera', 'Orbit speed', 1, 0.2, 3, 0.05, 'live'),
  def('cameraResponse', 'Camera', 'Responsiveness', 20, 4, 60, 1, 'live'),
  def('shake', 'Camera', 'Shake', 1, 0, 3, 0.05, 'live'),
  def('atmosphere', 'Visual', 'Haze density', 1, 0, 3, 0.05, 'live'),
  def('cloudCover', 'Visual', 'Cloud opacity', 1, 0, 1.5, 0.05, 'live'),
];

export type TuningKey = (typeof TUNING_DEFS)[number]['key'];
export type TuningValues = Record<TuningKey, number>;

export class TuningRegistry {
  readonly values: TuningValues = Object.fromEntries(
    TUNING_DEFS.map((d) => [d.key, d.value]),
  ) as TuningValues;

  set(key: TuningKey, value: number): void {
    const d = TUNING_DEFS.find((x) => x.key === key);
    if (!d || !Number.isFinite(value)) return;
    this.values[key] = Math.min(d.max, Math.max(d.min, value));
  }

  reset(): void {
    for (const d of TUNING_DEFS) this.values[d.key] = d.value;
  }
}
