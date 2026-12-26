import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, DodecahedronGeometry, DoubleSide,
  InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import type { Game } from '../game/Game';
import type { Match } from '../sim/match';
import { gridDirections, VERTEX_COUNT, type Planet } from '../sim/planet';
import { Rng } from '../sim/rng';
import { dot, type V3 } from '../sim/vec';
import { HAZE_GLSL, NOISE_GLSL, LOOK, patch, type HazeUniforms } from './haze';
import { buildTerrain, buildWater, createPainter, updateTerrain } from './terrainMesh';

interface Props { game: Game; match: Match; haze: HazeUniforms }

export function PlanetView({ game, match, haze }: Props) {
  const { planet } = match.world;
  return (
    <>
      <Terrain game={game} match={match} haze={haze} />
      {planet.hasWater && <Water planet={planet} haze={haze} />}
      <Scenery game={game} match={match} haze={haze} />
      <Sky planet={planet} haze={haze} />
      <Clouds planet={planet} haze={haze} />
      <Stars seed={planet.seed} />
      <Sun haze={haze} color={LOOK[planet.preset].sun} />
    </>
  );
}

function Terrain({ game, match, haze }: Props) {
  const { planet } = match.world;
  const paint = useMemo(() => createPainter(planet), [planet]);
  const tiles = useMemo(() => buildTerrain(planet, paint), [planet, paint]);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    patch(m, haze, 'terrain', (s) => {
      s.fragmentShader = s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float camD = length(vWorld - cameraPosition);
          float nearK = 1.0 - smoothstep(25.0, 90.0, camD);
          float g1 = vfbm(vWorld * 0.55);
          float g2 = vfbm(vWorld * 3.1);
          diffuseColor.rgb *= 0.62 + 0.8 * g1 + (g2 - 0.47) * 0.7 * nearK;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 bump = noiseGrad(vWorld * 0.9) * 0.3 + noiseGrad(vWorld * 3.7) * 0.22 * nearK;
          normal = normalize(normal - (viewMatrix * vec4(bump, 0.0)).xyz);`);
    });
    return m;
  }, [haze]);
  useEffect(() => game.onEvent((e) => {
    if (e.type === 'impact' && e.report.hit.kind !== 'lost' && e.report.hit.kind !== 'water') {
      const t0 = performance.now();
      updateTerrain(planet, tiles, paint, e.report.hit.point, game.tuning.get('craterRadius') * 1.8);
      game.metrics.craterMs += performance.now() - t0;
    }
  }), [game, planet, tiles, paint]);
  useEffect(() => () => {
    tiles.forEach((t) => t.geometry.dispose());
    material.dispose();
  }, [tiles, material]);
  return <>{tiles.map((t, i) => <mesh key={i} geometry={t.geometry} material={material} castShadow receiveShadow />)}</>;
}

function Water({ planet, haze }: { planet: Planet; haze: HazeUniforms }) {
  const geometry = useMemo(() => buildWater(planet), [planet]);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ color: '#1b6f93', roughness: 0.16, metalness: 0.05, transparent: true });
    patch(m, haze, 'water', (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aDepth; varying float vDepth;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDepth;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float dp = max(vDepth, 0.0);
          diffuseColor.rgb = mix(vec3(0.07, 0.42, 0.44), vec3(0.008, 0.075, 0.19), smoothstep(0.1, 3.6, dp));
          float ripple = vnoise(vWorld * 1.6 + uTime * 0.25);
          float foam = smoothstep(0.42, 0.0, dp + (ripple - 0.5) * 0.5 + 0.12 * sin(uTime * 0.9 + dp * 9.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.93, 0.95), foam * 0.7);
          diffuseColor.a = mix(0.5, 0.95, smoothstep(0.0, 1.8, dp));
          diffuseColor.a = max(diffuseColor.a, foam * 0.75);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float wd = length(vWorld - cameraPosition);
          vec3 wv = noiseGrad(vWorld * 0.8 + vec3(uTime * 0.22, 0.0, uTime * 0.16)) * 0.2
                  + noiseGrad(vWorld * 2.6 - vec3(0.0, uTime * 0.5, uTime * 0.3)) * 0.13 * (1.0 - smoothstep(20.0, 90.0, wd));
          normal = normalize(normal - (viewMatrix * vec4(wv, 0.0)).xyz);`);
    });
    return m;
  }, [haze]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  return <mesh geometry={geometry} material={material} renderOrder={2} receiveShadow />;
}

