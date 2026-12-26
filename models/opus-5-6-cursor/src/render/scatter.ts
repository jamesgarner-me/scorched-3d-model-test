import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Planet } from '../sim/planet';
import { siteRoughness } from '../sim/planet';
import { createRng, range } from '../sim/rng';
import { dist, dot, norm, scale, v3, type Vec3 } from '../sim/vec';

function painted(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const colour = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colour.toArray(data, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  g.deleteAttribute('uv');
  if (g !== geo) geo.dispose();
  return g;
}

function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!;
  merged.computeVertexNormals();
  for (const p of parts) p.dispose();
  return merged;
}

const conifer = (): THREE.BufferGeometry =>
  join([
    painted(new THREE.CylinderGeometry(0.05, 0.07, 0.3, 5).translate(0, 0.12, 0), '#4a3524'),
    painted(new THREE.ConeGeometry(0.34, 0.6, 7).translate(0, 0.5, 0), '#4c7a42'),
    painted(new THREE.ConeGeometry(0.25, 0.52, 7).translate(0, 0.82, 0), '#578a4a'),
    painted(new THREE.ConeGeometry(0.15, 0.4, 7).translate(0, 1.12, 0), '#649a53'),
  ]);

const broadleaf = (): THREE.BufferGeometry =>
  join([
    painted(new THREE.CylinderGeometry(0.05, 0.08, 0.45, 5).translate(0, 0.2, 0), '#54402c'),
    painted(new THREE.IcosahedronGeometry(0.33, 1).scale(1, 0.85, 1).translate(0, 0.66, 0), '#86ad4c'),
    painted(new THREE.IcosahedronGeometry(0.22, 1).translate(0.2, 0.52, 0.1), '#749a42'),
  ]);

const boulder = (hex: string): THREE.BufferGeometry => {
  const g = new THREE.DodecahedronGeometry(0.4, 0).scale(1, 0.62, 0.84);
  return join([painted(g, hex)]);
};

/** Trees and rocks. Purely decorative: shots ignore them, blasts clear them. */
export class Scatter {
  readonly group = new THREE.Group();
  private readonly sets: { mesh: THREE.InstancedMesh; at: Vec3[] }[] = [];
  private readonly material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
  });

  constructor(private readonly planet: Planet) {
    const earth = planet.preset.id === 'earth';
    if (earth) {
      this.populate('pine', conifer(), 1500, 0.55, 1.15, (h, m) => h > 0.6 && h < 3.9 && m > 0.0);
      this.populate(
        'oak',
        broadleaf(),
        900,
        0.6,
        1.15,
        (h, m) => h > 0.45 && h < 2.4 && m > -0.18 && m < 0.2,
      );
      this.populate('rock', boulder('#7d766d'), 260, 0.4, 1.3, (h) => h > 0.2);
    } else {
      this.populate('rock', boulder('#7c3f29'), 900, 0.3, 1.5, () => true);
      this.populate('slab', boulder('#4a2a24'), 420, 0.3, 1.9, (_, m) => m < 0.05);
    }
  }

  private populate(
    name: string,
    geo: THREE.BufferGeometry,
    count: number,
    small: number,
    large: number,
    accept: (height: number, moisture: number) => boolean,
  ): void {
    const { planet } = this;
    const rng = createRng(`${planet.seed}:${name}`);
    const at: Vec3[] = [];
    const mesh = new THREE.InstancedMesh(geo, this.material, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const spin = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    const clear = Math.cos(5.4 / planet.radius);
    for (let tries = 0; tries < count * 14 && at.length < count; tries++) {
      const d = norm(v3(range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1)));
      const h = planet.heightDir(d);
      if (!accept(h, planet.moistureDir(d) + range(rng, -0.06, 0.06))) continue;
      if (planet.sites.some((s) => dot(s, d) > clear)) continue;
      if (name !== 'rock' && name !== 'slab' && siteRoughness(planet, d) > 1.6) continue;
      const p = scale(d, planet.radius + h - 0.04);
      const size = range(rng, small, large);
      q.setFromUnitVectors(Y, new THREE.Vector3(d.x, d.y, d.z));
      q.multiply(spin.setFromAxisAngle(Y, rng() * Math.PI * 2));
      m.compose(
        new THREE.Vector3(p.x, p.y, p.z),
        q,
        new THREE.Vector3(size, size * range(rng, 0.85, 1.2), size),
      );
      mesh.setMatrixAt(at.length, m);
      at.push(p);
    }
    mesh.count = at.length;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.sets.push({ mesh, at });
    this.group.add(mesh);
  }

  clear(point: Vec3, radius: number): void {
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { mesh, at } of this.sets) {
      let touched = false;
      at.forEach((p, i) => {
        if (dist(p, point) > radius * 1.25) return;
        mesh.setMatrixAt(i, gone);
        touched = true;
      });
      if (touched) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.sets) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}
