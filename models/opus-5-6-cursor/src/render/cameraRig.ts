import * as THREE from 'three';
import { FLYOVER_SECONDS, type Game, type Match } from '../game/game';
import type { Planet } from '../sim/planet';
import { aimDirection, type Vec3 } from '../sim/vec';

const toV = (v: Vec3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);
const DEG = Math.PI / 180;

/** Where the camera looks (a point given as direction and radius) and from where. */
interface Pose {
  dir: THREE.Vector3;
  radius: number;
  heading: THREE.Vector3;
  pitch: number;
  distance: number;
}

const flatten = (v: THREE.Vector3, up: THREE.Vector3): THREE.Vector3 =>
  v.addScaledVector(up, -v.dot(up)).normalize();

/** Carries a pose's heading along as its focus moves over the sphere. */
function moveTo(pose: Pose, dir: THREE.Vector3): void {
  pose.heading.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(pose.dir, dir));
  pose.dir.copy(dir);
  flatten(pose.heading, pose.dir);
}

/**
 * One rig for everything. Automatic shots and the user both write to `goal`; the visible pose chases
 * it. Close in it orbits the focus; zoomed out it blends to orbiting the whole planet.
 */
export class CameraRig {
  private readonly now: Pose = {
    dir: new THREE.Vector3(0, 0, 1),
    radius: 60,
    heading: new THREE.Vector3(0, 1, 0),
    pitch: 0.6,
    distance: 160,
  };
  private readonly goal: Pose = {
    dir: new THREE.Vector3(0, 0, 1),
    radius: 60,
    heading: new THREE.Vector3(0, 1, 0),
    pitch: 0.6,
    distance: 160,
  };
  private focusRate = 4;
  private turnRate = 4;
  /** The user has taken over the view angle / moved off the subject, until the next cut. */
  private steering = false;
  private detached = false;
  private pointer: { id: number; pan: boolean; x: number; y: number } | null = null;
  private lastTouch = -Infinity;
  private cut = '';
  private matchId = -1;

  constructor(
    private readonly game: Game,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly element: HTMLElement,
  ) {}

