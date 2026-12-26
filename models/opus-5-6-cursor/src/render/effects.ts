import * as THREE from 'three';
import type { Planet } from '../sim/planet';
import { NOISE_GLSL } from './atmosphere';

interface Spawn {
  at: THREE.Vector3;
  velocity: THREE.Vector3;
  colour: THREE.Color;
  size: number;
  grow: number;
  life: number;
  alpha: number;
  /** Fraction of planet gravity felt; negative values make smoke rise. */
  weight: number;
  drag: number;
}

/** Fixed-size particle pool drawn as soft sprites. */
class Particles {
  readonly points: THREE.Points;
  private readonly position: Float32Array;
  private readonly tint: Float32Array;
  private readonly shape: Float32Array;
  private readonly velocity: Float32Array;
  private readonly state: Float32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private cursor = 0;
  private live = false;

  constructor(
    private readonly capacity: number,
    glowing: boolean,
    sun: THREE.Vector3,
  ) {
    this.position = new Float32Array(capacity * 3);
    this.tint = new Float32Array(capacity * 3);
    this.shape = new Float32Array(capacity * 3);
    this.velocity = new Float32Array(capacity * 3);
    // age, life, size, grow, alpha, weight, drag
    this.state = new Float32Array(capacity * 7);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    this.geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tint, 3));
    this.geometry.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 3));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 }, uSun: { value: sun } },
      transparent: true,
      depthWrite: false,
      blending: glowing ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aTint;
        attribute vec3 aShape;
        uniform float uScale;
        uniform vec3 uSun;
        varying vec3 vTint;
        varying vec3 vSun;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vTint = aTint;
          vAlpha = aShape.y;
          vSeed = aShape.z;
          vSun = (viewMatrix * vec4(uSun, 0.0)).xyz;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aShape.y <= 0.0 ? 0.0 : min(aShape.x * uScale / max(-mv.z, 0.1), 900.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vTint;
        varying vec3 vSun;
        varying float vAlpha;
        varying float vSeed;
        ${NOISE_GLSL}
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0 || vAlpha <= 0.0) discard;
          ${
            glowing
              ? 'float a = pow(1.0 - r, 1.8) * vAlpha; vec3 col = vTint * (1.0 + 1.6 * pow(1.0 - r, 4.0));'
              : `float n = vnoise(vec3(p * 2.2, vSeed * 40.0)) * 0.65 + vnoise(vec3(p * 5.0, vSeed * 40.0 + 9.0)) * 0.35;
                 float a = smoothstep(0.0, 0.55, (1.0 - r) + (n - 0.55) * 0.75) * vAlpha * (1.0 - smoothstep(0.8, 1.0, r));
                 vec3 nrm = vec3(p.x, -p.y, sqrt(max(0.0, 1.0 - r * r)));
                 vec3 col = vTint * (0.5 + 0.75 * max(dot(nrm, vSun), 0.0) + 0.25 * n);`
          }
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = glowing ? 5 : 4;
  }

  spawn(s: Spawn): void {
    const i = this.cursor;
    this.cursor = (i + 1) % this.capacity;
    s.at.toArray(this.position, i * 3);
    s.velocity.toArray(this.velocity, i * 3);
    s.colour.toArray(this.tint, i * 3);
    this.shape[i * 3] = s.size;
    this.shape[i * 3 + 1] = s.alpha;
    this.shape[i * 3 + 2] = Math.random();
    this.state.set([0, s.life, s.size, s.grow, s.alpha, s.weight, s.drag], i * 7);
    this.live = true;
  }

  update(dt: number, gravity: number, viewScale: number): void {
    this.material.uniforms.uScale.value = viewScale;
    if (!this.live) return;
    const { position: p, velocity: v, state: s, shape } = this;
    let alive = false;
    for (let i = 0; i < this.capacity; i++) {
      const o = i * 7;
      const life = s[o + 1];
      if (life <= 0) continue;
      s[o] += dt;
      const t = s[o] / life;
      const k = i * 3;
      if (t >= 1) {
        s[o + 1] = 0;
        shape[k + 1] = 0;
        continue;
      }
      alive = true;
      const r = Math.hypot(p[k], p[k + 1], p[k + 2]);
      const g = (gravity * s[o + 5] * dt) / r;
      const drag = Math.exp(-s[o + 6] * dt);
      for (let a = 0; a < 3; a++) {
        v[k + a] = (v[k + a] - p[k + a] * g) * drag;
        p[k + a] += v[k + a] * dt;
      }
      shape[k] = s[o + 2] * (1 + s[o + 3] * Math.sqrt(t));
      shape[k + 1] = s[o + 4] * Math.min(1, t * 14) * (1 - t) ** 1.3;
    }
    this.live = alive;
    for (const name of ['position', 'aTint', 'aShape']) this.geometry.attributes[name].needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

interface Chunk {
  p: THREE.Vector3;
  v: THREE.Vector3;
  axis: THREE.Vector3;
  angle: number;
  spin: number;
  size: number;
  life: number;
}

interface Ring {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  age: number;
  life: number;
  reach: number;
  alpha: number;
}

const FIRE = ['#fff1c2', '#ffc45e', '#ff8a2a', '#e8481c'].map((h) => new THREE.Color(h));
const SOOT = new THREE.Color('#1d1a18');
const ASH = new THREE.Color('#4a4541');
const SPRAY = new THREE.Color('#e6f2f6');

const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

/** Every transient visual: muzzle flash, trail, blast, splash, debris and wreck fires. */
export class Effects {
  readonly group = new THREE.Group();
  /** Camera trauma in [0, 1]; the camera rig reads it and it decays here. */
  trauma = 0;
  private readonly glow: Particles;
  private readonly smoke: Particles;
  private readonly light = new THREE.PointLight('#ffb765', 0, 46, 1.6);
  private readonly debris: THREE.InstancedMesh;
  private readonly chunks: Chunk[] = [];
  private readonly rings: Ring[] = [];
  private readonly ringGeo = new THREE.RingGeometry(0.86, 1, 72);
  private wreck: { at: THREE.Vector3; up: THREE.Vector3; age: number; due: number } | null = null;
  private trailFrom: THREE.Vector3 | null = null;
  private readonly soil: THREE.Color;

  constructor(
    private readonly planet: Planet,
    sun: THREE.Vector3,
  ) {
    this.glow = new Particles(900, true, sun);
    this.smoke = new Particles(1100, false, sun);
    this.soil = new THREE.Color(planet.preset.id === 'earth' ? '#6d543a' : '#a35a38');
    const max = 110;
    this.debris = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({
        color: this.soil.clone().multiplyScalar(0.55),
        roughness: 1,
        flatShading: true,
      }),
      max,
    );
    this.debris.count = 0;
    this.debris.frustumCulled = false;
    this.debris.castShadow = true;
    this.group.add(this.glow.points, this.smoke.points, this.light, this.debris);
  }

  private scatter(up: THREE.Vector3, spread: number): THREE.Vector3 {
    const v = new THREE.Vector3().randomDirection();
    if (v.dot(up) < 0) v.addScaledVector(up, -2 * v.dot(up));
    return v.lerp(up, 1 - spread).normalize();
  }

  private flash(at: THREE.Vector3, up: THREE.Vector3, power: number): void {
    this.light.position.copy(at).addScaledVector(up, 1.6);
    this.light.intensity = power;
  }

  private ring(
    at: THREE.Vector3,
    up: THREE.Vector3,
    colour: string,
    reach: number,
    life: number,
    alpha: number,
  ): void {
    const mesh = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({
        color: colour,
        transparent: true,
        opacity: alpha,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.position.copy(at).addScaledVector(up, 0.35);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
    mesh.scale.setScalar(0.01);
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.rings.push({ mesh, age: 0, life, reach, alpha });
  }

  muzzle(at: THREE.Vector3, dir: THREE.Vector3): void {
    this.flash(at, dir, 160);
    this.trauma = Math.min(1, this.trauma + 0.22);
    this.trailFrom = at.clone();
    for (let i = 0; i < 26; i++) {
      const v = this.scatter(dir, 0.25).multiplyScalar(rand(3, 15));
      this.glow.spawn({
        at,
        velocity: v,
        colour: FIRE[i % 3],
        size: rand(0.4, 1.1),
        grow: 1.2,
        life: rand(0.12, 0.34),
        alpha: 0.9,
        weight: 0,
        drag: 5,
      });
    }
    for (let i = 0; i < 22; i++) {
      const v = this.scatter(dir, 0.45).multiplyScalar(rand(1, 7));
      this.smoke.spawn({
        at,
        velocity: v,
        colour: ASH,
        size: rand(0.5, 1),
        grow: 2.4,
        life: rand(0.9, 2.2),
        alpha: 0.38,
        weight: -0.04,
        drag: 2.6,
      });
    }
  }

  trail(at: THREE.Vector3): void {
    const from = this.trailFrom ?? at.clone();
    const gap = from.distanceTo(at);
    const n = Math.min(12, Math.floor(gap / 0.34));
    if (n < 1) return;
    for (let i = 1; i <= n; i++) {
      const p = from.clone().lerp(at, i / n);
      this.smoke.spawn({
        at: p,
        velocity: new THREE.Vector3().randomDirection().multiplyScalar(0.12),
        colour: ASH,
        size: 0.26,
        grow: 2.2,
        life: rand(1.7, 2.6),
        alpha: 0.36,
        weight: -0.01,
        drag: 1,
      });
    }
    this.glow.spawn({
      at: at.clone(),
      velocity: new THREE.Vector3(),
      colour: FIRE[1],
      size: 0.75,
      grow: -0.5,
      life: 0.16,
      alpha: 0.75,
      weight: 0,
      drag: 0,
    });
    this.trailFrom = at.clone();
  }

  blast(at: THREE.Vector3, size: number): void {
    const up = at.clone().normalize();
    const p = at.clone().addScaledVector(up, 0.3);
    this.trailFrom = null;
    this.flash(p, up, 420 * size);
    this.trauma = Math.min(1, this.trauma + 0.42 * size);
    this.ring(at, up, '#ffd9a0', 7.5 * size, 0.55, 0.55);
    for (let i = 0; i < 70 * size; i++) {
      const v = this.scatter(up, 0.9).multiplyScalar(rand(1, 9) * size);
      this.glow.spawn({
        at: p,
        velocity: v,
        colour: FIRE[i % 4],
        size: rand(1.0, 2.9) * size,
        grow: 0.9,
        life: rand(0.25, 0.85),
        alpha: 0.75,
        weight: -0.1,
        drag: 3.6,
      });
    }
    for (let i = 0; i < 46 * size; i++) {
      const v = this.scatter(up, 0.8).multiplyScalar(rand(8, 21) * size ** 0.5);
      this.glow.spawn({
        at: p,
        velocity: v,
        colour: FIRE[1 + (i % 2)],
        size: rand(0.12, 0.3),
        grow: -0.6,
        life: rand(0.6, 1.7),
        alpha: 1,
        weight: 1,
        drag: 0.5,
      });
    }
    for (let i = 0; i < 48 * size; i++) {
      const v = this.scatter(up, 0.85).multiplyScalar(rand(1.2, 7.5) * size);
      this.smoke.spawn({
        at: p,
        velocity: v,
        colour: i % 3 ? SOOT : ASH,
        size: rand(1.1, 2.4) * size,
        grow: 1.7,
        life: rand(1.6, 4),
        alpha: 0.5,
        weight: -0.09,
        drag: 2.3,
      });
    }
    for (let i = 0; i < 54 * size; i++) {
      const v = this.scatter(up, 0.62).multiplyScalar(rand(3, 11) * size ** 0.6);
      this.smoke.spawn({
        at: p,
        velocity: v,
        colour: this.soil,
        size: rand(0.5, 1.5) * size,
        grow: 1.5,
        life: rand(0.9, 2.3),
        alpha: 0.72,
        weight: 0.55,
        drag: 1.1,
      });
    }
    this.throwDebris(p, up, Math.round(26 * size), 1);
  }

  splash(at: THREE.Vector3): void {
    const up = at.clone().normalize();
    this.trailFrom = null;
    this.trauma = Math.min(1, this.trauma + 0.16);
    this.flash(at, up, 60);
    this.ring(at, up, '#f2fbff', 4.2, 1.3, 0.6);
    this.ring(at, up, '#d5edf5', 7.5, 2.3, 0.35);
    for (let i = 0; i < 90; i++) {
      const v = this.scatter(up, i < 45 ? 0.16 : 0.45).multiplyScalar(rand(4, i < 45 ? 16 : 9));
      this.smoke.spawn({
        at,
        velocity: v,
        colour: SPRAY,
        size: rand(0.25, 0.8),
        grow: 1.1,
        life: rand(0.8, 2.1),
        alpha: 0.75,
        weight: 1,
        drag: 0.5,
      });
    }
    for (let i = 0; i < 26; i++) {
      const v = this.scatter(up, 0.95).multiplyScalar(rand(1, 5));
      this.smoke.spawn({
        at,
        velocity: v,
        colour: SPRAY,
        size: rand(1, 2),
        grow: 1.6,
        life: rand(0.9, 1.9),
        alpha: 0.28,
        weight: 0.1,
        drag: 2.2,
      });
    }
  }

  destroy(at: THREE.Vector3): void {
    const up = at.clone().normalize();
    this.blast(at, 2);
    this.ring(at, up, '#ffb35c', 21, 1.1, 0.5);
    this.trauma = 1;
    this.throwDebris(at.clone().addScaledVector(up, 1), up, 40, 1.35);
    this.wreck = { at: at.clone(), up, age: 0, due: 0 };
  }

  private throwDebris(at: THREE.Vector3, up: THREE.Vector3, count: number, force: number): void {
    for (let i = 0; i < count; i++) {
      if (this.chunks.length >= this.debris.instanceMatrix.count) this.chunks.shift();
      this.chunks.push({
        p: at.clone(),
        v: this.scatter(up, 0.72).multiplyScalar(rand(4, 13) * force),
        axis: new THREE.Vector3().randomDirection(),
        angle: 0,
        spin: rand(3, 13),
        size: rand(0.06, 0.28),
        life: rand(2.2, 4.4),
      });
    }
  }

  update(dt: number, gravity: number, viewScale: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 0.85);
    this.light.intensity *= Math.exp(-dt * 7);
    if (this.wreck) this.burn(this.wreck, dt);
    this.glow.update(dt, gravity, viewScale);
    this.smoke.update(dt, gravity, viewScale);

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = r.age / r.life;
      if (t >= 1) {
        this.group.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      r.mesh.scale.setScalar(Math.max(0.01, r.reach * (1 - (1 - t) ** 2.4)));
      r.mesh.material.opacity = r.alpha * (1 - t) ** 1.5;
    }
    this.updateDebris(dt, gravity);
  }

  private burn(w: NonNullable<Effects['wreck']>, dt: number): void {
    w.age += dt;
    w.due += dt;
    const fierce = Math.max(0.28, 1 - w.age / 9);
    if (w.age < 1.6 && Math.random() < dt * 3) this.light.intensity = Math.max(this.light.intensity, 170);
    while (w.due > 0.035) {
      w.due -= 0.035;
      const at = w.at
        .clone()
        .addScaledVector(w.up, 0.35)
        .add(new THREE.Vector3().randomDirection().multiplyScalar(0.7));
      const rise = w.up
        .clone()
        .multiplyScalar(rand(1.4, 3.4))
        .add(new THREE.Vector3().randomDirection().multiplyScalar(0.5));
      if (Math.random() < 0.85 * fierce + 0.1) {
        this.glow.spawn({
          at,
          velocity: rise,
          colour: FIRE[1 + Math.floor(Math.random() * 3)],
          size: rand(0.6, 1.5) * (0.5 + fierce * 0.6),
          grow: -0.45,
          life: rand(0.4, 0.95),
          alpha: 0.6,
          weight: -0.1,
          drag: 0.8,
        });
      }
      if (Math.random() < 0.55) {
        this.smoke.spawn({
          at: at.addScaledVector(w.up, 0.8),
          velocity: rise.multiplyScalar(0.9),
          colour: SOOT,
          size: rand(0.7, 1.4),
          grow: 2.8,
          life: rand(2.4, 4.6),
          alpha: 0.5,
          weight: -0.07,
          drag: 0.5,
        });
      }
    }
  }

  private updateDebris(dt: number, gravity: number): void {
    if (this.chunks.length === 0 && this.debris.count === 0) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.chunks.splice(i, 1);
        continue;
      }
      const r = c.p.length();
      const ground = this.planet.radius + this.planet.heightAt(c.p.x, c.p.y, c.p.z) + c.size * 0.4;
      if (r <= ground) {
        const up = c.p.clone().divideScalar(r);
        const into = c.v.dot(up);
        c.p.setLength(ground);
        if (into < 0) {
          c.v.addScaledVector(up, -into * 1.35).multiplyScalar(0.55);
          c.spin *= 0.55;
        }
      }
      c.v.addScaledVector(c.p, (-gravity * dt) / r);
      c.p.addScaledVector(c.v, dt);
      c.angle += c.spin * dt;
    }
    this.debris.count = this.chunks.length;
    this.chunks.forEach((c, i) => {
      const s = c.size * Math.min(1, c.life * 1.6);
      m.compose(c.p, q.setFromAxisAngle(c.axis, c.angle), new THREE.Vector3(s, s * 0.7, s * 1.2));
      this.debris.setMatrixAt(i, m);
    });
    this.debris.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.glow.dispose();
    this.smoke.dispose();
    this.debris.geometry.dispose();
    (this.debris.material as THREE.Material).dispose();
    this.debris.dispose();
    for (const r of this.rings) r.mesh.material.dispose();
    this.ringGeo.dispose();
    this.light.dispose();
  }
}
