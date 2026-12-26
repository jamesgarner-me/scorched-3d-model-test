import { BufferAttribute, BufferGeometry, Color, Sphere, Vector3 } from 'three';
import { createNoise, fbm } from '../sim/noise';
import { GRID, gridDirections, vertexIndex, type Planet } from '../sim/planet';
import { Rng } from '../sim/rng';
import { smoothstep, type V3 } from '../sim/vec';

const TILES = 4;
const Q = GRID / TILES;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const E = {
  deep: rgb('#2a4a52'), sand: rgb('#d3bd86'), grass: rgb('#6a9440'), lush: rgb('#3f7434'),
  dry: rgb('#a68b4f'), rock: rgb('#7d7064'), cliff: rgb('#5d534b'), snow: rgb('#f4f8ff'), burnt: rgb('#241a13'), dug: rgb('#6b4a30'),
};
const M = {
  low: rgb('#8a3d22'), rust: rgb('#bd5e32'), pale: rgb('#dc9a66'), dark: rgb('#5b2c20'),
  rock: rgb('#80452f'), frost: rgb('#f0ddd0'), burnt: rgb('#231310'), dug: rgb('#6a2d1a'),
};

/** Colours one vertex from height, steepness and climate noise. */
export function createPainter(planet: Planet): (i: number) => RGB {
  const n = createNoise(new Rng(planet.seed, 'paint'));
  const D = gridDirections();
  const N = planet.normals;
  return (i) => {
    const x = D[i * 3], y = D[i * 3 + 1], z = D[i * 3 + 2];
    const h = planet.heights[i];
    const up = x * N[i * 3] + y * N[i * 3 + 1] + z * N[i * 3 + 2];
    const steep = 1 - up;
    const a = fbm(n, x * 2.4, y * 2.4, z * 2.4, 3);
    const b = n(x * 13, y * 13, z * 13);
    let c: RGB;
    let burnt: RGB;
    let dug: RGB;
    if (planet.preset === 'earth') {
      const wet = smoothstep(-0.35, 0.4, a + b * 0.15 - Math.abs(y) * 0.1);
      c = mix(E.dry, mix(E.grass, E.lush, smoothstep(0.45, 0.95, wet)), smoothstep(0.15, 0.55, wet));
      c = mix(E.sand, c, smoothstep(0.35, 0.95, h + b * 0.2));
      c = mix(c, E.rock, smoothstep(3.6, 6, h + b));
      c = mix(c, E.cliff, smoothstep(0.13, 0.3, steep));
      const snowLine = 6.3 - Math.abs(y) * 3.4;
      c = mix(c, E.snow, smoothstep(snowLine, snowLine + 1.3, h + b * 0.9 + a) * (1 - smoothstep(0.28, 0.5, steep)));
      if (h < 0) c = mix(E.sand, E.deep, smoothstep(0, 2.6, -h));
      burnt = E.burnt;
      dug = E.dug;
    } else {
      c = mix(M.rust, M.pale, smoothstep(0, 0.65, a + b * 0.12));
      c = mix(c, M.dark, smoothstep(0.1, 0.7, -a + b * 0.18) * 0.75);
      c = mix(c, M.low, smoothstep(1, -4, h) * 0.6);
      c = mix(c, M.rock, smoothstep(0.08, 0.25, steep) * 0.85);
      const strata = 0.5 + 0.5 * Math.sin(h * 5.5 + a * 3);
      c = mix(c, M.pale, strata * smoothstep(0.05, 0.2, steep) * 0.35);
      c = mix(c, M.frost, smoothstep(0.86, 0.93, Math.abs(y) + b * 0.03) * 0.85);
      burnt = M.burnt;
      dug = M.dug;
    }
    const s = planet.scorch[i];
    if (s > 0) c = mix(mix(c, dug, Math.min(1, s * 1.8)), burnt, smoothstep(0.55, 1.2, s + b * 0.25) * 0.85);
    return c;
  };
}

export interface TerrainTile { geometry: BufferGeometry; vertices: Int32Array; center: Vector3; radius: number }

