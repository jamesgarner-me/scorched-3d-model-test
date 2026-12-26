import {
  emptyMemory,
  planShot,
  rememberShot,
  type AiMemory,
  type AiPlan,
} from '../sim/ai'
import { audio } from '../sim/audio'
import { applyDamage, blastDamage } from '../sim/damage'
import {
  applyCrater,
  generatePlanet,
  placeTanks,
  refreshTankPositions,
} from '../sim/planet'
import { advanceShot, createShot, guidePath } from '../sim/physics'
import { Rng } from '../sim/rng'
import { tuning } from '../sim/tuning'
import type {
  DamageReadout,
  Difficulty,
  Impact,
  MatchMode,
  PerfStats,
  Phase,
  Planet,
  PresetId,
  Shot,
  Tank,
  TankId,
} from '../sim/types'
import { clamp } from '../sim/vec'

export type SessionSnapshot = {
  matchId: number
  phase: Phase
  mode: MatchMode
  preset: PresetId
  difficulty: Difficulty
  seed: number
  loadProgress: number
  loadLabel: string
  planet: Planet | null
  blue: Tank | null
  red: Tank | null
  current: TankId
  shot: Shot | null
  guide: { x: number; y: number; z: number }[]
  power: number
  charging: boolean
  paused: boolean
  soundOn: boolean
  damage: DamageReadout | null
  winner: TankId | null
  impact: Impact | null
  flyoverT: number
  resolveT: number
  shake: number
  explosion: { x: number; y: number; z: number; water: boolean; big: boolean } | null
  menuOpen: boolean
  perf: PerfStats
  status: string
}

type Listener = () => void

function readModeFromUrl(): MatchMode {
  const params = new URLSearchParams(window.location.search)
  return params.get('mode') === 'demo' ? 'demo' : 'player'
}

export function writeModeToUrl(mode: MatchMode): void {
  const url = new URL(window.location.href)
  if (mode === 'demo') url.searchParams.set('mode', 'demo')
  else url.searchParams.delete('mode')
  const next = `${url.pathname}${url.search}${url.hash}`
  window.history.replaceState(window.history.state, '', next)
}

export class GameSession {
  matchId = 0
  phase: Phase = 'boot'
  mode: MatchMode = 'player'
  preset: PresetId = 'earth'
  difficulty: Difficulty = 'medium'
  seed = 1
  loadProgress = 0
  loadLabel = 'Idle'
  planet: Planet | null = null
  blue: Tank | null = null
  red: Tank | null = null
  current: TankId = 'blue'
  shot: Shot | null = null
  guide: { x: number; y: number; z: number }[] = []
  power = 0
  charging = false
  paused = false
  soundOn = true
  damage: DamageReadout | null = null
  winner: TankId | null = null
  impact: Impact | null = null
  flyoverT = 0
  resolveT = 0
  shake = 0
  explosion: SessionSnapshot['explosion'] = null
  menuOpen = false
  status = 'Ready'
  perf: PerfStats = {
    fps: 0,
    frameMs: 0,
    generationMs: 0,
    aiSolveMs: 0,
    craterUpdateMs: 0,
  }

  private listeners = new Set<Listener>()
  private cached: SessionSnapshot | null = null
  private keys = new Set<string>()
  private rng = new Rng(1)
  private memories: Record<TankId, AiMemory> = {
    blue: emptyMemory(),
    red: emptyMemory(),
  }
  private aiPlan: AiPlan | null = null
  private aiWait = 0
  private flightSound = 0
  private genToken = 0
  private fpsAccum = 0
  private fpsFrames = 0
  private started = false

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  snapshot(): SessionSnapshot {
    if (!this.cached) this.cached = this.buildSnapshot()
    return this.cached
  }

