import { describe, it, expect } from 'vitest'
import { Rng } from '../src/game/rng'
import { SimplexNoise, fbm } from '../src/game/noise'

describe('Rng', () => {
  it('is deterministic for a given seed', () => {
    const a = new Rng(123456789)
    const b = new Rng(123456789)
    for (let i = 0; i < 100; i++) {
      expect(a.next()).toBe(b.next())
    }
  })

  it('produces different streams for different seeds', () => {
    const a = new Rng(1)
    const b = new Rng(2)
    const seqA = Array.from({ length: 10 }, () => a.next())
    const seqB = Array.from({ length: 10 }, () => b.next())
    expect(seqA).not.toEqual(seqB)
  })

  it('stays within [0, 1)', () => {
    const r = new Rng(999)
    for (let i = 0; i < 1000; i++) {
      const v = r.next()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('spreads points over the sphere', () => {
    const r = new Rng(42)
    let up = 0
    const n = 3000
    for (let i = 0; i < n; i++) {
      const d = r.sphereDir()
      const l = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z)
      expect(l).toBeCloseTo(1, 5)
      if (d.y > 0) up++
    }
    // Roughly half above the equator.
    expect(up / n).toBeGreaterThan(0.4)
    expect(up / n).toBeLessThan(0.6)
  })
})

describe('SimplexNoise', () => {
  it('is deterministic per seed', () => {
    const a = new SimplexNoise(new Rng(7))
    const b = new SimplexNoise(new Rng(7))
    for (let i = 0; i < 50; i++) {
      const x = i * 0.13
      expect(a.noise3(x, x * 2, -x)).toBe(b.noise3(x, x * 2, -x))
    }
  })

  it('fbm stays in a sane range and varies', () => {
    const n = new SimplexNoise(new Rng(11))
    const values: number[] = []
    for (let i = 0; i < 200; i++) {
      const v = fbm(n, i * 0.31, i * -0.17, i * 0.11, 5)
      expect(v).toBeGreaterThanOrEqual(-1.01)
      expect(v).toBeLessThanOrEqual(1.01)
      values.push(v)
    }
    const uniq = new Set(values.map((v) => Math.round(v * 1000)))
    expect(uniq.size).toBeGreaterThan(100)
  })
})
