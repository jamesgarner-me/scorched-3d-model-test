import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending, Color, DirectionalLight, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, PerspectiveCamera,
  PointLight, SphereGeometry, Vector3, type Group,
} from 'three';
import { CameraRig } from '../game/CameraRig';
import { FLYOVER_TIME, type Game } from '../game/Game';
import type { Match } from '../sim/match';
import { add, addScaled, aimDirection, cross, dot, len, lerpV, norm, scale, type V3 } from '../sim/vec';
import { Fx } from './Fx';
import { createHaze, LOOK } from './haze';
import { glowTexture, HazeClock, PlanetView } from './PlanetView';
import { TankView } from './TankView';

const vec = (v: V3) => new Vector3(v.x, v.y, v.z);

export function MatchScene({ game, match }: { game: Game; match: Match }) {
  const { planet, spawns } = match.world;
  const look = LOOK[match.preset];
  const sun = useMemo(() => {
    // Light both tanks: sun stands off to one side of the line between them.
    const mid = norm(add(spawns[0], spawns[1]));
    const side = norm(cross(spawns[0], spawns[1]));
    return vec(norm(addScaled(mid, side, match.world.planet.seed % 2 ? 0.75 : -0.75)));
  }, [match, spawns]);
  const haze = useMemo(() => createHaze(match.preset, planet.radius, sun), [match, planet, sun]);
  const rig = useMemo(() => new CameraRig(planet), [planet]);
  return (
    <>
      <ambientLight color={look.ambient} intensity={look.ambientPower} />
      <SunLight sun={sun} rig={rig} color={look.sun} power={look.sunPower} />
      <directionalLight position={sun.clone().multiplyScalar(-100)} color={look.haze} intensity={0.45} />
      <PlanetView game={game} match={match} haze={haze} />
      <TankView game={game} match={match} id={0} haze={haze} />
      <TankView game={game} match={match} id={1} haze={haze} />
      <Effects game={game} match={match} />
      <Guide game={game} match={match} />
      <HazeClock game={game} match={match} haze={haze} />
      <CameraDirector game={game} match={match} rig={rig} />
    </>
  );
}

function SunLight({ sun, rig, color, power }: { sun: Vector3; rig: CameraRig; color: string; power: number }) {
  const light = useRef<DirectionalLight>(null);
  const target = useMemo(() => new Object3D(), []);
  useFrame(() => {
    const l = light.current!;
    const reach = Math.min(100, Math.max(26, rig.cur.dist * 1.3));
    // Move in coarse steps so shadow edges do not crawl.
    const c = rig.cur.target;
    const snap = reach / 40;
    target.position.set(Math.round(c.x / snap) * snap, Math.round(c.y / snap) * snap, Math.round(c.z / snap) * snap);
    target.updateMatrixWorld();
    l.position.copy(target.position).addScaledVector(sun, 160);
    const cam = l.shadow.camera;
    const r = Math.ceil(reach / 8) * 8;
    if (cam.right !== r) {
      cam.left = cam.bottom = -r;
      cam.right = cam.top = r;
      cam.updateProjectionMatrix();
    }
  });
  return (
    <>
      <primitive object={target} />
      <directionalLight ref={light} target={target} color={color} intensity={power} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.09} shadow-camera-near={1} shadow-camera-far={330} />
    </>
  );
}

function shellPosition(m: Match): V3 | null {
  return m.shell && m.shellPrev ? lerpV(m.shellPrev, m.shell.p, m.shellAlpha) : null;
}

