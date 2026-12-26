import { clamp, dot, norm, type V3 } from './vec';

export type Preset = 'earth' | 'mars';

/** Cube-sphere faces: outward axis plus in-plane axes with U x V = axis. */
const FACES: { a: V3; u: V3; v: V3 }[] = (() => {
  const x = { x: 1, y: 0, z: 0 }, y = { x: 0, y: 1, z: 0 }, z = { x: 0, y: 0, z: 1 };
  const neg = (q: V3): V3 => ({ x: -q.x, y: -q.y, z: -q.z });
  return [
    { a: x, u: y, v: z }, { a: neg(x), u: z, v: y },
    { a: y, u: z, v: x }, { a: neg(y), u: x, v: z },
    { a: z, u: x, v: y }, { a: neg(z), u: y, v: x },
  ];
})();

const Q = Math.PI / 4;

/** Quads along one cube face edge. */
export const GRID = 192;
const ROW = GRID + 1;
const FACE_VERTS = ROW * ROW;
export const VERTEX_COUNT = FACE_VERTS * 6;

/** Ground under a tank that can never be carved: solid inside, blended to the edge. */
export const FOOTPRINT_INNER = 2.6;
export const FOOTPRINT_OUTER = 4.4;

export const vertexIndex = (face: number, i: number, j: number): number => face * FACE_VERTS + j * ROW + i;

let sharedDirs: Float32Array | null = null;
/** Unit directions of every grid vertex (independent of the planet). */
export function gridDirections(): Float32Array {
  if (sharedDirs) return sharedDirs;
  const out = new Float32Array(VERTEX_COUNT * 3);
  let k = 0;
  for (let f = 0; f < 6; f++) {
    const { a, u, v } = FACES[f];
    for (let j = 0; j < ROW; j++) {
      const tv = Math.tan(((j / GRID) * 2 - 1) * Q);
      for (let i = 0; i < ROW; i++) {
        const tu = Math.tan(((i / GRID) * 2 - 1) * Q);
        const x = a.x + u.x * tu + v.x * tv;
        const y = a.y + u.y * tu + v.y * tv;
        const z = a.z + u.z * tu + v.z * tv;
        const l = Math.sqrt(x * x + y * y + z * z);
        out[k++] = x / l;
        out[k++] = y / l;
        out[k++] = z / l;
      }
    }
  }
  sharedDirs = out;
  return out;
}

/**
 * The planet's surface as one mutable heightfield. Mesh, collision, craters and
 * the AI all read these same samples. Heights are relative to `radius`, which is
 * also sea level when the planet has water.
 */
export class Planet {
  readonly heights = new Float32Array(VERTEX_COUNT);
  /** 0..1 burn mark left by craters, used only for colour. */
  readonly scorch = new Float32Array(VERTEX_COUNT);
  readonly normals = new Float32Array(VERTEX_COUNT * 3);
  maxHeight = 0;
  minHeight = 0;

  constructor(
    readonly preset: Preset,
    readonly seed: number,
    readonly radius: number,
    readonly hasWater: boolean,
  ) {}

  /** Terrain height above `radius` in a direction (need not be normalised). */
  heightAt(x: number, y: number, z: number): number {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let f: number, m: number, pu: number, pv: number;
    if (ax >= ay && ax >= az) {
      m = ax;
      if (x > 0) { f = 0; pu = y; pv = z; } else { f = 1; pu = z; pv = y; }
    } else if (ay >= az) {
      m = ay;
      if (y > 0) { f = 2; pu = z; pv = x; } else { f = 3; pu = x; pv = z; }
    } else {
      m = az;
      if (z > 0) { f = 4; pu = x; pv = y; } else { f = 5; pu = y; pv = x; }
    }
    if (m === 0) return 0;
    const gu = clamp((Math.atan(pu / m) / Q + 1) * 0.5 * GRID, 0, GRID - 1e-6);
    const gv = clamp((Math.atan(pv / m) / Q + 1) * 0.5 * GRID, 0, GRID - 1e-6);
    const i = Math.floor(gu), j = Math.floor(gv);
    const s = gu - i, t = gv - j;
    const b = f * FACE_VERTS + j * ROW + i;
    const h = this.heights;
    const h00 = h[b], h10 = h[b + 1], h01 = h[b + ROW], h11 = h[b + ROW + 1];
    // Same diagonal as the render mesh, so shells hit exactly what is drawn.
    return s >= t
      ? h00 + (h10 - h00) * s + (h11 - h10) * t
      : h00 + (h11 - h01) * s + (h01 - h00) * t;
  }