let sharedIndex: BufferAttribute | null = null;
function tileIndex(): BufferAttribute {
  if (sharedIndex) return sharedIndex;
  const row = Q + 1;
  const idx = new Uint16Array(Q * Q * 6);
  let k = 0;
  for (let j = 0; j < Q; j++) {
    for (let i = 0; i < Q; i++) {
      const a = j * row + i;
      idx.set([a, a + 1, a + row + 1, a, a + row + 1, a + row], k);
      k += 6;
    }
  }
  sharedIndex = new BufferAttribute(idx, 1);
  return sharedIndex;
}

export function buildTerrain(planet: Planet, paint: (i: number) => RGB): TerrainTile[] {
  const tiles: TerrainTile[] = [];
  const row = Q + 1;
  for (let f = 0; f < 6; f++) {
    for (let tj = 0; tj < TILES; tj++) {
      for (let ti = 0; ti < TILES; ti++) {
        const vertices = new Int32Array(row * row);
        for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) vertices[j * row + i] = vertexIndex(f, ti * Q + i, tj * Q + j);
        const geometry = new BufferGeometry();
        for (const name of ['position', 'normal', 'color']) geometry.setAttribute(name, new BufferAttribute(new Float32Array(row * row * 3), 3));
        geometry.setIndex(tileIndex());
        const tile: TerrainTile = { geometry, vertices, center: new Vector3(), radius: 0 };
        writeTile(planet, tile, paint);
        geometry.computeBoundingSphere();
        tile.center.copy(geometry.boundingSphere!.center);
        tile.radius = geometry.boundingSphere!.radius + 3;
        geometry.boundingSphere = new Sphere(tile.center.clone(), tile.radius);
        tiles.push(tile);
      }
    }
  }
  return tiles;
}

function writeTile(planet: Planet, tile: TerrainTile, paint: (i: number) => RGB): void {
  const D = gridDirections();
  const pos = tile.geometry.getAttribute('position') as BufferAttribute;
  const nor = tile.geometry.getAttribute('normal') as BufferAttribute;
  const col = tile.geometry.getAttribute('color') as BufferAttribute;
  tile.vertices.forEach((i, k) => {
    const r = planet.radius + planet.heights[i];
    pos.setXYZ(k, D[i * 3] * r, D[i * 3 + 1] * r, D[i * 3 + 2] * r);
    nor.setXYZ(k, planet.normals[i * 3], planet.normals[i * 3 + 1], planet.normals[i * 3 + 2]);
    const c = paint(i);
    col.setXYZ(k, c[0], c[1], c[2]);
  });
  pos.needsUpdate = nor.needsUpdate = col.needsUpdate = true;
}

/** Re-upload only the tiles a crater reached. */
export function updateTerrain(planet: Planet, tiles: TerrainTile[], paint: (i: number) => RGB, at: V3, reach: number): void {
  for (const t of tiles) {
    if (Math.hypot(t.center.x - at.x, t.center.y - at.y, t.center.z - at.z) < t.radius + reach) writeTile(planet, t, paint);
  }
}

/** Water surface over every submerged cell, carrying depth for colour and foam. */
export function buildWater(planet: Planet): BufferGeometry {
  const D = gridDirections();
  const remap = new Map<number, number>();
  const pos: number[] = [];
  const depth: number[] = [];
  const index: number[] = [];
  const slot = (i: number): number => {
    let k = remap.get(i);
    if (k === undefined) {
      k = depth.length;
      remap.set(i, k);
      pos.push(D[i * 3] * planet.radius, D[i * 3 + 1] * planet.radius, D[i * 3 + 2] * planet.radius);
      depth.push(-planet.heights[i]);
    }
    return k;
  };
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = vertexIndex(f, i, j), b = vertexIndex(f, i + 1, j), c = vertexIndex(f, i + 1, j + 1), d = vertexIndex(f, i, j + 1);
        const H = planet.heights;
        if (H[a] >= 0 && H[b] >= 0 && H[c] >= 0 && H[d] >= 0) continue;
        const A = slot(a), B = slot(b), C = slot(c), E2 = slot(d);
        index.push(A, B, C, A, C, E2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const n = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i++) n[i] = pos[i] / planet.radius;
  g.setAttribute('normal', new BufferAttribute(n, 3));
  g.setAttribute('aDepth', new BufferAttribute(new Float32Array(depth), 1));
  g.setIndex(index);
  return g;
}
