export type Rng = () => number;

/** FNV-1a hash, so textual seeds and named sub-streams map to well-mixed 32-bit states. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32: small, fast and deterministic. */
export function createRng(seed: string): Rng {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const range = (rng: Rng, lo: number, hi: number): number => lo + (hi - lo) * rng();

/** Uniform value in [-1, 1] squeezed towards the middle, so extremes are rare but bounded. */
export const bell = (rng: Rng): number => (rng() + rng() + rng()) / 1.5 - 1;

/** Human-friendly seed for a new match. Not itself deterministic: it is what makes matches differ. */
export function randomSeed(): string {
  return Math.floor(Math.random() * 0xffffffff)
    .toString(36)
    .toUpperCase()
    .padStart(7, '0');
}