  connect(): () => void {
    const el = this.element;
    const down = (e: PointerEvent): void => {
      if (this.game.menuOpen || !this.game.match) return;
      this.game.skipFlyover();
      el.setPointerCapture(e.pointerId);
      this.pointer = { id: e.pointerId, pan: e.button !== 0 || e.shiftKey, x: e.clientX, y: e.clientY };
      el.classList.add('dragging');
    };
    const move = (e: PointerEvent): void => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId || this.game.menuOpen) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (dx === 0 && dy === 0) return;
      this.touch();
      if (p.pan) this.pan(dx, dy);
      else this.orbit(dx, dy);
    };
    const up = (e: PointerEvent): void => {
      if (this.pointer?.id !== e.pointerId) return;
      this.pointer = null;
      el.classList.remove('dragging');
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (this.game.menuOpen || !this.game.match) return;
      this.touch();
      const unit = e.deltaMode === 1 ? 16 : 1;
      this.zoom(Math.exp(THREE.MathUtils.clamp(e.deltaY * unit, -160, 160) * 0.0016));
    };
    const menu = (e: Event): void => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', menu);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', menu);
    };
  }

  private touch(): void {
    this.lastTouch = performance.now();
    if (!this.steering) {
      // Take over from wherever the camera is now, not from where it was heading.
      this.goal.pitch = this.now.pitch;
      this.goal.distance = this.now.distance;
      this.goal.heading.copy(this.now.heading);
      flatten(this.goal.heading, this.goal.dir);
    }
    this.steering = true;
  }

  private farness(distance: number, planet: Planet): number {
    return THREE.MathUtils.smoothstep(distance, planet.radius * 0.5, planet.radius * 1.8);
  }

  private orbit(dx: number, dy: number): void {
    const s = 0.0052 * this.game.tuning.values.orbitSpeed;
    this.goal.heading.applyAxisAngle(this.goal.dir, -dx * s);
    this.goal.pitch += dy * s;
    this.limit();
  }

  private pan(dx: number, dy: number): void {
    const planet = this.game.match!.planet;
    const { dir, heading, distance } = this.goal;
    const right = new THREE.Vector3().crossVectors(heading, dir);
    const reach = (Math.min(distance, planet.radius * 1.6) * 0.0017) / planet.radius;
    const next = dir
      .clone()
      .addScaledVector(right, -dx * reach)
      .addScaledVector(heading, dy * reach)
      .normalize();
    moveTo(this.goal, next);
    this.goal.radius = planet.radius + Math.max(0, planet.heightDir(next)) + 1.4;
    this.detached = true;
  }

  private zoom(factor: number): void {
    const planet = this.game.match!.planet;
    this.goal.distance = THREE.MathUtils.clamp(this.goal.distance * factor, 5.5, planet.radius * 4.2);
    this.limit();
  }

  private limit(): void {
    const planet = this.game.match!.planet;
    const far = this.farness(this.goal.distance, planet);
    this.goal.pitch = THREE.MathUtils.clamp(
      this.goal.pitch,
      THREE.MathUtils.lerp(3, -84, far) * DEG,
      88 * DEG,
    );
  }

  update(realDt: number, trauma: number): void {
    const m = this.game.match;
    const dt = Math.min(realDt, 0.05);
    if (!m) return;
    const planet = m.planet;
    this.direct(m, this.game.menuOpen ? 0 : dt);

    const { now, goal } = this;
    const follow =
      1 - Math.exp(-dt * (this.detached ? this.game.tuning.values.cameraResponse : this.focusRate));
    const turn = 1 - Math.exp(-dt * (this.steering ? this.game.tuning.values.cameraResponse : this.turnRate));
    const gap = now.dir.angleTo(goal.dir);
    if (gap > 1e-6) {
      const axis = new THREE.Vector3().crossVectors(now.dir, goal.dir);
      if (axis.lengthSq() < 1e-10) axis.copy(now.heading).cross(now.dir);
      moveTo(now, now.dir.clone().applyAxisAngle(axis.normalize(), gap * follow));
    }
    now.radius += (goal.radius - now.radius) * follow;
    now.pitch += (goal.pitch - now.pitch) * turn;
    now.distance *= Math.exp(Math.log(goal.distance / now.distance) * turn);
    const want = goal.heading
      .clone()
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(goal.dir, now.dir));
    flatten(want, now.dir);
    const swing = Math.atan2(
      new THREE.Vector3().crossVectors(now.heading, want).dot(now.dir),
      now.heading.dot(want),
    );
    now.heading.applyAxisAngle(now.dir, swing * turn);
    flatten(now.heading, now.dir);

    this.place(planet, trauma);
  }

  private place(planet: Planet, trauma: number): void {
    const { dir, radius, heading, pitch, distance } = this.now;
    const far = this.farness(distance, planet);
    const target = dir.clone().multiplyScalar(radius * (1 - far));
    const back = dir.clone().multiplyScalar(Math.sin(pitch)).addScaledVector(heading, -Math.cos(pitch));
    const eye = target.clone().addScaledVector(back, distance);
    const floor = planet.radius + Math.max(0, planet.heightAt(eye.x, eye.y, eye.z)) + 1.1;
    if (eye.length() < floor) eye.setLength(floor);
    const up = dir.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(heading, Math.sin(pitch));
    this.camera.up.copy(up);
    this.camera.position.copy(eye);
    // A subject in the lower third leaves room for the horizon and the arc.
    this.camera.lookAt(target.addScaledVector(up, distance * 0.085 * (1 - far)));
    const jolt = trauma * trauma * this.game.tuning.values.shake;
    if (jolt > 0.001) {
      const t = performance.now() / 1000;
      this.camera.rotateX(Math.sin(t * 47) * 0.011 * jolt);
      this.camera.rotateY(Math.sin(t * 41 + 2) * 0.011 * jolt);
      this.camera.rotateZ(Math.sin(t * 37 + 4) * 0.014 * jolt);
    }
  }

  private focus(p: Vec3 | THREE.Vector3, lift: number): void {
    if (this.detached) return;
    const v = new THREE.Vector3(p.x, p.y, p.z);
    const r = v.length();
    moveTo(this.goal, v.divideScalar(r));
    this.goal.radius = r + lift;
  }

  private angle(heading: THREE.Vector3 | null, pitch: number, distance: number): void {
    if (this.steering) return;
    if (heading) {
      const h = heading.clone();
      h.addScaledVector(this.goal.dir, -h.dot(this.goal.dir));
      if (h.lengthSq() > 1e-4) this.goal.heading.copy(h.normalize());
    }
    this.goal.pitch = pitch * DEG;
    this.goal.distance = distance;
  }

  /** Raises the view until nothing stands between the camera and its subject. */
  private clearView(planet: Planet, pitch: number, distance: number): number {
    const { dir, radius, heading } = this.goal;
    let p = pitch;
    for (; p < 62; p += 4) {
      let blocked = false;
      for (let s = 0.25; s <= 1.001 && !blocked; s += 0.125) {
        const q = dir
          .clone()
          .multiplyScalar(radius + Math.sin(p * DEG) * distance * s)
          .addScaledVector(heading, -Math.cos(p * DEG) * distance * s);
        blocked = q.length() < planet.radius + planet.heightAt(q.x, q.y, q.z) + 0.9;
      }
      if (!blocked) break;
    }
    return p;
  }

  /** Chooses the automatic shot for the current phase. */
  private direct(m: Match, dt: number): void {
    const { planet, tanks } = m;
    if (m.id !== this.matchId) {
      this.matchId = m.id;
      this.cut = '';
      this.steering = false;
      this.detached = false;
      this.pointer = null;
      this.element.classList.remove('dragging');
      this.flyover(m, 0);
      this.now.dir.copy(this.goal.dir);
      this.now.heading.copy(this.goal.heading);
      this.now.radius = this.goal.radius;
      this.now.pitch = this.goal.pitch;
      this.now.distance = this.goal.distance;
    }

    const aiming = m.phase === 'aim' || m.phase === 'charge';
    const planning = aiming || m.phase === 'think' || m.phase === 'traverse' || m.phase === 'ai-charge';
    const stage = planning
      ? `turn-${m.shots}`
      : m.phase === 'flight' || m.phase === 'resolve'
        ? `shot-${m.shots}`
        : m.phase;
    if (stage !== this.cut) {
      this.cut = stage;
      // Someone busy looking around during a computer turn keeps the view they chose.
      const watching = m.mode === 'demo' || m.turn === 1;
      const busy = !!this.pointer || performance.now() - this.lastTouch < 2500;
      if (!(m.phase === 'flight' && watching && busy)) {
        this.steering = false;
        this.detached = false;
      } else {
        this.detached = true;
      }
    }

    if (m.phase === 'warmup') return;
    if (m.phase === 'flyover') {
      this.flyover(m, m.phaseTime / FLYOVER_SECONDS);
    } else if (planning) {
      const t = tanks[m.turn];
      if (aiming && this.detached && this.game.isSteering) this.detached = false;
      this.focusRate = 3.4;
      this.turnRate = 4.5;
      this.focus(t.site, 1.7);
      // Slightly off the barrel's axis, so the arc reads as a curve rather than a vertical line.
      const ahead = toV(aimDirection(t.frame, t.bearing - (aiming ? 13 : 24), 0));
      if (!this.steering)
        this.angle(ahead, this.clearView(planet, aiming ? 15 : 24, aiming ? 13 : 17), aiming ? 13 : 17);
    } else if (m.phase === 'flight' && m.shot) {
      const { p, v } = m.shot.body;
      const altitude = Math.hypot(p.x, p.y, p.z) - planet.radius;
      this.focusRate = 9;
      this.turnRate = 2.6;
      this.focus(p, 0);
      this.angle(toV(v), 17 + Math.min(20, altitude * 0.6), 14 + Math.min(18, altitude * 0.45));
    } else if (m.phase === 'resolve' && m.impact) {
      this.focusRate = 5;
      this.turnRate = 2.4;
      this.focus(m.impact.point, 0.8);
      if (!this.steering) this.angle(null, this.clearView(planet, 32, 20), 20);
    } else if (m.phase === 'destroy' || m.phase === 'over') {
      const lost = tanks[m.winner === 0 ? 1 : 0];
      this.focusRate = 4;
      this.turnRate = 2;
      this.focus(lost.site, 1.8);
      if (!this.steering) {
        this.goal.heading.applyAxisAngle(this.goal.dir, dt * 0.16);
        this.angle(null, this.clearView(planet, 20, 19), 19);
      }
    }
  }

  /** A sweep in from space, over the enemy's country, down to the first tank. */
  private flyover(m: Match, t: number): void {
    const a = toV(m.tanks[0].dir);
    const b = toV(m.tanks[1].dir);
    const R = m.planet.radius;
    const side = new THREE.Vector3().crossVectors(b, a).normalize();
    // Swing round on the sunlit side.
    const k = THREE.MathUtils.smootherstep(t, 0, 0.72);
    const start = b.clone().applyAxisAngle(side, -0.5).addScaledVector(side, -0.55).normalize();
    const arc = start.angleTo(a);
    const axis = new THREE.Vector3().crossVectors(start, a).normalize();
    this.focusRate = 6;
    this.turnRate = 3;
    const dir = start.applyAxisAngle(axis, arc * k);
    moveTo(this.goal, dir);
    this.goal.radius = R + 1;
    if (t < 0.72) {
      const ahead = new THREE.Vector3().crossVectors(axis, dir);
      this.angle(ahead, THREE.MathUtils.lerp(62, 40, k), R * THREE.MathUtils.lerp(2.9, 0.85, k));
    } else {
      const tank = m.tanks[0];
      this.focusRate = 3;
      this.turnRate = 2.6;
      this.focus(tank.site, 1.7);
      this.angle(toV(aimDirection(tank.frame, tank.bearing - 13, 0)), 16, 15);
    }
  }
}
