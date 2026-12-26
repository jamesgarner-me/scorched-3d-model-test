import { ArtilleryAi, type Difficulty } from './ai';
import {
  DT, blastDamage, guidePoints, launch, makeTankBody, stepShell, windAt,
  type Aim, type Hit, type Shell, type ShotEnv, type TankBody, type Wind,
} from './ballistics';
import type { World } from './generate';
import type { Preset } from './planet';
import { Rng } from './rng';
import type { TuningRegistry } from './tuning';
import { bearingTo, clamp, deltaDeg, dot, frameAt, len, norm, wrapDeg, type V3 } from './vec';

export type Phase =
  | 'intro' // flyover; nobody may act
  | 'aiming' // human is aiming
  | 'charging' // human is holding Space
  | 'thinking' // AI is choosing and laying its gun
  | 'flight'
  | 'resolving' // impact is on show
  | 'destruction' // losing tank blows up
  | 'over';

export type Controller = 'human' | 'ai';

export interface Tank {
  id: number;
  controller: Controller;
  body: TankBody;
  bearing: number;
  elevation: number;
  health: number;
  lastPower: number;
  ai: ArtilleryAi | null;
}

export interface ImpactReport {
  shooter: number;
  hit: Hit;
  /** Damage dealt to each tank. */
  damage: [number, number];
  carved: boolean;
  craterMs: number;
}

export type MatchEvent =
  | { type: 'turn'; tank: number }
  | { type: 'fire'; tank: number; muzzle: V3; dir: V3; power: number }
  | { type: 'impact'; report: ImpactReport }
  | { type: 'destroyed'; tank: number }
  | { type: 'over'; winner: number };

export interface AimInput { left: boolean; right: boolean; up: boolean; down: boolean }

export interface MatchOptions {
  world: World;
  seed: number;
  difficulty: Difficulty;
  controllers: [Controller, Controller];
  tuning: TuningRegistry;
}

export const MIN_ELEVATION = 5;
export const MAX_ELEVATION = 85;
const RESOLVE_TIME = 2.8;
const DESTRUCTION_TIME = 5;
const THINK_TIME = 1.4;
const AI_TURN_RATE = 65;
const clockNow = (): number => (typeof performance === 'undefined' ? 0 : performance.now());

/** Physics differ per preset: gravity, muzzle speed and wind. */
export function presetPhysics(preset: Preset, t: TuningRegistry) {
  const earth = preset === 'earth';
  const gravity = t.get(earth ? 'earthGravity' : 'marsGravity');
  // Enough to reach across the largest planet, not enough to leave the smallest.
  const reach = Math.max(t.get(earth ? 'earthRadiusMax' : 'marsRadiusMax'), t.get(earth ? 'earthRadiusMin' : 'marsRadiusMin'));
  return {
    gravity,
    maxSpeed: t.get('muzzleFactor') * Math.sqrt(gravity * reach),
    windMin: t.get(earth ? 'earthWindMin' : 'marsWindMin'),
    windMax: t.get(earth ? 'earthWindMax' : 'marsWindMax'),
  };
}

/** The complete rules of one match. Headless: advance it with `update`. */
export class Match {
  readonly preset: Preset;
  readonly world: World;
  readonly wind: Wind;
  readonly maxHealth: number;
  readonly tanks: [Tank, Tank];
  phase: Phase = 'intro';
  active = 0;
  winner: number | null = null;
  turnCount = 0;
  charge = 0;
  time = 0;
  shell: Shell | null = null;
  /** Shell position at the previous fixed step, for smooth rendering. */
  shellPrev: V3 | null = null;
  shellAlpha = 0;
  lastImpact: ImpactReport | null = null;
  aiSolveMs = 0;
  readonly input: AimInput = { left: false, right: false, up: false, down: false };

  private phaseTime = 0;
  private hold = 0;
  private acc = 0;
  private plan: Aim | null = null;
  private shotEnv: ShotEnv | null = null;
  private varianceRng: Rng;
  private tuning: TuningRegistry;
  private listeners = new Set<(e: MatchEvent) => void>();

