import * as THREE from 'three';
import { BARREL_LENGTH, PIVOT_HEIGHT, type Side, type TankState } from '../sim/physics';
import type { Planet } from '../sim/planet';
import { DEG, dot } from '../sim/vec';

const PAINT = [
  { body: '#2f72c4', dark: '#1d4a85', trim: '#a9cdf5' },
  { body: '#c23a2b', dark: '#7f2219', trim: '#f6b9a6' },
] as const;

/** Extrudes a side profile (z forwards, y up) across the tank's width, centred on x. */
function slab(points: [number, number][], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  return geo.rotateY(-Math.PI / 2);
}

export class TankModel {
  readonly root = new THREE.Group();
  readonly turret = new THREE.Group();
  readonly barrel = new THREE.Group();
  readonly marker: THREE.Mesh;
  private readonly tube = new THREE.Group();
  private readonly flag: THREE.Mesh;
  private readonly flagPivot = new THREE.Group();
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly resources: { dispose(): void }[] = [];
  private recoil = 0;
  private toss: { v: THREE.Vector3; spin: THREE.Vector3; landed: boolean } | null = null;

  constructor(
    side: Side,
    private readonly tank: TankState,
    private readonly planet: Planet,
  ) {
    const paint = PAINT[side];
    const body = this.material(paint.body, 0.5, 0.25);
    const dark = this.material(paint.dark, 0.6, 0.25);
    const trim = this.material(paint.trim, 0.5, 0.1);
    const track = this.material('#23211f', 0.9, 0.1);
    const steel = this.material('#4b4f54', 0.45, 0.7);

    const hull = new THREE.Group();
    this.root.add(hull);
    this.mesh(
      hull,
      slab(
        [
          [-1.5, 0.5],
          [-1.38, 0.95],
          [0.75, 1.0],
          [1.5, 0.66],
          [1.3, 0.36],
          [-1.3, 0.36],
        ],
        1.35,
        0.05,
      ),
      body,
    );
    this.mesh(
      hull,
      slab(
        [
          [-1.62, 0.78],
          [-1.55, 0.9],
          [1.3, 0.9],
          [1.6, 0.74],
          [1.5, 0.7],
          [-1.55, 0.7],
        ],
        2.1,
        0.03,
      ),
      dark,
    );
    for (const x of [-0.83, 0.83]) {
      const tread = new THREE.Shape();
      tread.absarc(1.12, 0.42, 0.34, -Math.PI / 2, Math.PI / 2, false);
      tread.absarc(-1.12, 0.42, 0.34, Math.PI / 2, (Math.PI * 3) / 2, false);
      const geo = new THREE.ExtrudeGeometry(tread, {
        depth: 0.38,
        bevelEnabled: true,
        bevelSize: 0.03,
        bevelThickness: 0.03,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -0.19).rotateY(-Math.PI / 2);
      this.mesh(hull, geo, track).position.x = x;
      for (let i = 0; i < 5; i++) {
        const wheel = this.mesh(
          hull,
          new THREE.CylinderGeometry(0.22, 0.22, 0.05, 14).rotateZ(Math.PI / 2),
          steel,
        );
        wheel.position.set(x + Math.sign(x) * 0.23, 0.36, -1.04 + i * 0.52);
      }
      const lamp = this.mesh(
        hull,
        new THREE.CylinderGeometry(0.08, 0.08, 0.08, 10).rotateX(Math.PI / 2),
        trim,
      );
      lamp.position.set(x * 0.62, 0.8, 1.32);
    }
    const engine = this.mesh(hull, new THREE.BoxGeometry(0.95, 0.1, 0.62), dark);
    engine.position.set(0, 1.0, -1.0);

    this.turret.position.y = PIVOT_HEIGHT;
    this.root.add(this.turret);
    this.mesh(this.turret, new THREE.CylinderGeometry(0.66, 0.72, 0.1, 20), steel).position.y = -0.26;
    this.mesh(
      this.turret,
      slab(
        [
          [-0.92, -0.18],
          [-0.86, 0.26],
          [0.3, 0.32],
          [0.72, 0.06],
          [0.66, -0.2],
        ],
        1.22,
        0.07,
      ),
      body,
    );
    this.mesh(this.turret, new THREE.BoxGeometry(1.0, 0.26, 0.34), dark).position.set(0, 0.03, -1.0);
    this.mesh(this.turret, new THREE.CylinderGeometry(0.23, 0.26, 0.12, 14), dark).position.set(
      0.27,
      0.4,
      -0.3,
    );
    // Identification stripe, so sides read at a glance from above.
    this.mesh(this.turret, new THREE.BoxGeometry(0.16, 0.02, 0.95), trim).position.set(-0.28, 0.375, -0.3);

    this.turret.add(this.barrel);
    this.mesh(
      this.barrel,
      new THREE.CylinderGeometry(0.24, 0.24, 0.56, 14).rotateZ(Math.PI / 2),
      steel,
    ).position.z = 0.5;
    this.barrel.add(this.tube);
    const pipe = this.mesh(
      this.tube,
      new THREE.CylinderGeometry(0.085, 0.11, BARREL_LENGTH - 0.5, 14).rotateX(Math.PI / 2),
      steel,
    );
    pipe.position.z = 0.5 + (BARREL_LENGTH - 0.5) / 2;
    const sleeve = this.mesh(
      this.tube,
      new THREE.CylinderGeometry(0.135, 0.135, 0.42, 14).rotateX(Math.PI / 2),
      body,
    );
    sleeve.position.z = 1.35;
    const brake = this.mesh(
      this.tube,
      new THREE.CylinderGeometry(0.15, 0.15, 0.3, 10).rotateX(Math.PI / 2),
      dark,
    );
    brake.position.z = BARREL_LENGTH - 0.14;

    const mast = this.mesh(this.root, new THREE.CylinderGeometry(0.014, 0.02, 1.5, 5), steel);
    mast.position.set(-0.55, 1.7, -1.25);
    const cloth = new THREE.PlaneGeometry(0.62, 0.26, 10, 1).translate(0.31, 0, 0);
    const flagMat = this.material(paint.trim, 0.8, 0);
    flagMat.side = THREE.DoubleSide;
    flagMat.emissive.set(paint.body);
    flagMat.emissiveIntensity = 0.35;
    this.flag = this.mesh(this.flagPivot, cloth, flagMat);
    this.flagPivot.position.set(-0.55, 2.32, -1.25);
    this.root.add(this.flagPivot);

    const { up, north, east } = tank.frame;
    // Local axes: +Z north, +Y up, so X must be west to stay right-handed.
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-east.x, -east.y, -east.z),
      new THREE.Vector3(up.x, up.y, up.z),
      new THREE.Vector3(north.x, north.y, north.z),
    );
    this.root.quaternion.setFromRotationMatrix(basis);
    this.root.position.set(tank.site.x, tank.site.y, tank.site.z);
    hull.rotation.y = -(tank.bearing + 14) * DEG;
    const wind = planet.windAt(tank.site);
    this.flagPivot.rotation.y = -Math.atan2(dot(wind, north), -dot(wind, east));

