import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Game, Match } from '../game/game';
import { useGameUi } from '../ui/useGameUi';
import { add, cross, norm, scale } from '../sim/vec';
import { airDensity, createAtmosphere, createSkyMaterial } from './atmosphere';
import { CameraRig } from './cameraRig';
import { Effects } from './effects';
import { GuideLine } from './guide';
import { Scatter } from './scatter';
import { TankModel } from './tankModel';
import { TerrainMesh, createClouds, createTerrainMaterial, createWater } from './terrain';

/** The sun sits between the tanks and off to one side: both are lit, and neither is lit flat. */
function sunFor(match: Match): THREE.Vector3 {
  const [a, b] = match.planet.sites;
  const side = norm(cross(a, b));
  const s = norm(add(norm(add(a, b)), scale(side, 0.62)));
  return new THREE.Vector3(s.x, s.y, s.z);
}

function createWorld(match: Match) {
  const { planet } = match;
  const sun = sunFor(match);
  const air = createAtmosphere(planet, sun);
  const group = new THREE.Group();

  const terrain = new TerrainMesh(planet, createTerrainMaterial(air));
  const scatter = new Scatter(planet);
  const water = createWater(planet, air);
  const clouds = createClouds(planet, air);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(planet.radius * 1.32, 96, 64), createSkyMaterial(air));
  sky.renderOrder = 0;
  const effects = new Effects(planet, sun);
  const guide = new GuideLine();
  const tanks = [new TankModel(0, match.tanks[0], planet), new TankModel(1, match.tanks[1], planet)] as const;

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 14, 10),
    new THREE.MeshStandardMaterial({
      color: '#2a2622',
      emissive: '#ff9a3c',
      emissiveIntensity: 1.6,
      roughness: 0.5,
    }),
  );
  shell.castShadow = true;
  shell.visible = false;

  const light = new THREE.DirectionalLight('#fff1dc', planet.preset.id === 'earth' ? 3.5 : 3.7);
  const reach = planet.radius + 12;
  light.position.copy(sun).multiplyScalar(planet.radius * 2.4);
  light.castShadow = true;
  light.shadow.mapSize.set(4096, 4096);
  light.shadow.camera = new THREE.OrthographicCamera(-reach, reach, reach, -reach, 1, planet.radius * 3.6);
  light.shadow.normalBias = 0.06;
  light.shadow.bias = -0.0004;
  // The scene is mostly still, so the shadow map is redrawn only when something moves.
  light.shadow.autoUpdate = false;
  light.shadow.needsUpdate = true;
  const fill = new THREE.HemisphereLight('#d5dbe4', '#6b5a50', 1.45);
  fill.position.copy(sun);

  group.add(
    terrain.group,
    scatter.group,
    clouds,
    sky,
    effects.group,
    guide.points,
    shell,
    light,
    light.target,
    fill,
  );
  if (water) group.add(water);
  for (const t of tanks) group.add(t.root, t.marker);

  return {
    group,
    air,
    terrain,
    scatter,
    effects,
    guide,
    tanks,
    shell,
    shadow: light.shadow,
    clouds: clouds.material as THREE.ShaderMaterial,
    dispose(): void {
      terrain.dispose();
      scatter.dispose();
      effects.dispose();
      guide.dispose();
      for (const t of tanks) t.dispose();
      for (const mesh of [water, clouds, sky, shell]) {
        mesh?.geometry.dispose();
        (mesh?.material as THREE.Material | undefined)?.dispose();
      }
      light.dispose();
      fill.dispose();
    },
  };
}

type World = ReturnType<typeof createWorld>;