  constructor(o: MatchOptions) {
    this.world = o.world;
    this.preset = o.world.planet.preset;
    this.tuning = o.tuning;
    this.maxHealth = o.tuning.get('maxHealth');
    this.varianceRng = new Rng(o.seed, 'variance');

    const windRng = new Rng(o.seed, 'wind');
    const ph = presetPhysics(this.preset, o.tuning);
    let axis = windRng.unit();
    // Keep both tanks out of the calm at the ends of the wind axis.
    for (let i = 0; i < 60 && o.world.spawns.some((s) => Math.abs(dot(s, axis)) > 0.6); i++) axis = windRng.unit();
    this.wind = { axis, strength: windRng.range(ph.windMin, ph.windMax) };

    const opening = new Rng(o.seed, 'opening');
    const make = (id: 0 | 1): Tank => {
      const frame = frameAt(o.world.spawns[id]);
      return {
        id,
        controller: o.controllers[id],
        body: makeTankBody(id, o.world.planet, frame),
        // Roughly facing the opponent, but not lined up.
        bearing: wrapDeg(bearingTo(frame, o.world.spawns[id ? 0 : 1]) + (opening.next() < 0.5 ? -1 : 1) * opening.range(12, 28)),
        elevation: 40,
        health: this.maxHealth,
        lastPower: o.tuning.get('defaultPower'),
        ai: o.controllers[id] === 'ai' ? new ArtilleryAi(o.difficulty, new Rng(o.seed, `ai${id}`)) : null,
      };
    };
    this.tanks = [make(0), make(1)];
  }

