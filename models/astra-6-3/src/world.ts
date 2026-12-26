export type V = [number, number, number]
export const rad = Math.PI / 180
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (v: V, f: number): V => [v[0] * f, v[1] * f, v[2] * f]
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const len = (v: V) => Math.sqrt(dot(v, v))
export const unit = (v: V) => mul(v, 1 / (len(v) || 1))
export const dist = (a: V, b: V) => len(sub(a, b))
export const clamp = (f: number, a = 0, b = 1) => Math.min(b, Math.max(a, f))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, n: number) => {
  const x = clamp((n - a) / (b - a))
  return x * x * (3 - 2 * x)
}
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function noise3(seed: number) {
  const rand = random(seed)
  const data = Float32Array.from({ length: 65536 }, () => rand() * 2 - 1)
  function sample(i: number, j: number, k: number) {
    return data[((i * 1891) ^ (j * 4799) ^ (k * 1543)) & 65535]
  }
  return (x: number, y: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z)
    const a = smooth(0, 1, x - i),
      b = smooth(0, 1, y - j),
      c = smooth(0, 1, z - k)
    return mix(
      mix(
        mix(sample(i, j, k), sample(i + 1, j, k), a),
        mix(sample(i, j + 1, k), sample(i + 1, j + 1, k), a),
        b,
      ),
      mix(
        mix(sample(i, j, k + 1), sample(i + 1, j, k + 1), a),
        mix(sample(i, j + 1, k + 1), sample(i + 1, j + 1, k + 1), a),
        b,
      ),
      c,
    )
  }
}

export type Preset = 'Earth' | 'Mars'
export type Difficulty = 'Easy' | 'Medium' | 'Hard'
export const tuningRegistry = {
  guideOpacity: [0.55, 0.1, 1, 0.05, 'live'],
  guideFraction: [0.25, 0.1, 0.3, 0.01, 'live'],
  chargeSeconds: [2.35, 1, 5, 0.05, 'live'],
  damage: [210, 60, 400, 5, 'next-shot'],
  blastRadius: [23, 10, 35, 1, 'next-shot'],
  scatter: [0.012, 0, 0.05, 0.001, 'next-shot'],
  craterSize: [12, 6, 18, 1, 'next-shot'],
  relief: [1, 0.5, 1.35, 0.05, 'regenerate'],
  health: [400, 100, 800, 10, 'new-match'],
} as const
export type Tuning = Record<keyof typeof tuningRegistry, number>
export const defaults = Object.fromEntries(
  Object.entries(tuningRegistry).map(([key, range]) => [key, range[0]]),
) as Tuning
export type Crater = { center: V; radius: number }

export function generate(seed: number, preset: Preset, relief = 1) {
  const rng = random(seed)
  const mars = preset === 'Mars'
  const radius = 94 + rng() * 13
  const gravity = mars ? 3.7 : 9.8
  const noise = noise3(seed + 1)
  const angle = (30 + rng() * 6) * rad
  const tilt = (rng() - 0.5) * 0.105
  const bases: V[] = [-angle + tilt, angle + tilt].map((a) => [Math.sin(a), Math.cos(a), 0])
  const levels = bases.map(() => 5 + rng() * 3)
  const craters: Crater[] = []
  const phase = rng() * 6.28,
    offset = (rng() - 0.5) * 0.38
  const peakX = (rng() - 0.5) * 0.28
  function height(n: V) {
    const [x, y, z] = n
    const at = (s: number) => noise(x * s + 3.42, y * s - 4.31, z * s + 0.52)
    const low = at(3.8),
      mid = at(9),
      high = at(22)
    let h = 2 + low * 10 + mid * 5 + high * 1.9 + at(47) * 0.88
    // A broken mountain chain and a basin separating the two starting ridges.
    if (y > 0.03) {
      const ridge = z + 0.075 * Math.sin(x * 11 + phase)
      const mass = Math.exp(-((x - peakX) ** 2 * 10 + ridge * ridge * 29))
      const hills = Math.exp(-((Math.abs(x) - 0.54) ** 2 * 22 + z * z * 4))
      const channel = x - offset - 0.14 * Math.sin(z * 8 + phase) - 0.1 * mid
      const basin = Math.exp(-(channel * channel * 21 + (z - 0.56) ** 2 * 9))
      const peaks = mass * (15 + 8 * (1 - Math.abs(mid)) + 5 * high - 6 * low)
      const shore = 5 * Math.exp(-((z - 0.53) ** 2 * 12 + x * x * 3))
      h += smooth(0.03, 0.58, y) * (peaks + hills * 5 + shore - basin * 15 - 2)
    }
    if (mars) h = h * 0.8 + 1.5 * at(16)
    h *= relief
    for (let i = 0; i < 2; i++) {
      const d = dist(n, bases[i]) * radius
      if (d < 47) {
        const pad = levels[i]
        h = mix(pad, h, smooth(9, 30, d))
        // Leave a sightline over the near slope to each tank.
        const ceiling = pad + d * d * 0.004 + smooth(34, 47, d) * 18
        h = mix(h, Math.min(h, ceiling), smooth(0.01, 0.13, z))
      }
    }
    return h
  }
  function deformation(n: V) {
    if (!craters.length) return 0
    let depth = 0
    for (const c of craters) {
      const d = (dist(n, c.center) * radius) / c.radius
      if (d < 1) depth += c.radius * 0.48 * (1 - d * d) ** 1.35
    }
    for (const b of bases) depth *= smooth(7.5, 11, dist(n, b) * radius)
    return depth
  }
  function ground(n: V) {
    const h = height(n) - deformation(n)
    return radius + (mars ? h : Math.max(0, h))
  }
  const positions = bases.map((n, i) => mul(n, radius + levels[i]))
  return {
    radius,
    gravity,
    seed,
    mars,
    preset,
    positions,
    bases,
    craters,
    height,
    ground,
    deformation,
    noise,
  }
}
export type World = ReturnType<typeof generate>
