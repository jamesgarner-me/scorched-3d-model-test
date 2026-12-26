import type { Rng } from './rng';

const GRAD = [
  1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1,
  0, -1, -1,
];

const G = 1 / 6;

function corner(x: number, y: number, z: number, g: number): number {
  const f = 0.6 - x * x - y * y - z * z;
  return f > 0 ? f * f * f * f * (GRAD[g] * x + GRAD[g + 1] * y + GRAD[g + 2] * z) : 0;
}

/** Seeded 3D simplex noise returning roughly [-1, 1]. */
export class Noise3 {
  private readonly perm = new Uint8Array(512);
  private readonly grad = new Uint8Array(512);

  constructor(rng: Rng) {
    const p = new Uint8Array(256).map((_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
      this.grad[i] = (this.perm[i] % 12) * 3;
    }
  }

  at(x: number, y: number, z: number): number {
    const { perm, grad } = this;
    const s = (x + y + z) / 3;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    const t = (i + j + k) / 6;
    const x0 = x - i + t;
    const y0 = y - j + t;
    const z0 = z - k + t;
    let i1 = 0;
    let j1 = 0;
    let k1 = 0;
    let i2 = 1;
    let j2 = 1;
    let k2 = 1;
    if (x0 >= y0) {
      if (y0 >= z0) {
        i1 = 1;
        k2 = 0;
      } else if (x0 >= z0) {
        i1 = 1;
        j2 = 0;
      } else {
        k1 = 1;
        j2 = 0;
      }
    } else if (y0 < z0) {
      k1 = 1;
      i2 = 0;
    } else if (x0 < z0) {
      j1 = 1;
      i2 = 0;
    } else {
      j1 = 1;
      k2 = 0;
    }
    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    return (
      32 *
      (corner(x0, y0, z0, grad[ii + perm[jj + perm[kk]]]) +
        corner(x0 - i1 + G, y0 - j1 + G, z0 - k1 + G, grad[ii + i1 + perm[jj + j1 + perm[kk + k1]]]) +
        corner(
          x0 - i2 + 2 * G,
          y0 - j2 + 2 * G,
          z0 - k2 + 2 * G,
          grad[ii + i2 + perm[jj + j2 + perm[kk + k2]]],
        ) +
        corner(x0 - 0.5, y0 - 0.5, z0 - 0.5, grad[ii + 1 + perm[jj + 1 + perm[kk + 1]]]))
    );
  }

  fbm(x: number, y: number, z: number, freq: number, octaves: number, gain = 0.5): number {
    let sum = 0;
    let amp = 1;
    let total = 0;
    let f = freq;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.at(x * f + o * 17.3, y * f - o * 9.1, z * f + o * 4.7);
      total += amp;
      amp *= gain;
      f *= 2.03;
    }
    return sum / total;
  }

  /** Ridged multifractal in [0, 1]; crests are sharp, valleys are broad. */
  ridged(x: number, y: number, z: number, freq: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let total = 0;
    let f = freq;
    let prev = 1;
    for (let o = 0; o < octaves; o++) {
      const r = 1 - Math.abs(this.at(x * f + o * 31.7, y * f + o * 11.9, z * f - o * 7.3));
      const v = r * r * prev;
      sum += amp * v;
      total += amp;
      prev = v;
      amp *= 0.5;
      f *= 2.1;
    }
    return sum / total;
  }
}