  on(fn: (e: MatchEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(e: MatchEvent): void {
    for (const l of this.listeners) l(e);
  }

  /** Current physics, shared by the guide, the AI and the next live shot. */
  env(): ShotEnv {
    const ph = presetPhysics(this.preset, this.tuning);
    return {
      planet: this.world.planet,
      gravity: ph.gravity,
      maxSpeed: ph.maxSpeed,
      wind: this.wind,
      tanks: [this.tanks[0].body, this.tanks[1].body],
    };
  }

  /** Wind acceleration vector felt at the active tank. */
  windHere(): V3 {
    return windAt(this.wind, this.tanks[this.active].body.ground);
  }

  get humanCanAim(): boolean {
    return this.phase === 'aiming' || this.phase === 'charging';
  }

  begin(): void {
    if (this.phase === 'intro') this.startTurn(0);
  }

  startCharge(): boolean {
    if (this.phase !== 'aiming') return false;
    this.charge = 0;
    this.setPhase('charging');
    return true;
  }

  releaseCharge(): void {
    if (this.phase === 'charging') this.fire(this.charge);
  }

  /** Abandon a charge without firing (pause, window blur). */
  cancelCharge(): void {
    if (this.phase !== 'charging') return;
    this.charge = 0;
    this.setPhase('aiming');
  }

  /** Power the guide should use: live while charging, otherwise the last shot's. */
  guidePower(): number {
    const t = this.tanks[this.active];
    return this.phase === 'charging' ? this.charge : t.lastPower;
  }

  guide(): V3[] {
    if (!this.humanCanAim) return [];
    const t = this.tanks[this.active];
    return guidePoints(this.env(), t.body, { bearing: t.bearing, elevation: t.elevation, power: this.guidePower() }, this.tuning.get('guideFraction'));
  }

  update(dt: number): void {
    this.time += dt;
    this.phaseTime += dt;
    switch (this.phase) {
      case 'aiming':
        this.applyAimInput(dt);
        break;
      case 'charging':
        this.applyAimInput(dt);
        this.charge = Math.min(1, this.charge + dt / this.tuning.get('chargeTime'));
        break;
      case 'thinking':
        this.updateAi(dt);
        break;
      case 'flight':
        this.updateFlight(dt);
        break;
      case 'resolving':
        if (this.phaseTime >= RESOLVE_TIME) this.finishTurn();
        break;
      case 'destruction':
        if (this.phaseTime >= DESTRUCTION_TIME) {
          this.setPhase('over');
          this.emit({ type: 'over', winner: this.winner! });
        }
        break;
    }
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseTime = 0;
  }

  private startTurn(id: number): void {
    this.active = id;
    this.turnCount++;
    this.charge = 0;
    this.hold = 0;
    this.plan = null;
    this.setPhase(this.tanks[id].controller === 'human' ? 'aiming' : 'thinking');
    this.emit({ type: 'turn', tank: id });
  }

  private applyAimInput(dt: number): void {
    const { left, right, up, down } = this.input;
    const h = (right ? 1 : 0) - (left ? 1 : 0);
    const v = (up ? 1 : 0) - (down ? 1 : 0);
    if (!h && !v) {
      this.hold = 0;
      return;
    }
    // Start slow for fine aim, then speed up while held.
    this.hold += dt;
    const ramp = clamp((this.hold - 0.15) / 1, 0, 1);
    const t = this.tanks[this.active];
    t.bearing = wrapDeg(t.bearing + h * dt * (7 + 48 * ramp));
    t.elevation = clamp(t.elevation + v * dt * (6 + 26 * ramp), MIN_ELEVATION, MAX_ELEVATION);
  }

  private updateAi(dt: number): void {
    const t = this.tanks[this.active];
    if (!this.plan) {
      if (this.phaseTime < 0.25) return;
      const t0 = clockNow();
      this.plan = t.ai!.chooseAim({ env: this.env(), self: t.body, target: this.tanks[1 - this.active].body });
      this.aiSolveMs = clockNow() - t0;
    }
    const plan = this.plan;
    const db = deltaDeg(t.bearing, plan.bearing);
    const de = plan.elevation - t.elevation;
    const max = AI_TURN_RATE * dt;
    t.bearing = wrapDeg(t.bearing + clamp(db, -max, max));
    t.elevation = clamp(t.elevation + clamp(de, -max * 0.6, max * 0.6), MIN_ELEVATION, MAX_ELEVATION);
    if (Math.abs(db) > 0.01 || Math.abs(de) > 0.01 || this.phaseTime < THINK_TIME) return;
    this.charge = Math.min(plan.power, this.charge + dt / (this.tuning.get('chargeTime') * 0.6));
    if (this.charge >= plan.power) this.fire(plan.power);
  }

  private fire(power: number): void {
    const t = this.tanks[this.active];
    t.lastPower = Math.max(0.08, power);
    const k = this.tuning.get('shotVariance') / 4;
    const r = this.varianceRng;
    // The same small human-scale scatter for every shooter.
    const aim: Aim = {
      bearing: t.bearing + r.gauss() * k * 28,
      elevation: t.elevation + r.gauss() * k * 28,
      power: clamp(power * (1 + r.gauss() * k), 0, 1.05),
    };
    this.shotEnv = this.env();
    this.shell = launch(this.shotEnv, t.body, aim);
    this.shellPrev = this.shell.p;
    this.acc = 0;
    this.setPhase('flight');
    this.emit({ type: 'fire', tank: t.id, muzzle: this.shell.p, dir: norm(this.shell.v), power });
  }

  private updateFlight(dt: number): void {
    const s = this.shell!;
    this.acc += dt * this.tuning.get('flightSpeed');
    while (this.acc >= DT) {
      this.acc -= DT;
      this.shellPrev = s.p;
      const hit = stepShell(this.shotEnv!, s);
      if (hit) {
        this.resolve(hit);
        return;
      }
    }
    this.shellAlpha = this.acc / DT;
  }

  private resolve(hit: Hit): void {
    const shooter = this.tanks[this.active];
    const planet = this.world.planet;
    const damage: [number, number] = [0, 0];
    let carved = false;
    let craterMs = 0;
    if (hit.kind !== 'lost') {
      for (const t of this.tanks) {
        const dmg = blastDamage(hit.point, t.body.hull, this.tuning.get('maxDamage'), this.tuning.get('blastRadius'));
        damage[t.id] = Math.min(dmg, t.health);
        t.health -= damage[t.id];
      }
      if (hit.kind !== 'water') {
        const t0 = clockNow();
        carved = planet.carve(hit.point, this.tuning.get('craterRadius'), this.tuning.get('craterDepth'), this.tanks.map((t) => t.body.dir));
        craterMs = clockNow() - t0;
      }
    }
    shooter.ai?.observe(this.tanks[1 - shooter.id].body, hit.kind === 'lost' ? null : hit.point);
    this.shell = null;
    this.shellPrev = null;
    this.lastImpact = { shooter: shooter.id, hit, damage, carved, craterMs };
    this.setPhase('resolving');
    this.emit({ type: 'impact', report: this.lastImpact });

    const dead = this.tanks.filter((t) => t.health <= 0);
    if (dead.length) {
      // If one blast fells both, the tank that fired it loses.
      const loser = dead.length === 2 ? shooter.id : dead[0].id;
      this.winner = 1 - loser;
      this.setPhase('destruction');
      this.emit({ type: 'destroyed', tank: loser });
    }
  }

  private finishTurn(): void {
    this.startTurn(1 - this.active);
  }
}

/** Ground distance between the tanks, along the surface. */
export function separation(m: Match): number {
  const [a, b] = m.tanks;
  return Math.acos(clamp(dot(a.body.dir, b.body.dir), -1, 1)) * m.world.planet.radius;
}

export const speedOf = (s: Shell): number => len(s.v);