  private buildSnapshot(): SessionSnapshot {
    return {
      matchId: this.matchId,
      phase: this.phase,
      mode: this.mode,
      preset: this.preset,
      difficulty: this.difficulty,
      seed: this.seed,
      loadProgress: this.loadProgress,
      loadLabel: this.loadLabel,
      planet: this.planet,
      blue: this.blue ? { ...this.blue } : null,
      red: this.red ? { ...this.red } : null,
      current: this.current,
      shot: this.shot
        ? { ...this.shot, position: { ...this.shot.position }, trail: this.shot.trail }
        : null,
      guide: this.guide,
      power: this.power,
      charging: this.charging,
      paused: this.paused,
      soundOn: this.soundOn,
      damage: this.damage,
      winner: this.winner,
      impact: this.impact,
      flyoverT: this.flyoverT,
      resolveT: this.resolveT,
      shake: this.shake,
      explosion: this.explosion,
      menuOpen: this.menuOpen,
      perf: { ...this.perf },
      status: this.status,
    }
  }

  private emit(): void {
    this.cached = this.buildSnapshot()
    for (const fn of this.listeners) fn()
  }

  boot(): void {
    if (this.started) return
    this.started = true
    this.mode = readModeFromUrl()
    this.phase = 'boot'
    this.status = this.mode === 'demo' ? 'Demo ready' : 'Choose a world'
    this.emit()
    if (this.mode === 'demo') this.startMatch('demo', this.preset, this.difficulty)
  }

  startMatch(
    mode: MatchMode,
    preset: PresetId = this.preset,
    difficulty: Difficulty = this.difficulty,
    seed?: number,
  ): void {
    this.genToken += 1
    const token = this.genToken
    this.matchId += 1
    this.mode = mode
    this.preset = preset
    this.difficulty = difficulty
    this.seed = seed ?? (Math.random() * 0xffffffff) >>> 0
    this.phase = 'loading'
    this.loadProgress = 0
    this.loadLabel = 'Generating planet'
    this.planet = null
    this.blue = null
    this.red = null
    this.current = 'blue'
    this.shot = null
    this.guide = []
    this.power = 0
    this.charging = false
    this.damage = null
    this.winner = null
    this.impact = null
    this.flyoverT = 0
    this.resolveT = 0
    this.shake = 0
    this.explosion = null
    this.menuOpen = false
    this.aiPlan = null
    this.aiWait = 0
    this.memories = { blue: emptyMemory(), red: emptyMemory() }
    this.keys.clear()
    this.status = mode === 'demo' ? 'Demo: generating' : 'Generating planet'
    writeModeToUrl(mode)
    this.emit()
    void this.generate(token)
  }

  private async generate(token: number): Promise<void> {
    const t0 = performance.now()
    const steps = 8
    for (let i = 0; i < steps; i += 1) {
      if (token !== this.genToken) return
      this.loadProgress = (i + 1) / (steps + 2)
      this.loadLabel = i < 4 ? 'Raising terrain' : 'Carving climate'
      this.emit()
      await wait(40)
    }
    if (token !== this.genToken) return
    const planet = generatePlanet(this.seed, this.preset, (t, label) => {
      this.loadProgress = 0.55 + t * 0.3
      this.loadLabel = label
    })
    const tanks = placeTanks(planet, this.seed)
    if (this.mode === 'player') {
      tanks.blue.name = 'You'
      tanks.red.name = 'AI'
    } else {
      tanks.blue.name = 'Blue'
      tanks.red.name = 'Red'
    }
    this.planet = planet
    this.blue = tanks.blue
    this.red = tanks.red
    this.rng = new Rng(this.seed ^ 0x51f2)
    this.perf.generationMs = performance.now() - t0
    this.loadProgress = 1
    this.loadLabel = 'Ready'
    this.phase = 'flyover'
    this.flyoverT = 0
    this.status = this.mode === 'demo' ? 'Demo flyover' : 'Flyover'
    this.refreshGuide()
    this.emit()
  }

