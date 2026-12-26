/**
 * Match orchestration: the turn state machine, firing, impact resolution,
 * wind, AI turns, mode switching and URL sync. The React layer only renders
 * state; all game flow lives here and is driven by tick(delta) each frame.
 */
import { generatePlanet, aimDirection, bearingToward, carveCrater } from '../game/planet'
import { tuning } from '../game/tuning'
import {
  SimWorld,
  makeShotState,
  stepShot,
  muzzlePosition,
  speedForPower,
} from '../game/physics'
import { applyBlast } from '../game/blast'
import { aiSolve, updateMemory } from '../game/ai'
import { Rng, randomSeed } from '../game/rng'
import { v3, scale, norm, dist, RAD, DEG } from '../game/vec3'
import { sound } from '../audio/sound'
import { getState, useStore, tankFromPlacement } from '../state/store'
import type { Mode, Side, TankState } from '../state/store'
import { runtime, resetRuntime } from '../state/runtime'
import type { RuntimeShot } from '../state/runtime'

const FLYOVER_DUR = 4.6
const TANK_RADIUS = 1.9
const TRAIL_MAX = 4096

/* ------------------------------------------------------------------ */
/* URL / mode                                                          */
/* ------------------------------------------------------------------ */

export function readModeFromUrl(): Mode {
  try {
    return new URLSearchParams(window.location.search).get('mode') === 'demo' ? 'demo' : 'play'
  } catch {
    return 'play'
  }
}