function Effects({ game, match }: { game: Game; match: Match }) {
  const { planet } = match.world;
  const fx = useMemo(() => new Fx(planet, new Color(match.preset === 'earth' ? '#5e4630' : '#a14f2c')), [planet, match]);
  const flash = useRef<PointLight>(null);
  const shell = useRef<Group>(null);
  const ring = useRef<Group>(null);
  const ringMat = useMemo(() => new MeshBasicMaterial({ color: '#ffe2b8', transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2 }), []);
  const glow = useMemo(glowTexture, []);
  const ringLife = useRef(1);
  const carry = useRef(0);

  useEffect(() => game.onEvent((e) => {
    const light = flash.current!;
    if (e.type === 'fire') {
      fx.muzzle(e.muzzle, e.dir);
      light.position.set(e.muzzle.x, e.muzzle.y, e.muzzle.z);
      light.intensity = 260;
    } else if (e.type === 'impact') {
      const { hit } = e.report;
      if (hit.kind === 'lost') return;
      const up = norm(hit.point);
      if (hit.kind === 'water') fx.splash(hit.point);
      else {
        fx.explode(hit.point);
        const p = addScaled(hit.point, up, 2.5);
        light.position.set(p.x, p.y, p.z);
        light.intensity = 650;
      }
      ring.current!.position.copy(vec(addScaled(hit.point, up, 0.5)));
      ring.current!.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), vec(up));
      ringMat.color.set(hit.kind === 'water' ? '#a9dcf0' : '#ffd29a');
      ringLife.current = 0;
    } else if (e.type === 'destroyed') {
      const b = match.tanks[e.tank].body;
      fx.destroy(b.ground, b.dir);
      const p = addScaled(b.ground, b.dir, 4);
      light.position.set(p.x, p.y, p.z);
      light.intensity = 2200;
    }
  }), [game, match, fx, ringMat]);

  useFrame((_, real) => {
    const dt = game.gameDt(real);
    const p = shellPosition(match);
    shell.current!.visible = !!p;
    if (p) {
      shell.current!.position.set(p.x, p.y, p.z);
      carry.current += dt * 60 * game.tuning.get('flightSpeed');
      for (; carry.current > 1; carry.current--) fx.trail(addScaled(p, match.shell!.v, -Math.random() * 0.016));
    }
    // A badly hurt tank smokes.
    for (const t of match.tanks) {
      if (t.health > 0 && t.health <= match.maxHealth * 0.5 && Math.random() < dt * 7) fx.trailSmoke(addScaled(t.body.ground, t.body.dir, 1.5), t.body.dir);
    }
    if (dt > 0) flash.current!.intensity *= Math.exp(-dt * 7);
    ringLife.current = Math.min(1, ringLife.current + dt * 1.7);
    const r = ringLife.current;
    ring.current!.visible = r < 1;
    ring.current!.scale.setScalar(1 + 9 * (1 - (1 - r) * (1 - r)));
    ringMat.opacity = 0.5 * (1 - r) * (1 - r);
    fx.update(dt);
  });
  useEffect(() => () => fx.dispose(), [fx]);
  return (
    <>
      <primitive object={fx.mesh} dispose={null} />
      <primitive object={fx.chunks} dispose={null} />
      <pointLight ref={flash} intensity={0} distance={60} decay={1.7} color="#ffa04d" />
      <group ref={ring}><mesh material={ringMat} renderOrder={4}><ringGeometry args={[0.72, 1, 48]} /></mesh></group>
      <group ref={shell} visible={false}>
        <mesh><sphereGeometry args={[0.24, 14, 10]} /><meshBasicMaterial color="#fff1cc" toneMapped={false} /></mesh>
        <sprite scale={2.6} renderOrder={6}><spriteMaterial map={glow} color="#ff9b3d" blending={AdditiveBlending} depthWrite={false} toneMapped={false} /></sprite>
      </group>
    </>
  );
}

const DOTS = 34;

