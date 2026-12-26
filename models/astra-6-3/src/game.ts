import {
  add,
  clamp,
  cross,
  defaults,
  dist,
  dot,
  generate,
  len,
  mix,
  mul,
  rad,
  random,
  smooth,
  sub,
  unit,
} from './world.ts'
import type { Difficulty, Preset, Tuning, V, World } from './world.ts'

export type Aim = { bearing: number; elevation: number; power: number }
export type Mode = 'play' | 'demo'
export type Phase = 'intro' | 'aim' | 'flight' | 'impact' | 'over'
export type Config = { preset: Preset; mode: Mode; difficulty: Difficulty; seed: number }
export const initialAim = (): Aim => ({ bearing: 0, elevation: 30, power: 50 })
export const step = 0.035
export const pivot = (w: World, i: number) => add(w.positions[i], mul(w.bases[i], 4.1))
export const center = (w: World, i: number) => add(w.positions[i], mul(w.bases[i], 2.6))
export function forward(w: World, i: number) {
  const up = w.bases[i],
    other = w.bases[1 - i]
  return unit(sub(other, mul(up, dot(up, other))))
}
export function direction(w: World, i: number, a: Aim) {
  const up = w.bases[i],
    f = forward(w, i),
    right = cross(f, up)
  const b = a.bearing * rad,
    e = a.elevation * rad
  const flat = add(mul(f, Math.cos(b)), mul(right, Math.sin(b)))
  return add(mul(flat, Math.cos(e)), mul(up, Math.sin(e)))
}

export function simulate(w: World, i: number, aim: Aim, wind: V) {
  const dir = direction(w, i, aim)
  let p = add(pivot(w, i), mul(dir, 9))
  let v = mul(dir, (0.25 + aim.power * 0.0116) * Math.sqrt(w.gravity * 100))
  const path = [p]
  const targets = [center(w, 0), center(w, 1)]
  const acceleration = (pos: V) => sub(wind, mul(unit(pos), w.gravity))
  let acc = acceleration(p)
  let water = false,
    direct = -1
  // Velocity Verlet with one fixed time step for previews, AI and live shots.
  for (let k = 0; k < 1600; k++) {
    const next = add(p, mul(add(v, mul(acc, step / 2)), step))
    const nextAcc = acceleration(next)
    v = add(v, mul(add(acc, nextAcc), step / 2))
    // Bleed off excess orbital speed on long flights so even grazing shots return.
    if (k * step * Math.sqrt(w.gravity / 9.8) > 8) v = mul(v, Math.exp(-0.09 * step))
    acc = nextAcc
    direct = targets.findIndex((t) => dist(next, t) <= 4)
    if (direct >= 0) {
      path.push(next)
      break
    }
    if (len(next) <= w.ground(unit(next))) {
      let a = p,
        b = next
      for (let j = 0; j < 6; j++) {
        const mid = mul(add(a, b), 0.5)
        if (len(mid) > w.ground(unit(mid))) a = mid
        else b = mid
      }
      water = !w.mars && w.ground(unit(b)) === w.radius
      path.push(b)
      break
    }
    path.push(next)
    p = next
  }
  return { path, hit: path[path.length - 1], water, direct }
}
export type Shot = ReturnType<typeof simulate>
export function damage(w: World, shot: Shot, tuning: Tuning) {
  return w.bases.map((_, i) => {
    const range = shot.direct === i ? 0 : Math.max(0, dist(shot.hit, center(w, i)) - 3)
    return Math.round(tuning.damage * (1 - smooth(0, tuning.blastRadius, range)))
  })
}
export function carve(w: World, shot: Shot, radius: number) {
  if (!shot.water) w.craters.push({ center: unit(shot.hit), radius })
}

type Memory = { turns: number; bias: number; side: number; miss: number }
function memory(rng: () => number): Memory {
  return { turns: 0, bias: rng() < 0.5 ? -1 : 1, side: rng() < 0.5 ? -1 : 1, miss: 0 }
}

