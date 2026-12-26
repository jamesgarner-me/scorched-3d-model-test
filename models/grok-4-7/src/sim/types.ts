import type { Vec3 } from './vec'

export type PresetId = 'earth' | 'mars'
export type Difficulty = 'easy' | 'medium' | 'hard'
export type MatchMode = 'player' | 'demo'
export type TankId = 'blue' | 'red'
export type Phase =
  | 'boot'
  | 'loading'
  | 'flyover'
  | 'aiming'
  | 'charging'
  | 'flying'
  | 'resolving'
  | 'aiThinking'
  | 'ended'

export type TuneClass = 'live' | 'next-shot' | 'regenerate' | 'new-match'

export type Crater = {
  dir: Vec3
  radius: number
  depth: number
}

export type Tank = {
  id: TankId
  name: string
  health: number
  maxHealth: number
  dir: Vec3
  position: Vec3
  bearing: number
  elevation: number
  lastPower: number
  alive: boolean
}

export type Shot = {
  position: Vec3
  velocity: Vec3
  trail: Vec3[]
  age: number
  owner: TankId
}

export type Impact = {
  position: Vec3
  dir: Vec3
  inWater: boolean
  damageBlue: number
  damageRed: number
  cratered: boolean
}

export type Wind = {
  vector: Vec3
  strength: number
  headingDeg: number
}

export type Planet = {
  seed: number
  preset: PresetId
  radius: number
  amplitude: number
  seaLevel: number
  waterRadius: number
  gravity: number
  wind: Wind
  craters: Crater[]
}

export type PerfStats = {
  fps: number
  frameMs: number
  generationMs: number
  aiSolveMs: number
  craterUpdateMs: number
}

export type DamageReadout = {
  blue: number
  red: number
  text: string
}