  height(d: V3): number {
    return this.heightAt(d.x, d.y, d.z);
  }

  /** Point on the terrain (seabed included) in a unit direction. */
  surfacePoint(d: V3, lift = 0): V3 {
    const r = this.radius + this.height(d) + lift;
    return { x: d.x * r, y: d.y * r, z: d.z * r };
  }

  isWater(d: V3): boolean {
    return this.hasWater && this.height(d) < 0;
  }

  /** Steepness in radians, measured over a given distance. */
  slope(d: V3, span = 2): number {
    const n = this.normalAt(d.x, d.y, d.z, span / this.radius);
    return Math.acos(clamp(dot(n, d), -1, 1));
  }

  normalAt(x: number, y: number, z: number, eps: number): V3 {
    // Any tangent pair will do.
    let tx: number, ty: number, tz: number;
    if (Math.abs(y) < 0.9) { tx = z; ty = 0; tz = -x; } else { tx = 0; ty = -z; tz = y; }
    const l = Math.sqrt(tx * tx + ty * ty + tz * tz);
    tx /= l; ty /= l; tz /= l;
    const bx = y * tz - z * ty, by = z * tx - x * tz, bz = x * ty - y * tx;
    const da = this.heightAt(x + tx * eps, y + ty * eps, z + tz * eps) - this.heightAt(x - tx * eps, y - ty * eps, z - tz * eps);
    const db = this.heightAt(x + bx * eps, y + by * eps, z + bz * eps) - this.heightAt(x - bx * eps, y - by * eps, z - bz * eps);
    const k = 1 / (2 * eps * this.radius);
    return norm({ x: x - (tx * da + bx * db) * k, y: y - (ty * da + by * db) * k, z: z - (tz * da + bz * db) * k });
  }

  computeNormal(idx: number): void {
    const D = gridDirections();
    const n = this.normalAt(D[idx * 3], D[idx * 3 + 1], D[idx * 3 + 2], (Math.PI / 2 / GRID) * 0.9);
    this.normals[idx * 3] = n.x;
    this.normals[idx * 3 + 1] = n.y;
    this.normals[idx * 3 + 2] = n.z;
  }

  updateBounds(): void {
    let hi = -Infinity, lo = Infinity;
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const h = this.heights[i];
      if (h > hi) hi = h;
      if (h < lo) lo = h;
    }
    this.maxHeight = hi;
    this.minHeight = lo;
  }

  /**
   * Lower the terrain around an impact. Only ever removes ground; the seabed and
   * the ground beneath `protectedDirs` are left alone, and land never drops below
   * sea level. Returns true if anything changed.
   */
  carve(at: V3, radius: number, depth: number, protectedDirs: V3[]): boolean {
    const D = gridDirections();
    const c = norm(at);
    const ang = radius / this.radius;
    const reach = ang * 1.7;
    const cosReach = Math.cos(reach);
    const cosInner = Math.cos(FOOTPRINT_INNER / this.radius);
    const cosOuter = Math.cos(FOOTPRINT_OUTER / this.radius);
    const floor = this.hasWater ? 0.15 : -this.radius * 0.2;
    const touched: number[] = [];
    let changed = false;
    for (let i = 0; i < VERTEX_COUNT; i++) {
      const x = D[i * 3], y = D[i * 3 + 1], z = D[i * 3 + 2];
      const cd = x * c.x + y * c.y + z * c.z;
      if (cd < cosReach) continue;
      touched.push(i);
      const h = this.heights[i];
      if (this.hasWater && h <= 0) continue;
      const q = Math.acos(Math.min(1, cd)) / ang;
      let mask = 1;
      for (const p of protectedDirs) {
        const pd = x * p.x + y * p.y + z * p.z;
        if (pd <= cosOuter) continue;
        if (pd >= cosInner) mask = 0;
        else mask = Math.min(mask, (cosInner - pd) / (cosInner - cosOuter));
      }
      const burn = clamp(1.45 - q, 0, 1) * (0.35 + 0.65 * mask);
      if (burn > this.scorch[i]) this.scorch[i] = burn;
      if (q >= 1 || mask === 0) continue;
      const bowl = 1 - q * q;
      const next = Math.max(Math.min(h, floor), h - depth * bowl * Math.sqrt(bowl) * mask);
      if (next < h) {
        this.heights[i] = next;
        changed = true;
      }
    }
    for (const i of touched) this.computeNormal(i);
    return changed;
  }
}