    const chevron = new THREE.Shape([
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.55, 0.85),
      new THREE.Vector2(-0.55, 0.85),
    ]);
    const markerGeo = new THREE.ShapeGeometry(chevron);
    const markerMat = new THREE.MeshBasicMaterial({
      color: paint.body,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.resources.push(markerGeo, markerMat);
    this.marker = new THREE.Mesh(markerGeo, markerMat);
    this.marker.renderOrder = 6;
    this.pose();
  }

  private material(color: string, roughness: number, metalness: number): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    this.materials.push(m);
    this.resources.push(m);
    return m;
  }

  private mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    this.resources.push(geo);
    return m;
  }

  private pose(): void {
    if (this.toss) return;
    this.turret.rotation.y = -this.tank.bearing * DEG;
    this.barrel.rotation.x = -this.tank.elevation * DEG;
  }

  fire(): void {
    this.recoil = 1;
  }

  /** Burnt-out hull with the turret blown clear. */
  destroy(): void {
    for (const m of this.materials) {
      m.color.lerp(new THREE.Color('#14110f'), 0.86);
      m.emissive.set('#000000');
      m.roughness = 1;
      m.metalness = 0.1;
    }
    this.flagPivot.visible = false;
    this.marker.visible = false;
    this.toss = {
      v: new THREE.Vector3(2.1, 8.2, -1.4),
      spin: new THREE.Vector3(3.1, 1.3, 2.2),
      landed: false,
    };
  }

  update(dt: number, time: number, camera: THREE.Camera, gravity: number): void {
    this.pose();
    this.recoil = Math.max(0, this.recoil - dt * 2.4);
    this.tube.position.z = -0.45 * this.recoil * this.recoil;
    const pos = this.flag.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sin(x * 9 - time * 9) * 0.07 * x * 1.6);
    }
    pos.needsUpdate = true;

    if (this.toss) {
      const toss = this.toss;
      if (!toss.landed) {
        const { v, spin } = toss;
        v.y -= gravity * dt;
        this.turret.position.addScaledVector(v, dt);
        this.turret.rotation.x += spin.x * dt;
        this.turret.rotation.y += spin.y * dt;
        this.turret.rotation.z += spin.z * dt;
        const p = this.root.localToWorld(this.turret.position.clone());
        toss.landed = v.y < 0 && p.length() < this.planet.radius + this.planet.heightAt(p.x, p.y, p.z) + 0.25;
      }
      return;
    }
    // Overhead marker for finding tanks from orbit; it fades away up close.
    const { up } = this.tank.frame;
    const eye = camera.position.distanceTo(this.root.position);
    const size = eye * 0.02;
    const lift = 2.9 + size * 0.4;
    this.marker.position
      .copy(this.root.position)
      .add(new THREE.Vector3(up.x * lift, up.y * lift, up.z * lift));
    this.marker.quaternion.copy(camera.quaternion);
    this.marker.scale.setScalar(size);
    (this.marker.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.smoothstep(eye, 24, 42);
    this.marker.visible = eye > 24;
  }

  dispose(): void {
    for (const r of this.resources) r.dispose();
  }
}
