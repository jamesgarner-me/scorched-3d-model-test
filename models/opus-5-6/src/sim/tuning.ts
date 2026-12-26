/** When an edited value takes effect. */
export type TuningClass = 'live' | 'next-shot' | 'regenerate' | 'new-match';

export interface TuningDef {
  section: string;
  label: string;
  cls: TuningClass;
  min: number;
  max: number;
  step: number;
  value: number;
}

const d = (section: string, label: string, cls: TuningClass, value: number, min: number, max: number, step: number): TuningDef => ({
  section, label, cls, value, min, max, step,
});

const DEFS = {
  maxHealth: d('Match', 'Max health', 'new-match', 400, 50, 1000, 10),
  timeScale: d('Match', 'Game speed', 'live', 1, 0.1, 8, 0.1),
  chargeTime: d('Match', 'Charge time (s)', 'live', 2.2, 0.5, 6, 0.1),
  defaultPower: d('Match', 'First-shot guide power', 'new-match', 0.6, 0.1, 1, 0.01),
  flightSpeed: d('Match', 'Flight playback speed', 'live', 1.25, 0.25, 4, 0.05),

  maxDamage: d('Blast', 'Max damage', 'next-shot', 200, 10, 500, 5),
  blastRadius: d('Blast', 'Blast radius', 'next-shot', 9, 2, 25, 0.5),
  craterRadius: d('Blast', 'Crater radius', 'next-shot', 5.5, 1, 15, 0.25),
  craterDepth: d('Blast', 'Crater depth', 'next-shot', 2.4, 0.2, 8, 0.1),
  shotVariance: d('Blast', 'Shot variance', 'next-shot', 0.05, 0, 0.3, 0.005),
  muzzleFactor: d('Blast', 'Muzzle speed factor', 'next-shot', 0.975, 0.5, 1.3, 0.005),

  guideFraction: d('Guide', 'Arc fraction shown', 'live', 0.25, 0.05, 0.25, 0.01),
  guideOpacity: d('Guide', 'Opacity', 'live', 0.45, 0.05, 1, 0.05),

  earthGravity: d('Earth-like', 'Gravity', 'next-shot', 10, 2, 25, 0.25),
  earthWindMin: d('Earth-like', 'Wind min', 'new-match', 0.1, 0, 3, 0.05),
  earthWindMax: d('Earth-like', 'Wind max', 'new-match', 0.6, 0, 3, 0.05),
  earthRadiusMin: d('Earth-like', 'Radius min', 'regenerate', 62, 40, 120, 1),
  earthRadiusMax: d('Earth-like', 'Radius max', 'regenerate', 86, 40, 120, 1),
  earthRelief: d('Earth-like', 'Relief', 'regenerate', 1, 0, 2, 0.05),
  earthWater: d('Earth-like', 'Water coverage', 'regenerate', 0.48, 0, 0.8, 0.01),

  marsGravity: d('Mars-like', 'Gravity', 'next-shot', 6, 2, 25, 0.25),
  marsWindMin: d('Mars-like', 'Wind min', 'new-match', 0.3, 0, 3, 0.05),
  marsWindMax: d('Mars-like', 'Wind max', 'new-match', 0.7, 0, 3, 0.05),
  marsRadiusMin: d('Mars-like', 'Radius min', 'regenerate', 52, 40, 120, 1),
  marsRadiusMax: d('Mars-like', 'Radius max', 'regenerate', 72, 40, 120, 1),
  marsRelief: d('Mars-like', 'Relief', 'regenerate', 1, 0, 2, 0.05),

  hazeDensity: d('Rendering', 'Haze density', 'live', 1, 0, 4, 0.05),
  shake: d('Rendering', 'Camera shake', 'live', 1, 0, 3, 0.1),
} satisfies Record<string, TuningDef>;

export type TuningKey = keyof typeof DEFS;

/** Single home for every tunable number. */
export class TuningRegistry {
  private values = new Map<TuningKey, number>();
  constructor() {
    this.reset();
  }
  reset(): void {
    for (const k of this.keys()) this.values.set(k, DEFS[k].value);
  }
  keys(): TuningKey[] {
    return Object.keys(DEFS) as TuningKey[];
  }
  def(k: TuningKey): TuningDef {
    return DEFS[k];
  }
  get(k: TuningKey): number {
    return this.values.get(k)!;
  }
  set(k: TuningKey, v: number): void {
    if (Number.isFinite(v)) this.values.set(k, Math.min(DEFS[k].max, Math.max(DEFS[k].min, v)));
  }
}
