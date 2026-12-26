import type { Difficulty } from '../sim/ai';
import { generateWorld } from '../sim/generate';
import { Match, type MatchEvent } from '../sim/match';
import type { Preset } from '../sim/planet';
import { randomSeed } from '../sim/rng';
import { TuningRegistry } from '../sim/tuning';
import { Sfx } from './Sfx';

export type Screen = 'menu' | 'loading' | 'match';
export interface Settings { preset: Preset; difficulty: Difficulty }

export const FLYOVER_TIME = 5.2;
/** Avoids a one-frame flash of the loading screen on fast machines. */
const MIN_LOADING_MS = 1200;

const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

/** Owns the current match and everything around it: menus, loading, pause, sound. */
export class Game {
  readonly tuning = new TuningRegistry();
  readonly sfx = new Sfx();
  readonly settings: Settings = { preset: 'earth', difficulty: 'medium' };
  screen: Screen = 'menu';
  match: Match | null = null;
  matchId = 0;
  seed = 0;
  progress = 0;
  paused = false;
  introTime = 0;
  /** Frames drawn since the planet's meshes were mounted. */
  sceneFrames = 0;
  /** Written by the camera each frame, read by the HUD. */
  readonly view = { windAngle: 0, windSpeed: 0 };
  metrics = { fps: 0, frameMs: 0, generationMs: 0, aiSolveMs: 0, craterMs: 0 };

  private version = 0;
  private subs = new Set<() => void>();
  private eventSubs = new Set<(e: MatchEvent) => void>();
  private loadToken = 0;

  constructor(readonly demo: boolean) {}

  // --- React glue: a version number bumped on discrete changes only ---
  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
  getVersion = (): number => this.version;
  notify = (): void => {
    this.version++;
    for (const s of this.subs) s();
  };
  onEvent(fn: (e: MatchEvent) => void): () => void {
    this.eventSubs.add(fn);
    return () => this.eventSubs.delete(fn);
  }

  /** Generate a planet and start a match on it. A new seed is drawn unless one is given. */
  async newMatch(opts: Partial<Settings> & { seed?: number } = {}): Promise<void> {
    const token = ++this.loadToken;
    if (opts.preset) this.settings.preset = opts.preset;
    if (opts.difficulty) this.settings.difficulty = opts.difficulty;
    this.seed = opts.seed ?? randomSeed();
    if (this.demo && !opts.preset && opts.seed === undefined) this.settings.preset = this.seed % 2 ? 'mars' : 'earth';
    const { preset, difficulty } = this.settings;
    this.screen = 'loading';
    this.progress = 0;
    this.paused = false;
    this.match = null;
    this.sfx.stopFlight();
    this.notify();

    // Let the loading screen paint before the heavy work starts.
    await new Promise((r) => setTimeout(r, 60));
    const started = performance.now();
    const gen = generateWorld(preset, this.seed, this.tuning);
    let slice = performance.now();
    let step = gen.next();
    while (!step.done) {
      if (performance.now() - slice > 12) {
        this.progress = step.value * 0.9;
        await nextTask();
        if (token !== this.loadToken) return;
        slice = performance.now();
      }
      step = gen.next();
    }
    this.metrics.generationMs = performance.now() - started;
    const wait = MIN_LOADING_MS - this.metrics.generationMs;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (token !== this.loadToken) return;

    const match = new Match({
      world: step.value,
      seed: this.seed,
      difficulty,
      controllers: [this.demo ? 'ai' : 'human', 'ai'],
      tuning: this.tuning,
    });
    match.on((e) => this.handleEvent(e));
    this.match = match;
    this.matchId++;
    this.introTime = 0;
    this.sceneFrames = 0;
    this.progress = 0.95;
    // Still on the loading screen: `tick` reveals the scene once it has rendered.
    this.notify();
  }

  private handleEvent(e: MatchEvent): void {
    this.sfx.play(e);
    if (e.type === 'impact') this.metrics.craterMs = e.report.craterMs;
    if (e.type === 'fire') this.metrics.aiSolveMs = this.match!.aiSolveMs;
    for (const s of this.eventSubs) s(e);
    this.notify();
  }

  /** Advance the game clock. Nothing else in the match may use real time. */
  tick(realDt: number): void {
    const m = this.match;
    this.metrics.frameMs += (realDt * 1000 - this.metrics.frameMs) * 0.05;
    this.metrics.fps = 1000 / Math.max(this.metrics.frameMs, 0.01);
    if (!m) return;
    if (this.screen === 'loading') {
      if (++this.sceneFrames >= 4) {
        this.progress = 1;
        this.screen = 'match';
        this.notify();
      }
      return;
    }
    if (this.paused) return;
    const dt = this.gameDt(realDt);
    if (m.phase === 'intro') {
      this.introTime += dt;
      if (this.introTime >= FLYOVER_TIME) m.begin();
      return;
    }
    const phase = m.phase;
    m.update(dt);
    if (m.phase !== phase) this.notify();
    this.sfx.flight(m);
  }

  gameDt(realDt: number): number {
    return this.paused ? 0 : Math.min(realDt, 0.05) * this.tuning.get('timeScale');
  }

  setPaused(p: boolean): void {
    if (this.screen !== 'match' || !this.match || this.match.phase === 'over' || p === this.paused) return;
    this.paused = p;
    if (p) {
      this.releaseInputs();
      this.sfx.stopFlight();
    }
    this.notify();
  }

  toggleMute(): void {
    this.sfx.setMuted(!this.sfx.muted);
    this.notify();
  }

  /** Drop held keys and abandon a charge; used on pause and when focus is lost. */
  releaseInputs(): void {
    const m = this.match;
    if (!m) return;
    m.input.left = m.input.right = m.input.up = m.input.down = false;
    m.cancelCharge();
    this.notify();
  }

  /** Name for a tank: by side in a demo, by role in a normal match. */
  tankName(id: number): string {
    if (this.demo) return id === 0 ? 'Blue' : 'Red';
    return id === 0 ? 'You' : 'AI';
  }
}