/** Trees and boulders. Purely visual; shells ignore them and craters clear them. */
function Scenery({ game, match, haze }: Props) {
  const { planet, spawns } = match.world;
  const { meshes, items } = useMemo(() => {
    const rng = new Rng(planet.seed, 'scenery');
    const earth = planet.preset === 'earth';
    const paint = createPainter(planet);
    const D = gridDirections();
    const items: { p: V3; mesh: number; slot: number }[] = [];
    const mats: Matrix4[][] = [[], []];
    const cols: Color[][] = [[], []];
    const up = new Vector3(0, 1, 0);
    const place = (mesh: number, d: V3, lift: number, s: Vector3, color: Color, tilt = 0) => {
      const p = planet.surfacePoint(d, lift);
      const q = new Quaternion().setFromUnitVectors(up, new Vector3(d.x, d.y, d.z));
      q.multiply(new Quaternion().setFromAxisAngle(up, rng.range(0, 6.28)));
      if (tilt) q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt));
      items.push({ p, mesh, slot: mats[mesh].length });
      mats[mesh].push(new Matrix4().compose(new Vector3(p.x, p.y, p.z), q, s));
      cols[mesh].push(color);
    };
    const nearTank = (d: V3) => spawns.some((s) => dot(s, d) > Math.cos(5.5 / planet.radius));
    for (let k = 0; k < 24000 && mats[0].length + mats[1].length < (earth ? 5200 : 1500); k++) {
      const i = Math.floor(rng.next() * VERTEX_COUNT);
      const d = { x: D[i * 3], y: D[i * 3 + 1], z: D[i * 3 + 2] };
      const h = planet.heights[i];
      if (nearTank(d) || (planet.hasWater && h < 0.5)) continue;
      const slope = planet.slope(d, 1);
      const c = paint(i);
      const green = c[1] - Math.max(c[0], c[2]);
      if (earth && green > 0.02 && slope < 0.5 && h < 5) {
        const s = rng.range(0.55, 1.15);
        const shade = rng.range(0.6, 1.1);
        place(0, d, s * 0.62, new Vector3(s * 0.42, s * 1.5, s * 0.42), new Color(0.075 * shade, 0.19 * shade, 0.06 * shade));
      } else if (rng.next() < (earth ? 0.05 : 0.16)) {
        const s = 0.12 + 0.6 * Math.pow(rng.next(), 4);
        const v = rng.range(0.55, 0.9);
        place(1, d, s * 0.2, new Vector3(s, s * rng.range(0.6, 1), s * rng.range(0.7, 1.2)), new Color(c[0] * v, c[1] * v, c[2] * v), rng.range(-0.5, 0.5));
      }
    }
    const make = (g: BufferGeometry, k: number, key: string) => {
      const mat = new MeshStandardMaterial({ roughness: 1, flatShading: true });
      patch(mat, haze, key);
      const m = new InstancedMesh(g, mat, Math.max(1, mats[k].length));
      m.count = mats[k].length;
      mats[k].forEach((mm, j) => { m.setMatrixAt(j, mm); m.setColorAt(j, cols[k][j]); });
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      return m;
    };
    return { meshes: [make(new ConeGeometry(1, 1, 7, 1), 0, 'tree'), make(new DodecahedronGeometry(1, 0), 1, 'rock')], items };
  }, [planet, spawns, haze]);
  useEffect(() => game.onEvent((e) => {
    if (e.type !== 'impact' || !e.report.carved) return;
    const c = e.report.hit.point;
    const r = game.tuning.get('craterRadius') + 0.6;
    const gone = new Matrix4().makeScale(0, 0, 0);
    for (const it of items) {
      if (Math.hypot(it.p.x - c.x, it.p.y - c.y, it.p.z - c.z) > r) continue;
      meshes[it.mesh].setMatrixAt(it.slot, gone);
      meshes[it.mesh].instanceMatrix.needsUpdate = true;
    }
  }), [game, items, meshes]);
  useEffect(() => () => meshes.forEach((m) => { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); m.dispose(); }), [meshes]);
  return <>{meshes.map((m, i) => <primitive key={i} object={m} dispose={null} />)}</>;
}

