/**
 * Deterministic seeded RNG (mulberry32). Everything random in a match draws
 * from an Rng created from the match seed, so a logged seed reproduces the
 * planet, the wind sequence and every shot exactly.
 */
export class Rng {
  private s: number

  constructor(seed: number) {
    this.s = seed >>> 0
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** Uniform float in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.next()
  }

  /** Uniform integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n)
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.next() < p
  }

  /** Approximately standard-normal value (sum of three uniforms). */
  gauss(): number {
    return (this.next() + this.next() + this.next() - 1.5) * 2
  }

  /** Uniformly distributed point on the unit sphere. */
  sphereDir(): { x: number; y: number; z: number } {
    const z = this.next() * 2 - 1
    const t = this.next() * Math.PI * 2
    const r = Math.sqrt(Math.max(0, 1 - z * z))
    return { x: r * Math.cos(t), y: z, z: r * Math.sin(t) }
  }
}

/** Fresh random 32-bit seed (used to start a new match). */
export function randomSeed(): number {
  return (Math.floor(Math.random() * 0xffffffff) ^ 0x9e3779b9) >>> 0
}
