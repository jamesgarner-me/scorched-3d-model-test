import { hashSeed } from './rng'
import type { Vec3 } from './vec'

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function grad(
  seed: number,
  ix: number,
  iy: number,
  iz: number,
  x: number,
  y: number,
  z: number,
): number {
  const h = hashSeed(seed, ix * 374761393 + iy * 668265263 + iz * 1274126177)
  const gx = ((h & 1) === 0 ? 1 : -1) * (0.5 + ((h >>> 1) & 255) / 255)
  const gy = ((h & 2) === 0 ? 1 : -1) * (0.5 + ((h >>> 9) & 255) / 255)
  const gz = ((h & 4) === 0 ? 1 : -1) * (0.5 + ((h >>> 17) & 255) / 255)
  return gx * x + gy * y + gz * z
}

export function valueNoise3(seed: number, x: number, y: number, z: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const z0 = Math.floor(z)
  const fx = fade(x - x0)
  const fy = fade(y - y0)
  const fz = fade(z - z0)

  const n000 = grad(seed, x0, y0, z0, x - x0, y - y0, z - z0)
  const n100 = grad(seed, x0 + 1, y0, z0, x - x0 - 1, y - y0, z - z0)
  const n010 = grad(seed, x0, y0 + 1, z0, x - x0, y - y0 - 1, z - z0)
  const n110 = grad(seed, x0 + 1, y0 + 1, z0, x - x0 - 1, y - y0 - 1, z - z0)
  const n001 = grad(seed, x0, y0, z0 + 1, x - x0, y - y0, z - z0 - 1)
  const n101 = grad(seed, x0 + 1, y0, z0 + 1, x - x0 - 1, y - y0, z - z0 - 1)
  const n011 = grad(seed, x0, y0 + 1, z0 + 1, x - x0, y - y0 - 1, z - z0 - 1)
  const n111 = grad(seed, x0 + 1, y0 + 1, z0 + 1, x - x0 - 1, y - y0 - 1, z - z0 - 1)

  const nx00 = n000 + (n100 - n000) * fx
  const nx10 = n010 + (n110 - n010) * fx
  const nx01 = n001 + (n101 - n001) * fx
  const nx11 = n011 + (n111 - n011) * fx
  const nxy0 = nx00 + (nx10 - nx00) * fy
  const nxy1 = nx01 + (nx11 - nx01) * fy
  return nxy0 + (nxy1 - nxy0) * fz
}

export function fbm(
  seed: number,
  p: Vec3,
  octaves: number,
  lacunarity: number,
  gain: number,
): number {
  let amp = 1
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise3(seed + i * 19, p.x * freq, p.y * freq, p.z * freq)
    norm += amp
    amp *= gain
    freq *= lacunarity
  }
  return sum / norm
}