function WorldView({
  game,
  match,
  rig,
}: {
  game: Game;
  match: Match;
  rig: React.RefObject<CameraRig | null>;
}) {
  const world = useRef<World | null>(null);
  const holder = useRef<THREE.Group>(null);
  const frames = useRef(0);
  const time = useRef(0);

  useEffect(() => {
    const w = createWorld(match);
    world.current = w;
    frames.current = 0;
    const parent = holder.current;
    parent?.add(w.group);
    const off = game.on((e) => {
      if (game.match !== match) return;
      if (e.type === 'fire') {
        w.tanks[e.side].fire();
        w.effects.muzzle(
          new THREE.Vector3(e.origin.x, e.origin.y, e.origin.z),
          new THREE.Vector3(e.direction.x, e.direction.y, e.direction.z),
        );
      } else if (e.type === 'impact') {
        const { point, kind } = e.impact;
        const at = new THREE.Vector3(point.x, point.y, point.z);
        if (kind === 'water') w.effects.splash(at);
        else w.effects.blast(at, 1);
        if (kind === 'ground' || kind === 'tank') {
          w.terrain.update(point, e.craterRadius);
          w.scatter.clear(point, e.craterRadius);
        }
      } else if (e.type === 'destroy') {
        w.tanks[e.side].destroy();
        const c = match.tanks[e.side].centre;
        w.effects.destroy(new THREE.Vector3(c.x, c.y, c.z));
      }
      w.shadow.needsUpdate = true;
    });
    return () => {
      off();
      parent?.remove(w.group);
      w.dispose();
      world.current = null;
    };
  }, [game, match]);

  useFrame((state, delta) => {
    const w = world.current;
    if (!w) return;
    const dt = game.frameDt;
    time.current += dt;
    const { values } = game.tuning;
    const camera = state.camera as THREE.PerspectiveCamera;
    const pixels = state.gl.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));

    w.air.uTime.value = time.current;
    w.air.uDensity.value = airDensity(match.presetId) * values.atmosphere;
    w.clouds.uniforms.uOpacity.value = values.cloudCover;

    const flying = match.shot;
    w.shell.visible = !!flying;
    if (flying) {
      const { p } = flying.body;
      w.shell.position.set(p.x, p.y, p.z);
      if (dt > 0) w.effects.trail(w.shell.position);
    }
    w.effects.update(dt, match.planet.gravity, pixels);
    rig.current?.update(delta, w.effects.trauma);
    for (const t of w.tanks) t.update(dt, time.current, camera, match.planet.gravity);
    w.guide.update(game.guide(), values.guideOpacity, pixels);
    if (dt > 0 && match.phase !== 'think' && match.phase !== 'over' && match.phase !== 'flyover') {
      w.shadow.needsUpdate = true;
    }

    // Let shaders compile and buffers upload behind the loading screen before play starts.
    if (match.phase === 'warmup' && ++frames.current > 4) game.rendererReady();
  });

  return <group ref={holder} />;
}

function Stars() {
  const geometry = useMemo(() => {
    const n = 2200;
    const position = new Float32Array(n * 3);
    const colour = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      // Low-discrepancy spiral with jitter: fixed, even sky without visible clumps.
      const y = 1 - (2 * (i + 0.5)) / n;
      const a = i * 2.399963 + Math.sin(i * 12.9898) * 1.7;
      const r = Math.sqrt(1 - y * y);
      v.set(Math.cos(a) * r, y + Math.sin(i * 78.233) * 0.05, Math.sin(a) * r).setLength(900);
      v.toArray(position, i * 3);
      const mag = 0.18 + 0.82 * Math.abs(Math.sin(i * 43.17)) ** 7;
      c.setHSL(i % 5 ? 0.6 : 0.08, 0.45, 0.8).multiplyScalar(mag);
      c.toArray(colour, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    return g;
  }, []);
  return (
    <points geometry={geometry} renderOrder={-2} frustumCulled={false}>
      <pointsMaterial
        size={2.1}
        sizeAttenuation={false}
        vertexColors
        transparent
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  );
}

function Sun({ match }: { match: Match }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d')!;
    const fill = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    fill.addColorStop(0, 'rgba(255,255,255,1)');
    fill.addColorStop(0.09, 'rgba(255,250,235,1)');
    fill.addColorStop(0.13, 'rgba(255,226,170,0.42)');
    fill.addColorStop(0.4, 'rgba(255,190,110,0.09)');
    fill.addColorStop(1, 'rgba(255,170,90,0)');
    g.fillStyle = fill;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(canvas);
  }, []);
  const position = useMemo(() => sunFor(match).multiplyScalar(850), [match]);
  return (
    <sprite position={position} scale={230} renderOrder={-1}>
      <spriteMaterial map={texture} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function Director({ game }: { game: Game }) {
  const ui = useGameUi(game);
  const rig = useRef<CameraRig | null>(null);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const element = useThree((s) => s.gl.domElement);
  const setDpr = useThree((s) => s.setDpr);
  const slow = useRef(0);

  useEffect(() => {
    const r = new CameraRig(game, camera, element);
    rig.current = r;
    return r.connect();
  }, [game, camera, element]);

  // Runs before every other frame callback so the scene draws the state just simulated.
  useFrame((_, delta) => {
    const { metrics } = game;
    metrics.frameMs += (delta * 1000 - metrics.frameMs) * 0.08;
    metrics.fps = 1000 / Math.max(1, metrics.frameMs);
    // On a struggling GPU, trade pixel density for a steady frame rate, once.
    if (delta < 0.2 && slow.current >= 0 && !ui.loading) {
      slow.current = metrics.frameMs > 24 ? slow.current + delta : 0;
      if (slow.current > 2.5) {
        slow.current = -1;
        setDpr(1);
      }
    }
    game.tick(delta);
  }, -10);

  const match = game.match && game.match.id === ui.matchId ? game.match : null;
  return (
    <>
      <Stars />
      {match && <Sun match={match} />}
      {match && <WorldView key={match.id} game={game} match={match} rig={rig} />}
    </>
  );
}

export function Scene({ game }: { game: Game }) {
  return (
    <Canvas
      className="stage"
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, 2]}
      camera={{ fov: 48, near: 0.3, far: 1400, position: [0, 0, 200] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={['#04060b']} />
      <Director game={game} />
    </Canvas>
  );
}