const WORLD_VERT = /* glsl */ `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

function Sky({ planet, haze }: { planet: Planet; haze: HazeUniforms }) {
  const material = useMemo(() => new ShaderMaterial({
    uniforms: { ...haze },
    vertexShader: WORLD_VERT,
    fragmentShader: `varying vec3 vWorld; ${HAZE_GLSL}
      void main() {
        vec4 a = airAlong(cameraPosition, normalize(vWorld - cameraPosition), 1e5);
        // Deepen toward the zenith, pale at the horizon.
        float thick = 1.0 - pow(1.0 - a.a, 3.4);
        vec3 deep = uHazeColor * uHazeColor;
        gl_FragColor = vec4(a.rgb * mix(deep / max(max(deep.r, deep.g), deep.b) * 1.05, vec3(1.0), a.a), thick);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: BackSide, transparent: true, depthWrite: false,
  }), [haze]);
  return (
    <mesh renderOrder={1} material={material} frustumCulled={false}>
      <sphereGeometry args={[planet.radius * 4.6, 48, 32]} />
    </mesh>
  );
}

function Clouds({ planet, haze }: { planet: Planet; haze: HazeUniforms }) {
  const material = useMemo(() => new ShaderMaterial({
    uniforms: {
      ...haze,
      uTint: { value: new Color(planet.preset === 'earth' ? '#ffffff' : '#d99a6c') },
      uCover: { value: planet.preset === 'earth' ? 0.53 : 0.5 },
      uMax: { value: planet.preset === 'earth' ? 0.8 : 0.28 },
      uSeed: { value: (planet.seed % 997) * 0.13 },
    },
    vertexShader: WORLD_VERT,
    fragmentShader: `varying vec3 vWorld; uniform float uTime, uCover, uMax, uSeed; uniform vec3 uTint; ${NOISE_GLSL} ${HAZE_GLSL}
      void main() {
        vec3 d = normalize(vWorld);
        float a = uTime * 0.008;
        vec3 q = vec3(d.x * cos(a) - d.z * sin(a), d.y, d.x * sin(a) + d.z * cos(a));
        vec3 w = q * 3.2 + uSeed;
        float n = vfbm(w + vfbm(w * 1.3 + 4.0) * 1.1);
        float n2 = vfbm(q * 13.0 + uSeed);
        float c = smoothstep(uCover, uCover + 0.2, n * 0.82 + n2 * 0.2);
        float near = smoothstep(5.0, 40.0, length(vWorld - cameraPosition));
        float day = smoothstep(-0.3, 0.5, dot(d, uSun));
        vec3 col = uTint * (0.1 + 0.95 * day) * (0.78 + 0.35 * n2);
        gl_FragColor = vec4(col, c * uMax * near * smoothstep(0.02, 0.3, abs(dot(d, normalize(vWorld - cameraPosition)))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: DoubleSide, transparent: true, depthWrite: false,
  }), [haze, planet]);
  return (
    <mesh renderOrder={3} material={material} frustumCulled={false}>
      <sphereGeometry args={[planet.radius + Math.max(10.5, planet.maxHeight + 1.5), 96, 64]} />
    </mesh>
  );
}

function Stars({ seed }: { seed: number }) {
  const geometry = useMemo(() => {
    const rng = new Rng(seed, 'stars');
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const d = rng.unit();
      pos.set([d.x * 1400, d.y * 1400, d.z * 1400], i * 3);
      const b = 0.15 + 0.85 * Math.pow(rng.next(), 5);
      const warm = rng.range(0.75, 1);
      col.set([b, b * rng.range(0.85, 1), b * warm], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    return g;
  }, [seed]);
  return (
    <points geometry={geometry} frustumCulled={false} renderOrder={-1}>
      <pointsMaterial size={2.1} sizeAttenuation={false} vertexColors depthWrite={false} />
    </points>
  );
}

export function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,.85)');
  g.addColorStop(0.3, 'rgba(255,255,255,.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

function Sun({ haze, color }: { haze: HazeUniforms; color: string }) {
  const map = useMemo(glowTexture, []);
  const p = haze.uSun.value.clone().multiplyScalar(1200);
  return (
    <sprite position={p} scale={260} renderOrder={1}>
      <spriteMaterial map={map} color={color} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/** Keeps shader time on the pausable game clock and the haze slider live. */
export function HazeClock({ game, match, haze }: Props) {
  const base = useRef(LOOK[match.preset].density);
  useFrame((_, dt) => {
    haze.uTime.value += game.gameDt(dt);
    haze.uHazeK.value = base.current * game.tuning.get('hazeDensity');
  });
  return null;
}
