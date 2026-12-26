/**
 * Reactive game state (zustand). Only discrete, UI-relevant state lives here;
 * per-frame data (projectile position, particles, camera internals) stays in
 * the non-reactive `runtime` object so the render loop stays cheap.
 */
import { create } from 'zustand'
import { PresetId } from '../game/presets'
import { Difficulty, AiMemory, freshMemory } from '../game/ai'
import { TankBasis, TankPlacement } from '../game/planet'
import { Vec3, v3 } from '../game/vec3'

export type Phase =
  | 'boot'
  | 'loading'
  | 'flyover'
  | 'turnStart'
  | 'aiming'
  | 'charging'
  | 'flight'
  | 'impact'
  | 'aiThinking'
  | 'destruction'
  | 'gameOver'

export type Side = 'blue' | 'red'
export type Mode = 'play' | 'demo'

export interface TankState {
  side: Side
  name: string
  pos: Vec3
  normal: Vec3
  basis: TankBasis
  hp: number
  maxHp: number
  alive: boolean
  lastPower: number
  memory: AiMemory
}

export interface Readout {
  id: number
  text: string
  kind: 'hit' | 'miss' | 'splash' | 'info'
}

export interface Metrics {
  fps: number
  frameMs: number
  genMs: number
  aiMs: number
  craterMs: number
}

export interface GameStore {
  mode: Mode
  difficulty: Difficulty
  nextPreset: 'earth' | 'mars' | 'random'
  soundOn: boolean
  debugOpen: boolean
  paused: boolean

  matchId: number
  seed: number
  presetId: PresetId
  planetVersion: number

  phase: Phase
  turn: Side
  tanks: Record<Side, TankState>
  wind: Vec3
  windStrength: number
  aim: { bearing: number; elevation: number }
  power: number
  charging: boolean
  winner: Side | null
  readout: Readout | null
  loading: { progress: number; label: string }
  metrics: Metrics
  hintVisible: boolean
  shotsFired: number

  setMode: (mode: Mode) => void
  setDifficulty: (d: Difficulty) => void
  setNextPreset: (p: 'earth' | 'mars' | 'random') => void
  toggleSound: () => void
  setDebugOpen: (open: boolean) => void
  setPaused: (paused: boolean) => void
  setPhase: (phase: Phase) => void
  setAim: (bearing: number, elevation: number) => void
  setPower: (power: number, charging: boolean) => void
  setWind: (wind: Vec3, strength: number) => void
  setReadout: (text: string, kind: Readout['kind']) => void
  clearReadout: (id: number) => void
  setHintVisible: (v: boolean) => void
}

const emptyTank = (side: Side): TankState => ({
  side,
  name: side === 'blue' ? 'You' : 'Red AI',
  pos: v3(0, 1, 0),
  normal: v3(0, 1, 0),
  basis: { up: v3(0, 1, 0), north: v3(0, 0, -1), east: v3(1, 0, 0) },
  hp: 400,
  maxHp: 400,
  alive: true,
  lastPower: 55,
  memory: freshMemory(),
})

export const useStore = create<GameStore>((set) => ({
  mode: 'play',
  difficulty: 'medium',
  nextPreset: 'random',
  soundOn: true,
  debugOpen: false,
  paused: false,

  matchId: 0,
  seed: 0,
  presetId: 'earth',
  planetVersion: 0,

  phase: 'boot',
  turn: 'blue',
  tanks: { blue: emptyTank('blue'), red: emptyTank('red') },
  wind: v3(0, 0, 0),
  windStrength: 0,
  aim: { bearing: 0, elevation: Math.PI / 4 },
  power: 0,
  charging: false,
  winner: null,
  readout: null,
  loading: { progress: 0, label: 'Preparing…' },
  metrics: { fps: 0, frameMs: 0, genMs: 0, aiMs: 0, craterMs: 0 },
  hintVisible: false,
  shotsFired: 0,

  setMode: (mode) => set({ mode }),
  setDifficulty: (difficulty) => set({ difficulty }),
  setNextPreset: (nextPreset) => set({ nextPreset }),
  toggleSound: () => set((s) => ({ soundOn: !s.soundOn })),
  setDebugOpen: (debugOpen) => set({ debugOpen }),
  setPaused: (paused) => set({ paused }),
  setPhase: (phase) => set({ phase }),
  setAim: (bearing, elevation) => set({ aim: { bearing, elevation } }),
  setPower: (power, charging) => set({ power, charging }),
  setWind: (wind, windStrength) => set({ wind, windStrength }),
  setReadout: (text, kind) =>
    set((s) => ({ readout: { id: (s.readout?.id ?? 0) + 1, text, kind } })),
  clearReadout: (id) =>
    set((s) => (s.readout && s.readout.id === id ? { readout: null } : {})),
  setHintVisible: (hintVisible) => set({ hintVisible }),
}))

/** Non-reactive store access for the game loop. */
export const getState = useStore.getState

export function tankFromPlacement(
  side: Side,
  placement: TankPlacement,
  name: string,
  hp: number,
): TankState {
  return {
    side,
    name,
    pos: placement.pos,
    normal: placement.normal,
    basis: placement.basis,
    hp,
    maxHp: hp,
    alive: true,
    lastPower: 55,
    memory: freshMemory(),
  }
}