  setPreset(preset: PresetId): void {
    this.preset = preset
    this.emit()
  }

  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty
    this.emit()
  }

  setSeed(seed: number): void {
    this.seed = seed >>> 0
    this.emit()
  }

  togglePause(): void {
    this.paused = !this.paused
    this.emit()
  }

  toggleSound(): void {
    this.soundOn = !this.soundOn
    audio.setEnabled(this.soundOn)
    this.emit()
  }

  openMenu(): void {
    if (this.phase === 'boot' || this.phase === 'loading') return
    this.menuOpen = true
    this.charging = false
    this.power = 0
    this.emit()
  }

  closeMenu(): void {
    this.menuOpen = false
    this.emit()
  }

  keyDown(code: string): void {
    this.keys.add(code)
    if (code === 'Escape') {
      if (this.menuOpen) this.closeMenu()
      else this.openMenu()
    }
    if (code === 'KeyP') this.togglePause()
  }

  keyUp(code: string): void {
    this.keys.delete(code)
    if (code === 'Space' && this.charging && this.canHumanAim()) {
      this.fire(this.power || 0.05)
    }
  }

  private canHumanAim(): boolean {
    return (
      this.mode === 'player' &&
      this.current === 'blue' &&
      (this.phase === 'aiming' || this.phase === 'charging') &&
      !this.paused &&
      !this.menuOpen
    )
  }

  private tank(id: TankId): Tank {
    return id === 'blue' ? this.blue! : this.red!
  }

  private other(id: TankId): Tank {
    return id === 'blue' ? this.red! : this.blue!
  }

  private tanks(): Tank[] {
    return [this.blue!, this.red!]
  }

  private refreshGuide(): void {
    if (!this.planet || !this.blue || !this.red) {
      this.guide = []
      return
    }
    if (
      this.phase !== 'aiming' &&
      this.phase !== 'charging' &&
      this.phase !== 'aiThinking'
    ) {
      this.guide = []
      return
    }
    const actor = this.tank(this.current)
    const power =
      this.phase === 'charging'
        ? Math.max(this.power, 0.05)
        : actor.lastPower || tuning.get('defaultPower')
    this.guide = guidePath(this.planet, actor, power, this.tanks())
  }

  private fire(power: number): void {
    if (!this.planet || !this.blue || !this.red) return
    const actor = this.tank(this.current)
    actor.lastPower = power
    this.shot = createShot(actor, power, this.rng)
    this.charging = false
    this.power = 0
    this.phase = 'flying'
    this.guide = []
    this.damage = null
    this.status = `${actor.name} fired`
    audio.fire()
    this.emit()
  }

  private beginTurn(): void {
    if (!this.blue || !this.red) return
    if (!this.blue.alive || !this.red.alive) {
      this.finish()
      return
    }
    const humanTurn = this.mode === 'player' && this.current === 'blue'
    if (humanTurn) {
      this.phase = 'aiming'
      this.status = 'Your turn'
      this.refreshGuide()
    } else {
      this.phase = 'aiThinking'
      this.status =
        this.mode === 'demo' ? `${this.tank(this.current).name} aiming` : 'AI thinking'
      this.aiWait = 0.7
      this.aiPlan = null
      this.refreshGuide()
    }
    this.emit()
  }

  private finish(): void {
    this.phase = 'ended'
    this.winner = this.blue?.alive ? 'blue' : this.red?.alive ? 'red' : this.current
    this.status =
      this.mode === 'demo'
        ? `${this.tank(this.winner).name} wins the demo`
        : this.winner === 'blue'
          ? 'You win'
          : 'AI wins'
    this.menuOpen = false
    this.emit()
  }

  private resolveImpact(inWater: boolean): void {
    if (!this.planet || !this.blue || !this.red || !this.shot) return
    const impactPos = { ...this.shot.position }
    const dir = {
      x: impactPos.x,
      y: impactPos.y,
      z: impactPos.z,
    }
    const dmgBlue = blastDamage(impactPos, this.blue)
    const dmgRed = blastDamage(impactPos, this.red)
    applyDamage(this.blue, dmgBlue)
    applyDamage(this.red, dmgRed)
    const crater = applyCrater(this.planet, dir, this.tanks())
    this.perf.craterUpdateMs = crater.ms
    refreshTankPositions(this.planet, this.tanks())
    this.impact = {
      position: impactPos,
      dir,
      inWater,
      damageBlue: dmgBlue,
      damageRed: dmgRed,
      cratered: crater.cratered,
    }
    const parts: string[] = []
    if (dmgBlue > 0.5) parts.push(`${this.blue.name} -${dmgBlue.toFixed(0)}`)
    if (dmgRed > 0.5) parts.push(`${this.red.name} -${dmgRed.toFixed(0)}`)
    if (parts.length === 0) parts.push(inWater ? 'Splash, no damage' : 'Miss')
    this.damage = { blue: dmgBlue, red: dmgRed, text: parts.join('  ') }
    const destroyed = !this.blue.alive || !this.red.alive
    this.explosion = {
      x: impactPos.x,
      y: impactPos.y,
      z: impactPos.z,
      water: inWater,
      big: destroyed,
    }
    this.shake = destroyed ? 1 : 0.35
    if (destroyed) audio.destruction()
    else if (dmgBlue + dmgRed > 0.5) audio.explosion()
    else audio.impact(inWater)
    const owner = this.shot.owner
    if (this.mode === 'demo' || owner === 'red' || this.mode === 'player') {
      rememberShot(
        this.memories[owner],
        {
          bearing: this.tank(owner).bearing,
          elevation: this.tank(owner).elevation,
          power: this.tank(owner).lastPower,
        },
        impactPos,
      )
    }
    this.shot = null
    this.phase = 'resolving'
    this.resolveT = destroyed ? 2.4 : 1.35
    this.status = this.damage.text
    this.emit()
  }

  tick(dt: number): void {
    this.fpsAccum += dt
    this.fpsFrames += 1
    if (this.fpsAccum >= 0.4) {
      this.perf.fps = this.fpsFrames / this.fpsAccum
      this.perf.frameMs = (this.fpsAccum / this.fpsFrames) * 1000
      this.fpsAccum = 0
      this.fpsFrames = 0
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.6)
    if (this.paused || this.menuOpen) {
      this.emit()
      return
    }
    if (this.phase === 'flyover') {
      this.flyoverT += dt
      if (this.flyoverT >= 4.2) this.beginTurn()
      else this.emit()
      return
    }
    if (this.phase === 'aiming' || this.phase === 'charging') {
      if (this.canHumanAim() && this.blue) {
        const speed = tuning.get('aimSpeed') * dt
        if (this.keys.has('ArrowLeft'))
          this.blue.bearing = (this.blue.bearing - speed + 360) % 360
        if (this.keys.has('ArrowRight'))
          this.blue.bearing = (this.blue.bearing + speed) % 360
        if (this.keys.has('ArrowUp'))
          this.blue.elevation = clamp(this.blue.elevation + speed, 8, 82)
        if (this.keys.has('ArrowDown'))
          this.blue.elevation = clamp(this.blue.elevation - speed, 8, 82)
        if (this.keys.has('Space')) {
          this.phase = 'charging'
          this.charging = true
          this.power = clamp(this.power + dt / tuning.get('chargeSeconds'), 0, 1)
        }
        this.refreshGuide()
      }
      this.emit()
      return
    }
    if (this.phase === 'aiThinking' && this.planet && this.blue && this.red) {
      this.aiWait -= dt
      if (!this.aiPlan && this.aiWait <= 0.35) {
        const t0 = performance.now()
        const shooter = this.tank(this.current)
        const target = this.other(this.current)
        this.aiPlan = planShot(
          this.planet,
          shooter,
          target,
          this.tanks(),
          this.difficulty,
          this.memories[this.current],
          this.rng,
        )
        this.perf.aiSolveMs = performance.now() - t0
        shooter.bearing = this.aiPlan.bearing
        shooter.elevation = this.aiPlan.elevation
        this.refreshGuide()
      }
      if (this.aiPlan && this.aiWait <= 0) {
        this.fire(this.aiPlan.power)
        this.aiPlan = null
      } else {
        this.emit()
      }
      return
    }
    if (this.phase === 'flying' && this.planet && this.shot) {
      this.flightSound += dt
      if (this.flightSound > 0.18) {
        audio.flight()
        this.flightSound = 0
      }
      const result = advanceShot(this.planet, this.shot, dt, this.tanks())
      if (result.done) this.resolveImpact(result.inWater)
      else this.emit()
      return
    }
    if (this.phase === 'resolving') {
      this.resolveT -= dt
      if (this.resolveT <= 0) {
        this.explosion = null
        if (!this.blue?.alive || !this.red?.alive) this.finish()
        else {
          this.current = this.current === 'blue' ? 'red' : 'blue'
          this.beginTurn()
        }
      } else this.emit()
    }
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

export const session = new GameSession()
