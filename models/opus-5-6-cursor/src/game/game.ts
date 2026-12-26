import {
  AI_PROFILES,
  createMemory,
  observe,
  solveAim,
  type AiMemory,
  type AiView,
  type Difficulty,
} from '../sim/ai';
import {
  ELEVATION_MAX,
  ELEVATION_MIN,
  SIM_DT,
  advance,
  applyVariance,
  blastDamage,
  createTank,
  guidePath,
  launch,
  otherSide,
  type Aim,
  type Body,
  type Impact,
  type Side,
  type SimEnv,
  type TankState,
} from '../sim/physics';
import { generatePlanet, type GenProgress, type Planet, type PresetId } from '../sim/planet';
import { bell, createRng, randomSeed, type Rng } from '../sim/rng';
import { TuningRegistry } from '../sim/tuning';
import { add, bearingTo, clamp, dist, dot, len, scale, wrapDeg, type Vec3 } from '../sim/vec';
import type { Mode } from './mode';

export type Phase =
  | 'warmup'
  | 'flyover'
  | 'aim'
  | 'charge'
  | 'think'
  | 'traverse'
  | 'ai-charge'
  | 'flight'
  | 'resolve'
  | 'destroy'
  | 'over';

export const FLYOVER_SECONDS = 6;
const RESOLVE_SECONDS = 2.7;
const DESTROY_SECONDS = 5;
/** Releasing sooner than this is treated as a slip, not a shot into your own tracks. */
export const MIN_CHARGE = 0.12;
const AI_TRAVERSE_RATE = 52;
const AI_ELEVATE_RATE = 30;
const SOLVE_BUDGET_MS = 5;
const GENERATE_BUDGET_MS = 13;
/** Purely a display unit: turns wind acceleration into a readable number. */
const WIND_DISPLAY = 40;

export interface Shot {
  shooter: Side;
  body: Body;
  maxDamage: number;
  blastRadius: number;
  craterRadius: number;
}

export interface Match {
  id: number;
  seed: string;
  mode: Mode;
  presetId: PresetId;
  difficulty: Difficulty;
  planet: Planet;
  env: SimEnv;
  tanks: [TankState, TankState];
  turn: Side;
  phase: Phase;
  phaseTime: number;
  shot: Shot | null;
  shots: number;
  power: number;
  impact: Impact | null;
  winner: Side | null;
  memories: [AiMemory, AiMemory];
  solver: Generator<void, Aim> | null;
  aiAim: Aim | null;
  aiMs: number;
  shotRng: Rng;
  aiRng: Rng;
}

export interface Readout {
  id: number;
  text: string;
  tone: 'hit' | 'hurt' | 'miss' | 'hint';
}

/** Immutable view of the game for React. Replaced only when something visible changes. */
export interface UiState {
  loading: boolean;
  progress: number;
  stage: string;
  matchId: number;
  mode: Mode;
  preset: PresetId;
  difficulty: Difficulty;
  phase: Phase;
  turn: Side;
  health: readonly [number, number];
  maxHealth: number;
  bearing: number;
  elevation: number;
  power: number;
  lastPower: number;
  wind: number;
  windRelative: number;
  readout: Readout | null;
  winner: Side | null;
  menuOpen: boolean;
  muted: boolean;
  radius: number;
  gravity: number;
  seed: string;
}

export type GameEvent =
  | { type: 'match-start' }
  | { type: 'fire'; side: Side; origin: Vec3; direction: Vec3 }
  | { type: 'impact'; impact: Impact; craterRadius: number; carved: boolean }
  | { type: 'destroy'; side: Side }
  | { type: 'pause'; paused: boolean }
  | { type: 'mute'; muted: boolean };

export interface MatchOptions {
  mode?: Mode;
  preset?: PresetId;
  difficulty?: Difficulty;
  seed?: string;
}

export type AimKey = 'left' | 'right' | 'up' | 'down';

export const sideNames = (mode: Mode): readonly [string, string] =>
  mode === 'demo' ? ['Blue', 'Red'] : ['You', 'AI'];

/**
 * The whole match as a state machine advanced only by `tick`. There are no timers or callbacks, so
 * replacing `match` is enough to cancel everything an old match had pending.
 */
export class Game {
  readonly tuning = new TuningRegistry();
  readonly metrics = { fps: 0, frameMs: 0, generationMs: 0, aiMs: 0, craterMs: 0 };
  match: Match | null = null;
  mode: Mode = 'play';
  preset: PresetId = 'earth';
  difficulty: Difficulty = 'medium';
  menuOpen = false;
  muted = false;
  /** Seconds simulated by the latest tick; zero while paused, so effects freeze too. */
  frameDt = 0;

