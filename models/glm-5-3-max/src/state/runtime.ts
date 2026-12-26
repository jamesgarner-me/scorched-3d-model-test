/**
 * Mutable, non-reactive per-frame state. Written and read by the render loop
 * every frame; never triggers React re-renders.
 */
import { PlanetData } from '../game/planet'
import { SimWorld, ShotState } from '../game/physics'
import { AiShot } from '../game/ai'
import { Vec3, v3 } from '../game/vec3'
import type { Rng } from '../game/rng'

export interface EffectSpawn {
  kind: 'explosion' | 'splash' | 'destruction' | 'muzzle' | 'airburst' | 'smoke'
  pos: Vec3
  up: Vec3
  scale: number
}

export interface RuntimeShot {
  state: ShotState
  world: SimWorld
  acc: number
  /** Circular trail buffer [x,y,z, …]. */
  trail: Float32Array
  trailCount: number
  shooter: 'blue' | 'red'
  power: number
  speed: number
}

export interface Runtime {
  matchId: number
  planet: PlanetData | null
  shot: RuntimeShot | null
  effects: EffectSpawn[]
  lastCrater: { changed: number[] } | null
  keys: Set<string>
  /** Per-key hold time for smooth acceleration of turret controls. */
  hold: Map<string, number>
  flyover: { t: number; skipped: boolean }
  settle: { t: number }
  aiPending: { t: number; shot: AiShot } | null
  impactHold: { t: number; pos: Vec3 }
  destruction: { t: number; pos: Vec3; angle: number }
  chargeDir: 1 | -1
  /** Camera ease-to-turret deadline (ms since time origin). */
  followUntil: number
  lastUserOrbit: number
  camShake: number
  camHold: { pos: Vec3; look: Vec3 } | null
  /** Rolling FPS accounting. */
  fpsAccum: number
  fpsFrames: number
  fpsTimer: number
  matchRng: (() => number) | null
  aiRng: Rng | null
}

export const runtime: Runtime = {
  matchId: 0,
  planet: null,
  shot: null,
  effects: [],
  lastCrater: null,
  keys: new Set(),
  hold: new Map(),
  flyover: { t: 0, skipped: false },
  settle: { t: 0 },
  aiPending: null,
  impactHold: { t: 0, pos: v3() },
  destruction: { t: 0, pos: v3(), angle: 0 },
  chargeDir: 1,
  followUntil: 0,
  lastUserOrbit: 0,
  camShake: 0,
  camHold: null,
  fpsAccum: 0,
  fpsFrames: 0,
  fpsTimer: 0,
  matchRng: null,
  aiRng: null,
}

export function resetRuntime(): void {
  runtime.shot = null
  runtime.effects.length = 0
  runtime.lastCrater = null
  runtime.keys.clear()
  runtime.hold.clear()
  runtime.flyover = { t: 0, skipped: false }
  runtime.settle = { t: 0 }
  runtime.aiPending = null
  runtime.chargeDir = 1
  runtime.followUntil = 0
  runtime.camShake = 0
  runtime.camHold = null
}
