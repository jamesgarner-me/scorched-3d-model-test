import type { Rng } from './rng';

/** Seeded 3D simplex noise, roughly in [-1, 1]. */
export type Noise3 = (x: number, y: number, z: number) => number;

const G = new Float32Array([1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]);

export function createNoise(rng: Rng): Noise3 {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const corner = (gi: number, x: number, y: number, z: number): number => {
    let t = 0.6 - x * x - y * y - z * z;
    if (t < 0) return 0;
    t *= t;
    const g = (gi % 12) * 3;
    return t * t * (G[g] * x + G[g + 1] * y + G[g + 2] * z);
  };

  return (x, y, z) => {
    const s = (x + y + z) / 3;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    const t = (i + j + k) / 6;
    const x0 = x - i + t;
    const y0 = y - j + t;
    const z0 = z - k + t;
    let i1 = 0, j1 = 0, k1 = 0, i2 = 0, j2 = 0, k2 = 0;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; i2 = 1; j2 = 1; }
      else if (x0 >= z0) { i1 = 1; i2 = 1; k2 = 1; }
      else { k1 = 1; i2 = 1; k2 = 1; }
    } else if (y0 < z0) { k1 = 1; j2 = 1; k2 = 1; }
    else if (x0 < z0) { j1 = 1; j2 = 1; k2 = 1; }
    else { j1 = 1; i2 = 1; j2 = 1; }
    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    return 32 * (
      corner(perm[ii + perm[jj + perm[kk]]], x0, y0, z0) +
      corner(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]], x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6) +
      corner(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]], x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3) +
      corner(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]], x0 - 0.5, y0 - 0.5, z0 - 0.5)
    );
  };
}

export function fbm(n: Noise3, x: number, y: number, z: number, oct: number, gain = 0.5): number {
  let a = 1, f = 1, s = 0, w = 0;
  for (let i = 0; i < oct; i++) {
    s += a * n(x * f + i * 17.3, y * f - i * 9.1, z * f + i * 4.7);
    w += a;
    a *= gain;
    f *= 2.03;
  }
  return s / w;
}

/** Ridged multifractal in [0, 1]. */
export function ridged(n: Noise3, x: number, y: number, z: number, oct: number): number {
  let a = 1, f = 1, s = 0, w = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    let r = 1 - Math.abs(n(x * f - i * 11.7, y * f + i * 5.3, z * f + i * 23.1));
    r *= r;
    s += a * r * prev;
    w += a;
    prev = r;
    a *= 0.5;
    f *= 2.1;
  }
  return s / w;
}