function syncUrl(mode: Mode): void {
  try {
    const url = new URL(window.location.href)
    if (mode === 'demo') url.searchParams.set('mode', 'demo')
    else url.searchParams.delete('mode')
    window.history.replaceState(null, '', url.toString())
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Match lifecycle                                                     */
/* ------------------------------------------------------------------ */

export interface InitOpts {
  mode?: Mode
  seed?: number
  presetId?: 'earth' | 'mars'
}

export async function initMatch(opts: InitOpts = {}): Promise<void> {
  const matchId = runtime.matchId + 1
  runtime.matchId = matchId
  resetRuntime()
  const s = getState()
  const mode = opts.mode ?? s.mode
  if (mode !== s.mode) {
    useStore.setState({ mode })
    syncUrl(mode)
  }

  const seed = opts.seed ?? randomSeed()
  const pickRng = new Rng(seed ^ 0x775511)
  const presetId =
    opts.presetId ?? (s.nextPreset === 'random' ? (pickRng.chance(0.55) ? 'earth' : 'mars') : s.nextPreset)
  const rMin = tuning.get(presetId === 'earth' ? 'radiusMinEarth' : 'radiusMinMars')
  const rMax = tuning.get(presetId === 'earth' ? 'radiusMaxEarth' : 'radiusMaxMars')
  const radius = rMin + pickRng.next() * Math.max(0.01, rMax - rMin)

  useStore.setState({
    phase: 'loading',
    loading: { progress: 0, label: 'Seeding the world…' },
    matchId,
    seed,
    presetId,
    winner: null,
    readout: null,
    paused: false,
    power: 0,
    charging: false,
    shotsFired: 0,
    hintVisible: false,
    turn: 'blue',
  })
  runtime.matchRng = (() => {
    const r = new Rng(seed ^ 0x51ab33)
    return () => r.next()
  })()
  // The AI error draws come from a separate stream so they never correlate
  // with the player's variance draws.
  runtime.aiRng = new Rng(seed ^ 0x2f9e771)
  console.info(`[Planetary Artillery] new match: seed=${seed} preset=${presetId} radius=${radius.toFixed(1)} mode=${mode}`)

  const t0 = performance.now()
  const planet = await generatePlanet(
    { seed, presetId, radius },
    (progress, label) => {
      if (runtime.matchId !== matchId) return
      useStore.setState({ loading: { progress, label } })
    },
  )
  if (runtime.matchId !== matchId) return

  runtime.planet = planet
  const hp = Math.round(tuning.get('hp'))
  const names: Record<Mode, Record<Side, string>> = {
    play: { blue: 'You', red: 'Red AI' },
    demo: { blue: 'Blue', red: 'Red' },
  }
  const tanks: Record<Side, TankState> = {
    blue: tankFromPlacement('blue', planet.placements.blue, names[mode].blue, hp),
    red: tankFromPlacement('red', planet.placements.red, names[mode].red, hp),
  }
  const aim = {
    bearing: bearingToward(tanks.blue.basis, tanks.red.pos),
    elevation: (45 * Math.PI) / 180,
  }
  useStore.setState({
    tanks,
    aim,
    planetVersion: matchId * 1e6,
    phase: 'flyover',
    metrics: { ...getState().metrics, genMs: performance.now() - t0 },
  })
  runtime.flyover = { t: 0, skipped: false }
  rollWind()
}

export function skipFlyover(): void {
  if (getState().phase === 'flyover') runtime.flyover.skipped = true
}

export function toggleMenu(): void {
  const s = getState()
  if (s.phase === 'boot' || s.phase === 'loading') return
  sound.ui()
  useStore.setState({ paused: !s.paused })
}

export function closeMenu(): void {
  if (getState().paused) useStore.setState({ paused: false })
}

/** Start a fresh match in the given mode (or the current one). */
export function newMatch(mode?: Mode): void {
  sound.ui()
  void initMatch(mode ? { mode } : {})
}

/* ------------------------------------------------------------------ */
/* World construction                                                  */
/* ------------------------------------------------------------------ */

export function makeWorld(): SimWorld {
  const s = getState()
  const planet = runtime.planet!
  return {
    planet,
    gravity: s.presetId === 'earth' ? tuning.get('gravityEarth') : tuning.get('gravityMars'),
    wind: s.wind,
    tanks: [
      { pos: s.tanks.blue.pos, radius: TANK_RADIUS, index: 0 },
      { pos: s.tanks.red.pos, radius: TANK_RADIUS, index: 1 },
    ],
    dt: 1 / tuning.get('simDt'),
    maxTime: tuning.get('maxFlightTime'),
    escapeFactor: tuning.get('escapeFactor'),
  }
}

/**
 * Effective speed bounds for the current planet. The maximum is clamped to
 * 82% of the surface escape velocity: every power level stays on a closed
 * arc that lands within the flight-time budget (with variance headroom),
 * while still allowing dramatic wrap-around-the-world shots.
 */
export function speedBounds(): { min: number; max: number } {
  const s = getState()
  const gravity = s.presetId === 'earth' ? tuning.get('gravityEarth') : tuning.get('gravityMars')
  const radius = runtime.planet?.radius ?? 60
  const escape = Math.sqrt(2 * gravity * radius)
  return {
    min: tuning.get('speedMin'),
    max: Math.min(tuning.get('speedMax'), escape * 0.82),
  }
}

function rollWind(): void {
  const s = getState()
  const max = tuning.get(s.presetId === 'earth' ? 'windMaxEarth' : 'windMaxMars')
  const r = runtime.matchRng!
  const strength = Math.pow(r(), 1.4) * max
  const angle = r() * Math.PI * 2
  useStore.setState({ wind: v3(Math.cos(angle) * strength, 0, Math.sin(angle) * strength), windStrength: strength })
}

/* ------------------------------------------------------------------ */
/* Firing                                                              */
/* ------------------------------------------------------------------ */

export function playerActive(): boolean {
  const s = getState()
  return s.mode === 'play' && s.turn === 'blue' && !s.paused
}

export function startCharge(): void {
  const s = getState()
  if (!playerActive() || s.phase !== 'aiming') return
  runtime.chargeDir = 1
  useStore.setState({ phase: 'charging', power: 0, charging: true })
  sound.charge()
}

export function releaseCharge(): void {
  const s = getState()
  if (!playerActive() || s.phase !== 'charging') return
  fireShot('blue', s.aim.bearing, s.aim.elevation, s.power)
}

export function fireShot(side: Side, bearing: number, elevation: number, power: number): void {
  const s = getState()
  const tank = s.tanks[side]
  if (!tank.alive || !runtime.planet) return

  // Inherent shot variance — the same small spread applies to AI and player.
  const r = runtime.matchRng!
  bearing += (r() * 2 - 1) * tuning.get('varianceBearingDeg') * RAD
  elevation += (r() * 2 - 1) * tuning.get('varianceElevationDeg') * RAD
  const bounds = speedBounds()
  const speed = speedForPower(power, bounds.min, bounds.max) * (1 + (r() * 2 - 1) * tuning.get('variancePower'))

  const dir = aimDirection(tank.basis, bearing, elevation)
  let origin = muzzlePosition(tank.pos, tank.basis.up, dir)
  // Never start inside terrain.
  const surface = runtime.planet.surfaceRadiusAt(origin.x, origin.y, origin.z)
  const oLen = Math.sqrt(origin.x * origin.x + origin.y * origin.y + origin.z * origin.z)
  if (oLen < surface + 0.05) {
    origin = scale(norm(origin), surface + 0.06)
  }

  const world = makeWorld()
  const shot: RuntimeShot = {
    state: makeShotState({ origin, dir, speed }),
    world,
    acc: 0,
    trail: new Float32Array(TRAIL_MAX * 3),
    trailCount: 0,
    shooter: side,
    power,
    speed,
  }
  runtime.shot = shot
  runtime.followUntil = 0

  const tanks = { ...s.tanks }
  tanks[side] = { ...tank, lastPower: power }
  useStore.setState({
    phase: 'flight',
    power,
    charging: false,
    shotsFired: s.shotsFired + 1,
    hintVisible: false,
    tanks,
  })
  sound.fire(power)
  sound.whooshStart()
  runtime.effects.push({ kind: 'muzzle', pos: origin, up: tank.basis.up, scale: 0.5 + power / 100 })
}

/* ------------------------------------------------------------------ */
/* Impact resolution                                                   */
/* ------------------------------------------------------------------ */

function resolveImpact(shot: RuntimeShot): void {
  const s = getState()
  const planet = runtime.planet!
  const state = shot.state
  const shooterSide = shot.shooter
  const targetSide: Side = shooterSide === 'blue' ? 'red' : 'blue'
  const shooter = s.tanks[shooterSide]
  const target = s.tanks[targetSide]

  sound.whooshStop()

  if (!state.impact) {
    // Fizzled away into space.
    runtime.effects.push({ kind: 'airburst', pos: v3(state.x, state.y, state.z), up: norm(v3(state.x, state.y, state.z)), scale: 0.6 })
    s.setReadout('The shot drifted off into space…', 'miss')
    runtime.shot = null
    nextTurn()
    return
  }

  const impact = state.impact
  const up = norm(impact.point)

  // Blast damage — water splashes but still damages shoreline tanks.
  const blast = applyBlast(
    impact.point,
    [s.tanks.blue, s.tanks.red],
    impact.tankIndex,
    tuning.get('maxDamage'),
    tuning.get('blastRadius'),
    tuning.get('damageFalloffExp'),
  )
  const damageToTarget = blast.damages[targetSide === 'blue' ? 0 : 1]
  const damageToShooter = blast.damages[shooterSide === 'blue' ? 0 : 1]

  if (impact.inWater) {
    runtime.effects.push({ kind: 'splash', pos: impact.point, up, scale: 1 })
    sound.splash()
    sound.impact()
  } else {
    const carve = carveCrater(
      planet,
      up,
      tuning.get('craterRadius'),
      tuning.get('craterDepth'),
      [norm(s.tanks.blue.pos), norm(s.tanks.red.pos)],
    )
    runtime.lastCrater = { changed: carve.changed }
    useStore.setState({ planetVersion: runtime.matchId * 1e6 + planet.version })
    useStore.setState({ metrics: { ...getState().metrics, craterMs: carve.ms } })
    runtime.effects.push({
      kind: 'explosion',
      pos: impact.point,
      up,
      scale: 0.8 + (damageToTarget + damageToShooter) / tuning.get('maxDamage') * 0.8,
    })
    sound.explosion(0.9 + (damageToTarget > 0 ? 0.4 : 0))
  }

  // Apply damage.
  const tanks = { ...s.tanks }
  const applyDamage = (side: Side, dmg: number): boolean => {
    const t = tanks[side]
    if (!t.alive || dmg <= 0) return false
    const hp = Math.max(0, t.hp - dmg)
    tanks[side] = { ...t, hp, alive: hp > 0 }
    return hp <= 0
  }
  const targetDied = applyDamage(targetSide, damageToTarget)
  const shooterDied = applyDamage(shooterSide, damageToShooter)

  // Concise damage readout.
  const targetName = target.name
  if (damageToTarget >= tuning.get('maxDamage') * 0.85) {
    s.setReadout(`Direct hit — ${targetName} takes ${damageToTarget} damage!`, 'hit')
  } else if (damageToTarget > 0) {
    s.setReadout(`Near miss — ${targetName} takes ${damageToTarget} damage`, 'hit')
  } else if (damageToShooter > 0) {
    s.setReadout(`Self-hit — ${shooter.name} takes ${damageToShooter} damage!`, 'hit')
  } else if (impact.inWater) {
    s.setReadout('Splash — no damage', 'splash')
  } else {
    s.setReadout(`Missed ${targetName} by ${Math.round(dist(impact.point, target.pos))} m`, 'miss')
  }

  // AI learns from its own misses (per-tank memory).
  const shooterIsAi = s.mode === 'demo' || shooterSide === 'red'
  if (shooterIsAi && state.impact) {
    const bounds = speedBounds()
    updateMemory(
      tanks[shooterSide].memory,
      shooter.pos,
      target.pos,
      impact.point,
      planet.radius,
      shot.speed,
      shot.world.gravity,
      bounds.min,
      bounds.max,
    )
  }

  useStore.setState({ tanks })
  runtime.shot = null

  if (targetDied || shooterDied) {
    const winner: Side = targetDied ? shooterSide : targetSide
    const deadSide = targetDied ? targetSide : shooterSide
    runtime.effects.push({ kind: 'destruction', pos: tanks[deadSide].pos, up: tanks[deadSide].normal, scale: 2.2 })
    runtime.destruction = { t: 3.0, pos: tanks[deadSide].pos, angle: 0 }
    runtime.camShake = 1
    useStore.setState({ phase: 'destruction', winner })
    sound.destruction()
  } else {
    runtime.impactHold = { t: 1.15, pos: impact.point }
    useStore.setState({ phase: 'impact' })
  }
}

/* ------------------------------------------------------------------ */
/* Turns                                                               */
/* ------------------------------------------------------------------ */

function nextTurn(): void {
  const s = getState()
  const next: Side = s.turn === 'blue' ? 'red' : 'blue'
  rollWind()
  beginTurn(next)
}

function beginTurn(side: Side): void {
  useStore.setState({ turn: side, phase: 'turnStart' })
  runtime.settle = { t: 0.85 }
  // Ease the camera behind the acting tank unless the user is actively orbiting.
  if (performance.now() - runtime.lastUserOrbit > 2500) {
    runtime.followUntil = performance.now() + 2400
  }
  sound.turn()
}

function afterSettle(side: Side): void {
  const s = getState()
  const actorIsAi = s.mode === 'demo' || side === 'red'
  if (actorIsAi) {
    const shooter = s.tanks[side]
    const target = s.tanks[side === 'blue' ? 'red' : 'blue']
    const shot = aiSolve({
      world: makeWorld(),
      shooter: { pos: shooter.pos, basis: shooter.basis },
      targetPos: target.pos,
      difficulty: s.difficulty,
      memory: shooter.memory,
      rng: runtime.aiRng ?? new Rng(12345),
      speedMin: speedBounds().min,
      speedMax: speedBounds().max,
    })
    useStore.setState({ phase: 'aiThinking', metrics: { ...getState().metrics, aiMs: shot.solveMs } })
    runtime.aiPending = { t: 0.9 + (runtime.matchRng?.() ?? 0.5) * 0.9, shot }
  } else {
    useStore.setState({ phase: 'aiming', hintVisible: getState().shotsFired === 0 })
  }
}

function finishMatch(): void {
  useStore.setState({ phase: 'gameOver' })
  sound.win()
}

/* ------------------------------------------------------------------ */
/* Per-frame tick                                                      */
/* ------------------------------------------------------------------ */

function handleAimInput(delta: number): void {
  const s = getState()
  if (!playerActive()) return
  const keys = runtime.keys
  const hold = runtime.hold
  const held = (k: string): number => {
    if (!keys.has(k)) {
      hold.delete(k)
      return -1
    }
    const t = (hold.get(k) ?? 0) + delta
    hold.set(k, t)
    return t
  }
  let bearing = s.aim.bearing
  let elevation = s.aim.elevation
  const ramp = (t: number, base: number, max: number) => base + Math.min(1, Math.max(0, t) / 0.6) * (max - base)

  const tL = held('ArrowLeft')
  const tR = held('ArrowRight')
  if (tL >= 0) bearing -= ramp(tL, 10, 48) * RAD * delta
  if (tR >= 0) bearing += ramp(tR, 10, 48) * RAD * delta
  const tU = held('ArrowUp')
  const tD = held('ArrowDown')
  if (tU >= 0) elevation += ramp(tU, 6, 26) * RAD * delta
  if (tD >= 0) elevation -= ramp(tD, 6, 26) * RAD * delta

  bearing = ((bearing % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
  elevation = Math.max(2 * RAD, Math.min(88 * RAD, elevation))
  if (bearing !== s.aim.bearing || elevation !== s.aim.elevation) {
    s.setAim(bearing, elevation)
    runtime.followUntil = Math.max(runtime.followUntil, performance.now() + 900)
  }
}

function stepFlight(delta: number): void {
  const shot = runtime.shot
  if (!shot) return
  // Long near-orbital arcs are glorious but slow; progressively accelerate
  // the simulation the longer a shot flies (capped at 3.5×) so the pace
  // stays snappy while the physics stays exact.
  const t = shot.state.t
  const scale = t < 2.5 ? 1 : Math.min(3.5, 1 + (t - 2.5) * 0.35)
  shot.acc += delta * scale
  const dt = shot.world.dt
  let guard = 0
  while (shot.acc >= dt && !shot.state.done && guard++ < 2100) {
    stepShot(shot.state, shot.world)
    shot.acc -= dt
    if (shot.state.steps % 2 === 0 && shot.trailCount < TRAIL_MAX) {
      shot.trail[shot.trailCount * 3] = shot.state.x
      shot.trail[shot.trailCount * 3 + 1] = shot.state.y
      shot.trail[shot.trailCount * 3 + 2] = shot.state.z
      shot.trailCount++
    }
  }
  sound.whooshSetIntensity(shot.speed)
  if (shot.state.done) {
    resolveImpact(shot)
  }
}

function updateMetrics(delta: number): void {
  runtime.fpsAccum += delta
  runtime.fpsFrames++
  runtime.fpsTimer += delta
  if (runtime.fpsTimer >= 0.5) {
    const fps = runtime.fpsFrames / Math.max(1e-6, runtime.fpsAccum)
    const frameMs = (runtime.fpsAccum / Math.max(1, runtime.fpsFrames)) * 1000
    useStore.setState({ metrics: { ...getState().metrics, fps, frameMs } })
    runtime.fpsAccum = 0
    runtime.fpsFrames = 0
    runtime.fpsTimer = 0
  }
}

export function tick(rawDelta: number): void {
  const delta = Math.min(rawDelta, 0.05)
  updateMetrics(delta)
  const s = getState()
  if (s.phase === 'boot' || s.phase === 'loading') return
  if (s.paused) return

  switch (s.phase) {
    case 'flyover':
      runtime.flyover.t += delta
      if (runtime.flyover.t >= FLYOVER_DUR || runtime.flyover.skipped) {
        beginTurn('blue')
      }
      break
    case 'turnStart':
      runtime.settle.t -= delta
      if (runtime.settle.t <= 0) afterSettle(s.turn)
      break
    case 'aiming':
      handleAimInput(delta)
      break
    case 'charging': {
      handleAimInput(delta)
      const ramp = tuning.get('powerRamp')
      let power = s.power + runtime.chargeDir * ramp * delta
      if (power >= 100) {
        power = 100
        runtime.chargeDir = -1
      } else if (power <= 0) {
        power = 0
        runtime.chargeDir = 1
      }
      s.setPower(power, true)
      break
    }
    case 'aiThinking':
      if (runtime.aiPending) {
        runtime.aiPending.t -= delta
        if (runtime.aiPending.t <= 0) {
          const { shot } = runtime.aiPending
          runtime.aiPending = null
          fireShot(s.turn, shot.bearing, shot.elevation, shot.power)
        }
      } else {
        // Safety: never stall.
        afterSettle(s.turn)
      }
      break
    case 'flight':
      stepFlight(delta)
      break
    case 'impact':
      runtime.impactHold.t -= delta
      if (runtime.impactHold.t <= 0) nextTurn()
      break
    case 'destruction':
      runtime.destruction.t -= delta
      if (runtime.destruction.t <= 0) finishMatch()
      break
    case 'gameOver':
      break
  }
}

/** Degrees helper for HUD display. */
export const toDeg = (rad: number): number => ((rad * DEG) % 360 + 360) % 360
export const elevationDeg = (rad: number): number => rad * DEG
