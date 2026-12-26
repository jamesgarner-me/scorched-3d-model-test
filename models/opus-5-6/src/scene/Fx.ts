import {
  BoxGeometry, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, Color, DynamicDrawUsage,
} from 'three';
import type { Planet } from '../sim/planet';
import type { V3 } from '../sim/vec';
import { NOISE_GLSL } from './haze';

const MAX = 2600;
const MAX_CHUNKS = 160;

interface Puff {
  life: number; ttl: number; p: Vector3; v: Vector3; s0: number; s1: number; rot: number;
  hot: Color; cold: Color; alpha: number; glow: number; drag: number; grav: number;
}
interface Chunk { life: number; p: Vector3; v: Vector3; spin: Vector3; q: Quaternion; size: number }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const FIRE = new Color('#ff8420').multiplyScalar(2.6);
const EMBER = new Color('#ff2e04').multiplyScalar(1.5);
const SMOKE = new Color('#2b2623');
const ASH = new Color('#6d6660');

/**
 * Pooled particles. One draw call: premultiplied blending lets each puff slide
 * from additive fire (glow 1) to ordinary smoke (glow 0).
 */
export class Fx {
  readonly mesh: Mesh;
  readonly chunks: InstancedMesh;
  private puffs: Puff[] = [];
  private bits: Chunk[] = [];
  private geo: InstancedBufferGeometry;
  private pos = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage);
  private col = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage);
  private misc = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(DynamicDrawUsage);
  private burning: { p: Vector3; up: Vector3; until: number; rate: number; carry: number }[] = [];
  private time = 0;
  private tmp = new Vector3();
  private mat4 = new Matrix4();
  private one = new Vector3();

  constructor(private planet: Planet, private dust: Color) {
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('iPos', this.pos);
    g.setAttribute('iCol', this.col);
    g.setAttribute('iMisc', this.misc);
    g.instanceCount = 0;
    this.geo = g;
    this.mesh = new Mesh(g, new ShaderMaterial({
      vertexShader: `attribute vec4 iPos; attribute vec4 iCol; attribute vec2 iMisc;
        varying vec2 vUv2; varying vec4 vCol; varying vec2 vMisc;
        void main() {
          vUv2 = position.xy * 2.0; vCol = iCol; vMisc = iMisc;
          float c = cos(iMisc.x), s = sin(iMisc.x);
          vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
          mv.xy += mat2(c, s, -s, c) * position.xy * iPos.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec2 vUv2; varying vec4 vCol; varying vec2 vMisc; ${NOISE_GLSL}
        void main() {
          float r = length(vUv2);
          float n = vfbm(vec3(vUv2 * 1.8, vMisc.x * 7.0));
          float a = smoothstep(1.0, 0.15, r + (n - 0.45) * 0.9) * vCol.a;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vCol.rgb * (0.65 + 0.75 * n), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb *= a;
          gl_FragColor.a = a * (1.0 - vMisc.y);
        }`,
      transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.chunks = new InstancedMesh(new BoxGeometry(1, 0.7, 0.8), new MeshStandardMaterial({ roughness: 1, color: dust }), MAX_CHUNKS);
    this.chunks.count = 0;
    this.chunks.castShadow = true;
    this.chunks.frustumCulled = false;
  }

  private puff(p: V3, v: Vector3, o: Partial<Puff> & { ttl: number; s0: number; s1: number }): void {
    if (this.puffs.length >= MAX) this.puffs.shift();
    this.puffs.push({
      life: 0, p: new Vector3(p.x, p.y, p.z), v, rot: rnd(0, 6.28),
      hot: SMOKE, cold: ASH, alpha: 0.6, glow: 0, drag: 1.5, grav: 0, ...o,
    });
  }
  private spray(up: Vector3, spread: number, speed: number): Vector3 {
    return new Vector3().randomDirection().multiplyScalar(spread).add(up).normalize().multiplyScalar(speed);
  }

  muzzle(p: V3, dir: V3): void {
    const d = new Vector3(dir.x, dir.y, dir.z);
    for (let i = 0; i < 26; i++) this.puff(p, this.spray(d, 0.35, rnd(2, 15)), { ttl: rnd(0.12, 0.35), s0: 0.7, s1: rnd(0.8, 1.8), hot: FIRE, cold: EMBER, glow: 1, alpha: 0.9, drag: 5 });
    for (let i = 0; i < 24; i++) this.puff(p, this.spray(d, 0.6, rnd(1, 6)), { ttl: rnd(0.8, 2), s0: 0.6, s1: rnd(1.6, 3.2), hot: ASH, cold: ASH, alpha: 0.35, drag: 2.5 });
  }

  trail(p: V3): void {
    this.puff(p, new Vector3().randomDirection().multiplyScalar(0.25), { ttl: 0.28, s0: 0.75, s1: 0.2, hot: FIRE, cold: EMBER, glow: 1, alpha: 0.8 });
    this.puff(p, new Vector3().randomDirection().multiplyScalar(0.3), { ttl: rnd(1.1, 1.9), s0: 0.35, s1: rnd(0.9, 1.5), hot: ASH, cold: ASH, alpha: 0.3 });
  }

  trailSmoke(p: V3, up: V3): void {
    this.puff(p, this.spray(new Vector3(up.x, up.y, up.z), 0.3, rnd(1, 2.2)), { ttl: rnd(1.5, 3), s0: 0.4, s1: rnd(1.4, 2.4), hot: SMOKE, cold: ASH, alpha: 0.4, drag: 0.4 });
  }

  explode(p: V3, scale = 1, dirt = true): void {
    const up = new Vector3(p.x, p.y, p.z).normalize();
    const k = Math.round(34 * scale);
    this.puff(p, new Vector3(), { ttl: 0.22, s0: 4 * scale, s1: 15 * scale, hot: FIRE, cold: FIRE, glow: 1, alpha: 0.75 });
    for (let i = 0; i < k * 1.5; i++) this.puff(p, this.spray(up, 1.1, rnd(1, 13) * scale), { ttl: rnd(0.3, 0.9), s0: 1.4 * scale, s1: rnd(2.5, 4.6) * scale, hot: FIRE, cold: EMBER, glow: 1, alpha: 0.75, drag: 3.5 });
    for (let i = 0; i < k; i++) this.puff(p, this.spray(up, 0.8, rnd(1.5, 8) * scale), { ttl: rnd(1.4, 3.6), s0: 1.5 * scale, s1: rnd(3, 5.4) * scale, hot: SMOKE, cold: ASH, alpha: 0.4, drag: 2.2, grav: -0.6 });
    if (!dirt) return;
    for (let i = 0; i < k * 1.6; i++) this.puff(p, this.spray(up, 0.75, rnd(5, 15) * scale), { ttl: rnd(0.8, 1.7), s0: 0.35, s1: rnd(0.8, 1.9), hot: this.dust, cold: this.dust, alpha: 0.85, drag: 0.8, grav: 13 });
    this.debris(p, up, 22, 0.32);
  }

  splash(p: V3): void {
    const up = new Vector3(p.x, p.y, p.z).normalize();
    const white = new Color('#e6f6ff');
    const blue = new Color('#9fd0e6');
    for (let i = 0; i < 110; i++) this.puff(p, this.spray(up, rnd(0.1, 0.6), rnd(4, 15)), { ttl: rnd(0.8, 1.7), s0: rnd(0.3, 0.7), s1: rnd(0.9, 2.2), hot: white, cold: blue, alpha: 0.6, drag: 0.5, grav: 14 });
    for (let i = 0; i < 40; i++) {
      const out = new Vector3().randomDirection();
      out.addScaledVector(up, -out.dot(up)).normalize().multiplyScalar(rnd(4, 8));
      this.puff(p, out.addScaledVector(up, 0.6), { ttl: rnd(0.8, 1.6), s0: 0.8, s1: 3, hot: white, cold: white, alpha: 0.35, drag: 1.8, grav: 1 });
    }
  }

  private debris(p: V3, up: Vector3, n: number, size: number): void {
    for (let i = 0; i < n; i++) {
      if (this.bits.length >= MAX_CHUNKS) this.bits.shift();
      this.bits.push({
        life: 0, p: new Vector3(p.x, p.y, p.z).addScaledVector(up, 0.6), v: this.spray(up, 0.9, rnd(5, 15)),
        spin: new Vector3().randomDirection().multiplyScalar(rnd(3, 12)), q: new Quaternion().random(), size: size * rnd(0.4, 1.4),
      });
    }
  }

  /** The match-ending sequence: staggered blasts, debris, then a lasting fire. */
  destroy(ground: V3, up: V3): void {
    const u = new Vector3(up.x, up.y, up.z);
    const p = new Vector3(ground.x, ground.y, ground.z);
    this.explode(p.clone().addScaledVector(u, 1), 1.9);
    this.debris(p, u, 50, 0.6);
    this.queue.push(...[0.4, 0.75, 1.35].map((d) => ({ at: this.time + d, p: p.clone().add(new Vector3().randomDirection().multiplyScalar(1.4)).addScaledVector(u, 1.2), s: rnd(0.8, 1.2) })));
    this.burning.push({ p: p.addScaledVector(u, 0.9), up: u, until: this.time + 600, rate: 42, carry: 0 });
  }
  private queue: { at: number; p: Vector3; s: number }[] = [];

  update(dt: number): void {
    this.time += dt;
    for (const q of this.queue.filter((x) => x.at <= this.time)) this.explode(q.p, q.s, false);
    this.queue = this.queue.filter((x) => x.at > this.time);
    for (const b of this.burning) {
      b.carry += dt * b.rate;
      while (b.carry > 1) {
        b.carry--;
        const at = this.tmp.randomDirection().multiplyScalar(0.8).add(b.p).clone();
        this.puff(at, this.spray(b.up, 0.3, rnd(1.5, 3.5)), { ttl: rnd(0.5, 1.1), s0: 2, s1: 0.5, hot: FIRE, cold: EMBER, glow: 1, alpha: 0.75, drag: 0.5 });
        if (Math.random() < 0.3) this.puff(at, this.spray(b.up, 0.25, rnd(2, 4)), { ttl: rnd(2.5, 5), s0: 0.9, s1: rnd(3, 5), hot: SMOKE, cold: SMOKE, alpha: 0.4, drag: 0.4 });
      }
    }
    if (dt > 0) this.puffs = this.puffs.filter((p) => (p.life += dt) < p.ttl);
    let i = 0;
    // Smoke and dirt first so fire always glows through them.
    for (const pass of [0, 1]) for (const p of this.puffs) {
      if (p.glow !== pass) continue;
      const up = this.tmp.copy(p.p).normalize();
      p.v.addScaledVector(up, -p.grav * dt).multiplyScalar(Math.exp(-p.drag * dt));
      p.p.addScaledVector(p.v, dt);
      const t = p.life / p.ttl;
      const e = 1 - (1 - t) * (1 - t);
      this.pos.setXYZW(i, p.p.x, p.p.y, p.p.z, p.s0 + (p.s1 - p.s0) * e);
      this.col.setXYZW(i, p.hot.r + (p.cold.r - p.hot.r) * t, p.hot.g + (p.cold.g - p.hot.g) * t, p.hot.b + (p.cold.b - p.hot.b) * t, p.alpha * Math.min(1, t * 12) * (1 - t * t));
      this.misc.setXY(i, p.rot + t * 0.5, p.glow);
      i++;
    }
    this.geo.instanceCount = i;
    this.pos.needsUpdate = this.col.needsUpdate = this.misc.needsUpdate = true;

    this.bits = this.bits.filter((c) => (c.life += dt) < 4);
    this.bits.forEach((c, k) => {
      const up = this.tmp.copy(c.p).normalize();
      const floor = this.planet.radius + this.planet.heightAt(c.p.x, c.p.y, c.p.z) + c.size * 0.3;
      if (c.p.length() > floor || c.v.dot(up) > 0) {
        c.v.addScaledVector(up, -14 * dt);
        c.p.addScaledVector(c.v, dt);
        const a = c.spin.length() * dt;
        if (a > 0) c.q.premultiply(new Quaternion().setFromAxisAngle(c.spin.clone().normalize(), a));
      }
      this.mat4.compose(c.p, c.q, this.one.setScalar(c.size * Math.min(1, (4 - c.life) * 2)));
      this.chunks.setMatrixAt(k, this.mat4);
    });
    this.chunks.count = this.bits.length;
    this.chunks.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.chunks.geometry.dispose();
    (this.chunks.material as MeshStandardMaterial).dispose();
  }
}
