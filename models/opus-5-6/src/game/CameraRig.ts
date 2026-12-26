import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Planet } from '../sim/planet';
import type { V3 } from '../sim/vec';

interface Pose { target: Vector3; fwd: Vector3; pitch: number; dist: number }

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Orbit camera for a small round world. "Up" is wherever the target stands, and
 * zooming out hands over smoothly from orbiting a spot to spinning the globe.
 */
export class CameraRig {
  readonly cur: Pose = { target: new Vector3(0, 80, 0), fwd: new Vector3(0, 0, -1), pitch: 0.4, dist: 200 };
  readonly goal: Pose = { target: new Vector3(0, 80, 0), fwd: new Vector3(0, 0, -1), pitch: 0.4, dist: 200 };
  /** Smoothing speed the rig eases toward. */
  rate = 3;
  shake = 0;
  private curRate = 3;
  private up = new Vector3();
  private q = new Quaternion();
  private t1 = new Vector3();
  private t2 = new Vector3();
  private m = new Matrix4();

  constructor(private planet: Planet) {}

  set(target: V3, fwd: V3 | null, pitch: number, dist: number): void {
    const g = this.goal;
    this.moveTarget(g, this.t2.set(target.x, target.y, target.z));
    if (fwd) g.fwd.set(fwd.x, fwd.y, fwd.z);
    this.tidy(g);
    g.pitch = pitch;
    g.dist = dist;
  }

  /** Jump straight to the goal. */
  snap(): void {
    this.cur.target.copy(this.goal.target);
    this.cur.fwd.copy(this.goal.fwd);
    this.cur.pitch = this.goal.pitch;
    this.cur.dist = this.goal.dist;
    this.curRate = this.rate;
  }

  /** Carry the heading along when the target slides over the surface. */
  private moveTarget(p: Pose, to: Vector3): void {
    const a = this.t1.copy(p.target).normalize();
    const b = this.up.copy(to).normalize();
    p.fwd.applyQuaternion(this.q.setFromUnitVectors(a, b));
    p.target.copy(to);
  }

  private tidy(p: Pose): void {
    const up = this.up.copy(p.target).normalize();
    p.fwd.addScaledVector(up, -p.fwd.dot(up));
    if (p.fwd.lengthSq() < 1e-6) p.fwd.set(up.y, up.z, up.x).addScaledVector(up, -(up.y * up.x + up.z * up.y + up.x * up.z));
    p.fwd.normalize();
  }

  private globe(dist: number): number {
    return smooth(0.9, 2.3, dist / this.planet.radius);
  }

  orbit(dx: number, dy: number): void {
    const g = this.goal;
    const far = this.globe(g.dist);
    const up = this.up.copy(g.target).normalize();
    g.fwd.applyQuaternion(this.q.setFromAxisAngle(up, -dx * 0.005 * (1 - far)));
    g.pitch = Math.min(1.5, Math.max(0.04, g.pitch + dy * 0.004 * (1 - far)));
    if (far > 0) this.pan(dx * far * 1.4, dy * far * 1.4);
    this.rate = 16;
  }

  pan(dx: number, dy: number): void {
    const g = this.goal;
    const up = this.t1.copy(g.target).normalize().clone();
    const right = new Vector3().crossVectors(g.fwd, up);
    const k = Math.min(0.0045, (g.dist * 0.0014) / this.planet.radius);
    const move = right.multiplyScalar(-dx).addScaledVector(g.fwd, dy);
    const amount = move.length() * k;
    if (amount < 1e-7) return;
    const axis = new Vector3().crossVectors(up, move).normalize();
    this.q.setFromAxisAngle(axis, amount);
    g.target.applyQuaternion(this.q);
    g.fwd.applyQuaternion(this.q);
    const d = this.t1.copy(g.target).normalize();
    g.target.copy(d).multiplyScalar(this.planet.radius + Math.max(0, this.planet.heightAt(d.x, d.y, d.z)) + 1.5);
    this.tidy(g);
    this.rate = 16;
  }

  zoom(delta: number): void {
    const g = this.goal;
    g.dist = Math.min(this.planet.radius * 3.4, Math.max(6, g.dist * Math.exp(delta * 0.0012)));
    this.rate = 12;
  }

  /** Lowest pitch at or above `pitch` that can see the target past the terrain. */
  clearPitch(target: V3, fwd: V3, pitch: number, dist: number): number {
    const t = new Vector3(target.x, target.y, target.z);
    const up = t.clone().normalize();
    const f = new Vector3(fwd.x, fwd.y, fwd.z);
    f.addScaledVector(up, -f.dot(up)).normalize();
    for (let p = pitch; p < 1.3; p += 0.08) {
      let ok = true;
      for (let s = 0.2; s <= 1.01 && ok; s += 0.1) {
        const c = t.clone().addScaledVector(f, -Math.cos(p) * dist * s).addScaledVector(up, Math.sin(p) * dist * s);
        ok = c.length() > this.planet.radius + this.planet.heightAt(c.x, c.y, c.z) + 0.8;
      }
      if (ok) return p;
    }
    return 1.3;
  }

  update(dt: number, camera: PerspectiveCamera): void {
    const c = this.cur;
    const g = this.goal;
    this.curRate += (this.rate - this.curRate) * (1 - Math.exp(-dt * 8));
    const k = 1 - Math.exp(-dt * this.curRate);

    // Travel around the planet, never through it.
    const rc = c.target.length();
    const rg = g.target.length();
    const dc = c.target.clone().multiplyScalar(1 / rc);
    const dg = g.target.clone().multiplyScalar(1 / rg);
    const turn = new Quaternion().setFromUnitVectors(dc, dg);
    const part = new Quaternion().slerp(turn, k);
    dc.applyQuaternion(part).normalize();
    c.fwd.applyQuaternion(part);
    c.target.copy(dc).multiplyScalar(rc + (rg - rc) * k);
    // Heading: compare in the goal's tangent plane and turn the short way.
    const ahead = c.fwd.clone().applyQuaternion(turn.setFromUnitVectors(dc, dg));
    const ang = Math.atan2(this.t1.crossVectors(ahead, g.fwd).dot(dg), ahead.dot(g.fwd));
    c.fwd.applyQuaternion(this.q.setFromAxisAngle(dc, ang * k));
    this.tidy(c);
    c.pitch += (g.pitch - c.pitch) * k;
    c.dist *= Math.pow(g.dist / c.dist, k);

    const far = this.globe(c.dist);
    const pitch = c.pitch + (1.35 - c.pitch) * far;
    const up = this.up.copy(c.target).normalize();
    const sin = Math.sin(pitch);
    const cos = Math.cos(pitch);
    camera.position.copy(c.target).addScaledVector(c.fwd, -cos * c.dist).addScaledVector(up, sin * c.dist);
    const pr = camera.position.length();
    const floor = this.planet.radius + Math.max(this.planet.hasWater ? 0 : -99, this.planet.heightAt(camera.position.x, camera.position.y, camera.position.z)) + 1.3;
    if (pr < floor) camera.position.multiplyScalar(floor / pr);
    const look = this.t1.copy(c.target).multiplyScalar(1 - far);
    camera.up.copy(up).multiplyScalar(cos).addScaledVector(c.fwd, sin);
    this.m.lookAt(camera.position, look, camera.up);
    camera.quaternion.setFromRotationMatrix(this.m);

    if (this.shake > 0.001) {
      const s = this.shake * 0.012;
      this.q.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s, 1).normalize();
      camera.quaternion.multiply(this.q);
      this.shake *= Math.exp(-dt * 2.6);
    }
    camera.updateMatrixWorld();
  }
}