export function solve(w: World, i: number, wind: V, difficulty: Difficulty, mem: Memory, rng: () => number) {
  const level = ['Easy', 'Medium', 'Hard'].indexOf(difficulty)
  const goal = center(w, 1 - i)
  const across = cross(forward(w, i), w.bases[i])
  const elevations = [32 + rng() * 10, 47, 24]
  let best = initialAim(),
    score = Infinity
  // Bracket range using angular progress, then correct crosswind drift.
  for (const elevation of elevations) {
    let low = 16,
      high = 90,
      bearing = 0
    for (let j = 0; j < 10; j++) {
      const aim = { bearing, elevation, power: (low + high) / 2 }
      const shot = simulate(w, i, aim, wind)
      const error = sub(shot.hit, goal)
      const distance = dist(shot.hit, goal)
      if (distance < score) {
        score = distance
        best = aim
      }
      if (shot.direct === 1 - i) break
      if (dot(error, forward(w, 1 - i)) > 0) low = aim.power
      else high = aim.power
      bearing = clamp(bearing - dot(error, across) * 0.48, -24, 24)
    }
    if (score <= 4) break
  }
  const decay = [0.82, 0.7, 0.4][level] ** mem.turns
  const error = [13, 9.5, 4][level] * decay + [2.5, 1, 0.35][level]
  const correction = clamp(mem.miss * 0.05, -1.8, 1.8)
  return {
    elevation: best.elevation,
    power: clamp(best.power + mem.bias * error * (0.65 + rng() * 0.7) - correction, 5, 100),
    bearing: best.bearing + mem.side * error * (0.7 + rng()),
  }
}
export type SoundEvent = 'fire' | 'water' | 'impact' | 'destroy'
export class Match {
  config: Config
  world: World
  rng: () => number
  tuning: Tuning
  shotSettings: Tuning
  phase: Phase = 'intro'
  paused = false
  turn = 0
  time = 0
  age = 0
  hp: number[]
  maxHp: number
  aims = [initialAim(), initialAim()]
  memories: Memory[]
  wind: V
  keys = new Set<string>()
  charge: number | null = null
  shot?: Shot
  plan?: Aim
  from = initialAim()
  dealt = [0, 0]
  onSound?: (event: SoundEvent) => void
  metrics = { gen: 0, solve: 0, crater: 0, frame: 16 }
  constructor(config: Config, tuning = { ...defaults }) {
    const start = performance.now()
    this.config = config
    this.tuning = tuning
    this.shotSettings = { ...tuning }
    this.world = generate(config.seed, config.preset, tuning.relief)
    this.rng = random(config.seed + 10)
    this.maxHp = tuning.health
    this.hp = [this.maxHp, this.maxHp]
    this.memories = [memory(this.rng), memory(this.rng)]
    this.wind = this.rollWind()
    this.metrics.gen = performance.now() - start
  }
  get side() {
    return this.turn % 2
  }
  get demo() {
    return this.config.mode === 'demo'
  }
  get human() {
    return !this.demo && this.side === 0
  }
  get canAim() {
    return this.human && this.phase === 'aim' && !this.paused
  }
  get aim() {
    return this.aims[this.side]
  }
  get dead() {
    return this.hp.findIndex((v) => v === 0)
  }
  get power() {
    return this.charge === null ? this.aim.power : 100 - Math.abs(100 - (this.charge % 200))
  }
  get flightTime() {
    return (((this.shot?.path.length ?? 1) - 1) * step) / (this.world.mars ? 3.55 : 2.65)
  }
  get names() {
    return this.demo ? ['Blue', 'Red'] : ['You', 'CPU']
  }
  rollWind(): V {
    const angle = this.rng() * 2 * Math.PI
    return mul(
      [Math.cos(angle), 0, Math.sin(angle)],
      (0.19 + this.rng() * 0.84) * (this.world.mars ? 0.48 : 1),
    )
  }
  clearInput() {
    this.keys.clear()
    this.charge = null
  }
  pause() {
    this.paused = !this.paused
    this.clearInput()
  }
  setPhase(p: Phase) {
    this.phase = p
    this.age = 0
  }
  startTurn() {
    this.setPhase('aim')
    this.shot = undefined
    this.plan = undefined
    if (!this.human) {
      const start = performance.now()
      this.from = { ...this.aim }
      this.plan = solve(
        this.world,
        this.side,
        this.wind,
        this.config.difficulty,
        this.memories[this.side],
        this.rng,
      )
      this.metrics.solve = performance.now() - start
    }
  }
  press(code: string) {
    if (!this.canAim) return
    if (code === 'ArrowLeft' || code === 'ArrowRight')
      this.aim.bearing = ((this.aim.bearing + (code === 'ArrowRight' ? 0.5 : -0.5) + 540) % 360) - 180
    if (code === 'ArrowUp' || code === 'ArrowDown')
      this.aim.elevation = clamp(this.aim.elevation + (code === 'ArrowUp' ? 0.5 : -0.5), 2, 85)
    this.keys.add(code)
    if (code === 'Space' && this.charge === null) this.charge = 0
  }
  release(code: string) {
    this.keys.delete(code)
    if (code === 'Space' && this.canAim && this.charge !== null) this.fire()
  }
  fire() {
    this.aim.power = this.power
    this.clearInput()
    const variance = () => this.tuning.scatter * (this.rng() + this.rng() - 1)
    this.shotSettings = { ...this.tuning }
    this.shot = simulate(
      this.world,
      this.side,
      { ...this.aim, power: this.aim.power * (1 + variance()), bearing: this.aim.bearing + variance() * 70 },
      this.wind,
    )
    this.setPhase('flight')
    this.onSound?.('fire')
  }
  resolve() {
    const shot = this.shot!
    this.dealt = damage(this.world, shot, this.shotSettings)
    this.hp = this.hp.map((h, i) => Math.max(0, h - this.dealt[i]))
    const start = performance.now()
    carve(this.world, shot, this.shotSettings.craterSize)
    this.metrics.crater = performance.now() - start
    if (!this.human) {
      const mem = this.memories[this.side],
        other = 1 - this.side
      mem.turns++
      mem.miss = dot(sub(center(this.world, other), shot.hit), forward(this.world, other))
      if (this.config.difficulty === 'Easy' || Math.abs(mem.miss) > 10) mem.bias *= -1
      if (this.rng() < 0.55) mem.side *= -1
    }
    this.setPhase('impact')
    this.onSound?.(this.dead !== -1 ? 'destroy' : shot.water ? 'water' : 'impact')
  }
  tick(dt: number) {
    if (this.paused || this.phase === 'over') return
    this.time += dt
    this.age += dt
    switch (this.phase) {
      case 'intro':
        if (this.age >= 2.6) this.startTurn()
        break
      case 'aim':
        if (this.human) {
          const key = (n: string) => Number(this.keys.has('Arrow' + n))
          this.aim.bearing = ((this.aim.bearing + dt * 29 * (key('Right') - key('Left')) + 540) % 360) - 180
          this.aim.elevation = clamp(this.aim.elevation + dt * 24 * (key('Up') - key('Down')), 2, 85)
          if (this.charge !== null) this.charge += (dt * 100) / this.tuning.chargeSeconds
        } else if (this.plan) {
          const t = smooth(0.4, 2.1, this.age)
          this.aim.bearing = mix(this.from.bearing, this.plan.bearing, t)
          this.aim.elevation = mix(this.from.elevation, this.plan.elevation, t)
          this.aim.power = mix(this.from.power, this.plan.power, t)
          if (this.age >= 2.25) this.charge = this.plan.power * smooth(2.25, 3.7, this.age)
          if (this.age >= 3.92) this.fire()
        }
        break
      case 'flight':
        if (this.age >= this.flightTime) this.resolve()
        break
      case 'impact':
        if (this.dead >= 0) {
          if (this.age > 3.25) this.setPhase('over')
        } else if (this.age > 1.85) {
          this.turn++
          this.wind = this.rollWind()
          this.startTurn()
        }
    }
  }
}