function Guide({ game, match }: { game: Game; match: Match }) {
  const mesh = useMemo(() => {
    const m = new InstancedMesh(
      new SphereGeometry(0.13, 10, 8),
      new MeshBasicMaterial({ color: '#fff3c4', transparent: true, depthWrite: false, toneMapped: false }),
      DOTS,
    );
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.renderOrder = 4;
    return m;
  }, []);
  const mat = useMemo(() => new Matrix4(), []);
  useFrame(({ camera }) => {
    const pts = game.paused ? [] : match.guide();
    mesh.visible = pts.length > 1;
    if (!mesh.visible) return;
    (mesh.material as MeshBasicMaterial).opacity = game.tuning.get('guideOpacity');
    // Space dots evenly in time, tapering toward the end of the visible arc.
    const n = Math.min(DOTS, pts.length);
    for (let i = 0; i < n; i++) {
      const f = ((i + 0.5) / n) * (pts.length - 1);
      const k = Math.floor(f);
      const p = lerpV(pts[k], pts[Math.min(k + 1, pts.length - 1)], f - k);
      // Grow with distance so the aim line still reads from orbit.
      const away = Math.hypot(camera.position.x - p.x, camera.position.y - p.y, camera.position.z - p.z);
      const s = (1.25 - 0.85 * (i / n)) * Math.max(1, away / 25);
      mat.makeScale(s, s, s).setPosition(p.x, p.y, p.z);
      mesh.setMatrixAt(i, mat);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

/** Decides where the camera wants to be; the player can always take over. */
function CameraDirector({ game, match, rig }: { game: Game; match: Match; rig: CameraRig }) {
  const { camera, gl } = useThree();
  /** Set once the player moves the camera; cleared when a new beat begins. */
  const manual = useRef(false);

  useEffect(() => {
    const el = gl.domElement;
    let mode: 'orbit' | 'pan' | null = null;
    const down = (e: PointerEvent) => {
      mode = e.button === 0 && !e.shiftKey ? 'orbit' : 'pan';
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!mode || match.phase === 'intro') return;
      manual.current = true;
      if (mode === 'orbit') rig.orbit(e.movementX, e.movementY);
      else rig.pan(e.movementX, e.movementY);
    };
    const end = () => { mode = null; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (match.phase === 'intro') return;
      manual.current = true;
      rig.zoom(Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 30 : 1))));
    };
    const menu = (e: Event) => e.preventDefault();
    const key = (e: KeyboardEvent) => {
      if (e.code === 'KeyF' && !(e.target instanceof HTMLInputElement)) {
        manual.current = false;
        turnView(match.active);
      }
    };
    const turnView = (id: number) => {
      const t = match.tanks[id];
      const b = t.body;
      const fwd = aimDirection(b.frame, t.bearing, 0);
      if (t.controller === 'human') {
        const target = addScaled(b.ground, b.dir, 3.4);
        rig.set(target, fwd, rig.clearPitch(target, fwd, 0.24, 14), 14);
      } else {
        const target = addScaled(b.ground, b.dir, 1.5);
        const from = aimDirection(b.frame, t.bearing + 35, 0);
        rig.set(target, from, rig.clearPitch(target, from, 0.42, 20), 20);
      }
      rig.rate = 2.6;
    };
    const off = game.onEvent((e) => {
      if (e.type === 'turn') {
        manual.current = false;
        turnView(e.tank);
      } else if (e.type === 'fire') {
        manual.current = false;
        rig.shake = 0.35 * game.tuning.get('shake');
      } else if (e.type === 'impact' && e.report.hit.kind !== 'lost') {
        const p = e.report.hit.point;
        const target = addScaled(p, norm(p), 1);
        if (!manual.current) rig.set(target, null, rig.clearPitch(target, rig.goal.fwd, 0.5, 23), 23);
        else rig.set(target, null, rig.goal.pitch, rig.goal.dist);
        rig.rate = 3.5;
        rig.shake = (e.report.hit.kind === 'water' ? 0.25 : 1) * game.tuning.get('shake');
      } else if (e.type === 'destroyed') {
        manual.current = false;
        const b = match.tanks[e.tank].body;
        const target = addScaled(b.ground, b.dir, 2);
        rig.set(target, null, rig.clearPitch(target, rig.goal.fwd, 0.36, 19), 19);
        rig.rate = 2.5;
        rig.shake = 2.4 * game.tuning.get('shake');
      } else if (e.type === 'over' && !manual.current) {
        // Aim low so the burning wreck sits above the result panel.
        const b = match.tanks[1 - e.winner].body;
        rig.set(addScaled(b.ground, b.dir, -5), null, rig.goal.pitch + 0.12, 25);
        rig.rate = 1.5;
      }
    });
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', menu);
    window.addEventListener('keydown', key);
    return () => {
      off();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', menu);
      window.removeEventListener('keydown', key);
    };
  }, [game, match, rig, gl]);

  useFrame((_, real) => {
    const dt = Math.min(real, 0.05);
    const g = game.gameDt(real);
    const R = match.world.planet.radius;
    if (match.phase === 'intro') {
      flyover(rig, match, game.introTime / FLYOVER_TIME, R);
    } else if (!manual.current) {
      if (match.phase === 'aiming' || match.phase === 'charging') {
        const t = match.tanks[match.active];
        const f = aimDirection(t.body.frame, t.bearing, 0);
        rig.goal.fwd.set(f.x, f.y, f.z);
        // Turning may bring a hill between the camera and the tank.
        rig.goal.pitch = rig.clearPitch(rig.goal.target, f, 0.24, rig.goal.dist);
        if (match.input.left || match.input.right) rig.rate = 6;
      } else if (match.phase === 'resolving' || match.phase === 'destruction' || match.phase === 'over') {
        rig.goal.fwd.applyAxisAngle(rig.goal.target.clone().normalize(), g * 0.14);
      }
    }
    if (match.phase === 'flight' && match.shell && g > 0) {
      const p = shellPosition(match)!;
      const up = norm(p);
      const v = match.shell.v;
      const flat = addScaled(v, up, -dot(v, up));
      const alt = len(p) - R;
      if (manual.current) rig.set(p, null, rig.goal.pitch, rig.goal.dist);
      else rig.set(p, len(flat) > 1 ? norm(flat) : null, 0.34, 12 + Math.max(0, alt) * 0.35);
      rig.rate = 5.5;
    }
    rig.update(dt, camera as PerspectiveCamera);

    // Wind arrow for the HUD: angle on screen, 0 = blowing away from the viewer.
    const up = match.tanks[match.active].body.dir;
    const w = match.windHere();
    const f = rig.cur.fwd.clone().applyQuaternion(camera.quaternion.clone().identity().setFromUnitVectors(rig.cur.target.clone().normalize(), vec(up)));
    const right = cross(f, up);
    game.view.windAngle = Math.atan2(dot(w, right), dot(w, f));
    game.view.windSpeed = len(w);
  }, -1);
  return null;
}

function flyover(rig: CameraRig, match: Match, u: number, R: number): void {
  const b = match.tanks[0].body;
  const e = u * u * (3 - 2 * u);
  const fwd = aimDirection(b.frame, match.tanks[0].bearing, 0);
  const side = norm(cross(b.dir, fwd));
  // Sweep in from beyond the horizon and settle behind the first tank.
  const a = (1 - e) * 2.1;
  const dir = norm(add(scale(b.dir, Math.cos(a)), scale(addScaled(scale(fwd, 0.8), side, 0.6), Math.sin(a))));
  const h = R + Math.max(0, match.world.planet.height(dir)) * (1 - e) + (len(b.ground) - R + 3.4) * e;
  const d = 2.9 * R * Math.pow(14 / (2.9 * R), Math.pow(e, 1.25));
  rig.set(scale(dir, h), a < 0.02 ? fwd : null, 0.75 - 0.45 * e, d);
  if (a < 1.2) {
    const f = rig.goal.fwd;
    f.lerp(vec(fwd), 0.06);
    f.addScaledVector(rig.goal.target.clone().normalize(), -f.dot(rig.goal.target.clone().normalize())).normalize();
  }
  rig.rate = 5;
  if (u === 0) rig.snap();
}