  private keys = new Set<AimKey>();
  private keyTime = 0;
  private accumulator = 0;
  private nextId = 1;
  private generation: {
    run: Generator<GenProgress, Planet>;
    at: GenProgress;
    ms: number;
    id: number;
    seed: string;
  } | null = null;
  private readout: Readout | null = null;
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: GameEvent) => void>();
  private ui: UiState;

  constructor(private readonly now: () => number = () => performance.now()) {
    this.ui = this.buildUi();
  }

  // --- Match lifecycle -------------------------------------------------------------------------

  /** Drops the current match, whatever it was doing, and starts generating a new planet. */
  newMatch(options: MatchOptions = {}): void {
    this.mode = options.mode ?? this.mode;
    this.preset = options.preset ?? this.preset;
    this.difficulty = options.difficulty ?? this.difficulty;
    this.match = null;
    this.menuOpen = false;
    this.readout = null;
    this.accumulator = 0;
    this.frameDt = 0;
    this.keys.clear();
    const seed = options.seed?.trim() || randomSeed();
    this.generation = {
      run: generatePlanet(seed, this.preset, { ...this.tuning.values }),
      at: { progress: 0, stage: 'Gathering dust' },
      ms: 0,
      id: this.nextId++,
      seed,
    };
    this.emit({ type: 'pause', paused: false });
    this.publish();
  }

  /** Called by the renderer once the new planet has been uploaded and drawn behind the loader. */
  rendererReady(): void {
    if (this.match?.phase !== 'warmup') return;
    this.enter('flyover');
    this.emit({ type: 'match-start' });
    this.publish();
  }

  private generate(): void {
    const g = this.generation;
    if (!g) return;
    const start = this.now();
    let step = g.run.next();
    while (!step.done && this.now() - start < GENERATE_BUDGET_MS) step = g.run.next();
    g.ms += this.now() - start;
    if (!step.done) {
      g.at = step.value;
      return;
    }
    this.generation = null;
    this.metrics.generationMs = g.ms;
    this.match = this.createMatch(step.value, g.id, g.seed);
  }

  private createMatch(planet: Planet, id: number, seed: string): Match {
    const v = this.tuning.values;
    const tanks: [TankState, TankState] = [
      createTank(planet, 0, v.maxHealth, v.defaultPower),
      createTank(planet, 1, v.maxHealth, v.defaultPower),
    ];
    const shotRng = createRng(`${seed}:shots`);
    const aiRng = createRng(`${seed}:ai`);
    for (const t of tanks) {
      // Roughly facing the enemy, so an opening shot is ranging rather than searching.
      const towards = bearingTo(t.frame, tanks[otherSide(t.side)].dir);
      t.bearing = (towards + bell(aiRng) * 24 + 360) % 360;
    }
    const profile = AI_PROFILES[this.difficulty];
    return {
      id,
      seed,
      mode: this.mode,
      presetId: this.preset,
      difficulty: this.difficulty,
      planet,
      env: {
        planet,
        gravity: planet.gravity,
        windScale: 1,
        targets: tanks.map((t) => ({ side: t.side, centre: t.centre })),
      },
      tanks,
      turn: 0,
      phase: 'warmup',
      phaseTime: 0,
      shot: null,
      shots: 0,
      power: 0,
      impact: null,
      winner: null,
      memories: [createMemory(profile, aiRng), createMemory(profile, aiRng)],
      solver: null,
      aiAim: null,
      aiMs: 0,
      shotRng,
      aiRng,
    };
  }

  // --- Input -----------------------------------------------------------------------------------

  /** Aiming is possible only on a human turn, before release, with no menu in the way. */
  get canAim(): boolean {
    const m = this.match;
    return (
      !!m &&
      !this.menuOpen &&
      m.mode === 'play' &&
      m.turn === 0 &&
      (m.phase === 'aim' || m.phase === 'charge')
    );
  }

  /** True while an aiming key is held. */
  get isSteering(): boolean {
    return this.keys.size > 0;
  }

  setAimKey(key: AimKey, down: boolean): void {
    if (!down) this.keys.delete(key);
    else if (this.canAim) {
      if (this.keys.size === 0) this.keyTime = 0;
      this.keys.add(key);
    }
  }

  pressFire(): void {
    const m = this.match;
    if (!m || this.menuOpen) return;
    if (m.phase === 'flyover') {
      this.skipFlyover();
    } else if (this.canAim && m.phase === 'aim') {
      m.power = 0;
      this.readout = null;
      this.enter('charge');
      this.publish();
    }
  }

  releaseFire(): void {
    const m = this.match;
    if (!m || !this.canAim || m.phase !== 'charge') return;
    if (m.power < MIN_CHARGE) {
      this.cancelCharge();
      this.say('Hold Space to build power, release to fire', 'hint');
      this.publish();
      return;
    }
    const t = m.tanks[0];
    this.fire(m, { bearing: t.bearing, elevation: t.elevation, power: m.power });
    this.publish();
  }

  skipFlyover(): void {
    if (this.match?.phase === 'flyover' && !this.menuOpen) {
      this.beginTurn(this.match, 0);
      this.publish();
    }
  }

  /** Lets go of every held control without firing, e.g. when the window loses focus. */
  cancelInput(): void {
    this.keys.clear();
    this.cancelCharge();
    this.publish();
  }

  private cancelCharge(): void {
    const m = this.match;
    if (m?.phase === 'charge') {
      m.power = 0;
      this.enter('aim');
    }
  }

  toggleMenu(open = !this.menuOpen): void {
    // The winner overlay already offers the menu's choices, and there is no match to pause yet while loading.
    if (open && (!this.match || this.match.phase === 'warmup' || this.match.phase === 'over')) return;
    if (open === this.menuOpen) return;
    if (open) this.cancelInput();
    this.menuOpen = open;
    this.emit({ type: 'pause', paused: open });
    this.publish();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.emit({ type: 'mute', muted });
    this.publish();
  }

  // --- Simulation ------------------------------------------------------------------------------

  tick(realDt: number): void {
    const dt = Math.min(realDt, 0.05);
    this.frameDt = 0;
    if (this.generation) this.generate();
    else if (this.match && !this.menuOpen && this.match.phase !== 'warmup') {
      this.frameDt = dt;
      this.step(this.match, dt);
    }
    this.publish();
  }

  private step(m: Match, dt: number): void {
    m.phaseTime += dt;
    switch (m.phase) {
      case 'flyover':
        if (m.phaseTime >= FLYOVER_SECONDS) this.beginTurn(m, 0);
        break;
      case 'aim':
        this.steer(m.tanks[0], dt);
        break;
      case 'charge':
        this.steer(m.tanks[0], dt);
        m.power = Math.min(1, m.power + dt / this.tuning.values.chargeSeconds);
        break;
      case 'think':
        this.think(m);
        break;
      case 'traverse':
        this.traverse(m, dt);
        break;
      case 'ai-charge':
        m.power = Math.min(m.aiAim!.power, m.power + dt / this.tuning.values.chargeSeconds);
        if (m.power >= m.aiAim!.power) this.fire(m, m.aiAim!);
        break;
      case 'flight':
        this.fly(m, dt);
        break;
      case 'resolve':
        if (m.phaseTime >= RESOLVE_SECONDS) this.beginTurn(m, otherSide(m.turn));
        break;
      case 'destroy':
        if (m.phaseTime >= DESTROY_SECONDS) {
          this.readout = null;
          this.enter('over');
        }
        break;
      default:
        break;
    }
  }

  private enter(phase: Phase): void {
    if (!this.match) return;
    this.match.phase = phase;
    this.match.phaseTime = 0;
  }

  private beginTurn(m: Match, side: Side): void {
    m.turn = side;
    m.power = 0;
    m.impact = null;
    m.shot = null;
    m.aiAim = null;
    this.readout = null;
    this.keys.clear();
    if (m.mode === 'play' && side === 0) {
      m.solver = null;
      this.enter('aim');
    } else {
      m.solver = solveAim(this.viewFor(m, side), AI_PROFILES[m.difficulty], m.memories[side], m.aiRng);
      m.aiMs = 0;
      this.enter('think');
    }
  }

  /** Deliberately narrow: an AI is handed positions and conditions, never the other side's aim or luck. */
  private viewFor(m: Match, side: Side): AiView {
    const { frame, site } = m.tanks[side];
    return {
      planet: m.planet,
      gravity: m.planet.gravity,
      muzzleSpeed: this.tuning.values.muzzleSpeed,
      self: { side, frame, site },
      enemyDir: m.tanks[otherSide(side)].dir,
    };
  }

  private steer(t: TankState, dt: number): void {
    if (this.keys.size === 0) return;
    this.keyTime += dt;
    // Taps nudge by fractions of a degree; holding ramps up to full speed.
    const ramp = 0.12 + 0.88 * clamp(this.keyTime / 0.9, 0, 1) ** 1.6;
    const { aimRate, elevationRate } = this.tuning.values;
    const turn = (this.keys.has('right') ? 1 : 0) - (this.keys.has('left') ? 1 : 0);
    const lift = (this.keys.has('up') ? 1 : 0) - (this.keys.has('down') ? 1 : 0);
    t.bearing = (t.bearing + turn * aimRate * ramp * dt + 360) % 360;
    t.elevation = clamp(t.elevation + lift * elevationRate * ramp * dt, ELEVATION_MIN, ELEVATION_MAX);
  }

  private think(m: Match): void {
    if (m.solver) {
      const start = this.now();
      do {
        const r = m.solver.next();
        if (r.done) {
          m.aiAim = { ...r.value, bearing: (r.value.bearing + 720) % 360 };
          m.solver = null;
          break;
        }
      } while (this.now() - start < SOLVE_BUDGET_MS);
      m.aiMs += this.now() - start;
      if (!m.solver) this.metrics.aiMs = m.aiMs;
    }
    if (m.aiAim && m.phaseTime >= AI_PROFILES[m.difficulty].thinkSeconds) this.enter('traverse');
  }

  private traverse(m: Match, dt: number): void {
    const t = m.tanks[m.turn];
    const aim = m.aiAim!;
    const db = wrapDeg(aim.bearing - t.bearing);
    const de = aim.elevation - t.elevation;
    const ease = (gap: number, rate: number): number => {
      const pace = Math.min(rate, 2 + Math.abs(gap) * 4) * dt;
      return clamp(gap, -pace, pace);
    };
    t.bearing = (t.bearing + ease(db, AI_TRAVERSE_RATE) + 360) % 360;
    t.elevation += ease(de, AI_ELEVATE_RATE);
    if (Math.abs(db) < 0.02 && Math.abs(de) < 0.02 && m.phaseTime > 0.5) {
      m.power = 0;
      this.enter('ai-charge');
    }
  }

  private fire(m: Match, aim: Aim): void {
    const v = this.tuning.values;
    const t = m.tanks[m.turn];
    const actual = applyVariance(aim, v.shotVariance, m.shotRng);
    const body = launch(t.site, t.frame, actual, v.muzzleSpeed);
    t.lastPower = aim.power;
    m.shots++;
    m.shot = {
      shooter: m.turn,
      body,
      maxDamage: v.maxDamage,
      blastRadius: v.blastRadius,
      craterRadius: v.craterRadius,
    };
    this.accumulator = 0;
    this.keys.clear();
    this.enter('flight');
    this.emit({
      type: 'fire',
      side: m.turn,
      origin: { ...body.p },
      direction: scale(body.v, 1 / len(body.v)),
    });
  }

  private fly(m: Match, dt: number): void {
    const shot = m.shot!;
    this.accumulator += dt * this.tuning.values.flightTimeScale;
    while (this.accumulator >= SIM_DT) {
      this.accumulator -= SIM_DT;
      const hit = advance(shot.body, m.env, shot.shooter);
      if (hit) {
        this.resolve(m, shot, hit);
        return;
      }
    }
  }

  private resolve(m: Match, shot: Shot, impact: Impact): void {
    m.impact = impact;
    m.shot = null;
    let carved = false;
    const damage: [number, number] = [0, 0];
    if (impact.kind !== 'lost') {
      if (impact.kind !== 'water') {
        const start = this.now();
        carved = m.planet.carve(impact.point, shot.craterRadius).removed;
        this.metrics.craterMs = this.now() - start;
      }
      // Water stops craters, not blast: a shot just short of the shore still hurts.
      for (const t of m.tanks) {
        const amount = Math.min(
          t.health,
          blastDamage(dist(impact.point, t.centre), shot.maxDamage, shot.blastRadius),
        );
        damage[t.side] = amount;
        t.health -= amount;
      }
    }
    if (m.mode === 'demo' || shot.shooter === 1) {
      observe(
        this.viewFor(m, shot.shooter),
        AI_PROFILES[m.difficulty],
        m.memories[shot.shooter],
        impact,
        m.aiRng,
      );
    }
    this.describe(m, shot, impact, damage);
    this.emit({ type: 'impact', impact, craterRadius: shot.craterRadius, carved });

    const foe = otherSide(shot.shooter);
    const dead = m.tanks[foe].health <= 0 ? foe : m.tanks[shot.shooter].health <= 0 ? shot.shooter : null;
    if (dead === null) {
      this.enter('resolve');
    } else {
      m.winner = otherSide(dead);
      this.enter('destroy');
      this.emit({ type: 'destroy', side: dead });
    }
  }

  private describe(m: Match, shot: Shot, impact: Impact, damage: readonly [number, number]): void {
    const names = sideNames(m.mode);
    const lines = m.tanks
      .filter((t) => damage[t.side] > 0)
      .map((t) => `${impact.side === t.side ? 'Direct hit. ' : ''}${names[t.side]} −${damage[t.side]}`);
    if (lines.length > 0) {
      const hurt = m.mode === 'play' && damage[0] > 0;
      this.say(lines.join('  '), hurt ? 'hurt' : 'hit');
    } else if (impact.kind === 'lost') {
      this.say('Shot lost to space', 'miss');
    } else {
      const gap = Math.round(dist(impact.point, m.tanks[otherSide(shot.shooter)].centre));
      this.say(`${impact.kind === 'water' ? 'Splash' : 'Miss'}, ${gap} m from target`, 'miss');
    }
  }

  private say(text: string, tone: Readout['tone']): void {
    this.readout = { id: (this.readout?.id ?? 0) + 1, text, tone };
  }

  /** The player's preview. Null whenever nobody is aiming by hand. */
  guide(): Vec3[] | null {
    const m = this.match;
    if (!m || m.mode !== 'play' || m.turn !== 0 || (m.phase !== 'aim' && m.phase !== 'charge')) return null;
    const t = m.tanks[0];
    const power = m.phase === 'charge' ? m.power : t.lastPower;
    const { muzzleSpeed, guideFraction } = this.tuning.values;
    const body = launch(t.site, t.frame, { bearing: t.bearing, elevation: t.elevation, power }, muzzleSpeed);
    return guidePath(body, m.env, 0, guideFraction);
  }

  // --- Observation -----------------------------------------------------------------------------

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getUi = (): UiState => this.ui;

  on(fn: (e: GameEvent) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  private emit(e: GameEvent): void {
    for (const fn of this.eventListeners) fn(e);
  }

  private publish(): void {
    const next = this.buildUi();
    const prev = this.ui;
    const same = (Object.keys(next) as (keyof UiState)[]).every((k) =>
      k === 'health'
        ? next.health[0] === prev.health[0] && next.health[1] === prev.health[1]
        : next[k] === prev[k],
    );
    if (same) return;
    this.ui = next;
    for (const fn of this.listeners) fn();
  }

  private buildUi(): UiState {
    const m = this.match;
    const t = m?.tanks[m.turn];
    let wind = 0;
    let windRelative = 0;
    if (m && t) {
      const w = m.planet.windAt(t.site);
      wind = Math.round(len(w) * WIND_DISPLAY);
      const flat = add(
        scale(t.frame.north, dot(w, t.frame.north)),
        scale(t.frame.east, dot(w, t.frame.east)),
      );
      windRelative = Math.round(wrapDeg(bearingTo(t.frame, flat) - t.bearing));
    }
    return {
      loading: !m || m.phase === 'warmup',
      progress: m ? (m.phase === 'warmup' ? 0.95 : 1) : (this.generation?.at.progress ?? 0),
      stage: m ? 'Lighting the sun' : (this.generation?.at.stage ?? ''),
      matchId: m?.id ?? 0,
      mode: this.mode,
      preset: this.preset,
      difficulty: this.difficulty,
      phase: m?.phase ?? 'warmup',
      turn: m?.turn ?? 0,
      health: m ? [m.tanks[0].health, m.tanks[1].health] : [0, 0],
      maxHealth: this.tuning.values.maxHealth,
      bearing: Math.round((t?.bearing ?? 0) * 10) / 10,
      elevation: Math.round((t?.elevation ?? 0) * 10) / 10,
      power: Math.round((m?.power ?? 0) * 200) / 200,
      lastPower: t?.lastPower ?? 0,
      wind,
      windRelative,
      readout: this.readout,
      winner: m?.winner ?? null,
      menuOpen: this.menuOpen,
      muted: this.muted,
      radius: Math.round(m?.planet.radius ?? 0),
      gravity: Math.round((m?.planet.gravity ?? 0) * 10) / 10,
      seed: m?.seed ?? this.generation?.seed ?? '',
    };
  }
}
