import * as THREE from 'three';
import { GRID, VERTEX_COUNT, vertexIndex, type Planet } from '../sim/planet';
import { clamp, norm, smoothstep, type Vec3 } from '../sim/vec';
import { ATMOSPHERE_GLSL, NOISE_GLSL, type AtmosphereUniforms } from './atmosphere';

const CHUNKS = 4;
const CELLS = GRID / CHUNKS;
const SIDE = CELLS + 1;

const c = (hex: string): THREE.Color => new THREE.Color(hex);

const EARTH = {
  deep: c('#0f2b3a'),
  shoal: c('#8c8a62'),
  sand: c('#cdb98a'),
  lush: c('#47702f'),
  forest: c('#2f5528'),
  dry: c('#94894a'),
  brown: c('#7b6243'),
  rock: c('#746d66'),
  snow: c('#f1f5f8'),
  soil: c('#5d432c'),
};
const MARS = {
  low: c('#8a4326'),
  mid: c('#b45f36'),
  dust: c('#d39464'),
  basalt: c('#54302a'),
  cliff: c('#74382a'),
  frost: c('#ecdccf'),
  soil: c('#4a2017'),
};
const CHAR = c('#241910');

const out = new THREE.Color();

/** Colour of a terrain vertex from height, slope and moisture, plus whatever has been blown up. */
export function groundColour(planet: Planet, i: number): THREE.Color {
  const { dirs, normals, base, heights, moisture, scorch } = planet;
  const o = i * 3;
  const h = base[i];
  const m = moisture[i];
  const slope =
    1 - clamp(dirs[o] * normals[o] + dirs[o + 1] * normals[o + 1] + dirs[o + 2] * normals[o + 2], 0, 1);
  const lat = Math.abs(dirs[o + 1]);
  let soil: THREE.Color;
  if (planet.preset.id === 'earth') {
    soil = EARTH.soil;
    if (h < 0) {
      out.copy(EARTH.shoal).lerp(EARTH.deep, smoothstep(0, 2.2, -h));
    } else {
      out.copy(EARTH.lush).lerp(EARTH.forest, smoothstep(0.05, 0.4, m));
      out.lerp(EARTH.dry, smoothstep(0.02, -0.35, m) * 0.85);
      out.lerp(EARTH.brown, smoothstep(1.9, 3.7, h + m * 1.6));
      out.lerp(EARTH.sand, 1 - smoothstep(0.16, 0.5, h + m * 0.25));
      out.lerp(EARTH.rock, smoothstep(0.1, 0.24, slope));
      const line = 4.1 - smoothstep(0.7, 0.98, lat) * 3 + m * 1.1;
      out.lerp(EARTH.snow, smoothstep(line - 0.35, line + 0.55, h) * (1 - smoothstep(0.3, 0.5, slope)));
    }
  } else {
    soil = MARS.soil;
    out.copy(MARS.low).lerp(MARS.mid, smoothstep(-2.5, 1.2, h));
    out.lerp(MARS.dust, smoothstep(0.0, 0.42, m) * 0.8);
    out.lerp(MARS.basalt, smoothstep(-0.12, -0.45, m) * 0.85);
    out.lerp(MARS.dust, smoothstep(2.6, 5, h) * 0.5);
    out.lerp(MARS.cliff, smoothstep(0.05, 0.36, slope));
    out.lerp(MARS.frost, smoothstep(0.93, 0.975, lat + m * 0.035) * 0.55);
  }
  const dug = h - heights[i];
  if (dug > 0.02) out.lerp(soil, smoothstep(0.02, 0.5, dug));
  if (scorch[i] > 0) out.lerp(CHAR, scorch[i] * 0.68);
  return out;
}

export function createTerrainMaterial(air: AtmosphereUniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, air);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vWorld;\n${NOISE_GLSL}\n${ATMOSPHERE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        float eye = distance(vWorld, cameraPosition);
        float closeUp = 1.0 - smoothstep(18.0, 70.0, eye);
        float grain = vnoise(vWorld * 0.55) * 0.5 + vnoise(vWorld * 1.7) * 0.3 + vnoise(vWorld * 6.0) * 0.2 * closeUp;
        diffuseColor.rgb *= 0.72 + 0.56 * grain;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        if (closeUp > 0.0) {
          vec3 q = vWorld * 2.6;
          float n0 = vnoise(q) + 0.5 * vnoise(q * 2.7);
          vec3 bump = vec3(
            vnoise(q + vec3(0.12, 0, 0)) + 0.5 * vnoise((q + vec3(0.12, 0, 0)) * 2.7),
            vnoise(q + vec3(0, 0.12, 0)) + 0.5 * vnoise((q + vec3(0, 0.12, 0)) * 2.7),
            vnoise(q + vec3(0, 0, 0.12)) + 0.5 * vnoise((q + vec3(0, 0, 0.12)) * 2.7)) - n0;
          normal = normalize(normal - (viewMatrix * vec4(bump, 0.0)).xyz * 1.15 * closeUp);
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `#include <opaque_fragment>
        vec4 haze = airlight(cameraPosition, (vWorld - cameraPosition) / eye, eye);
        // Physically thin up close, so nearby soil and craters keep their own colour.
        haze *= 0.5 * smoothstep(0.0, 110.0, eye);
        gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - haze.a) + haze.rgb;`,
      );
  };
  return mat;
}

interface Chunk {
  mesh: THREE.Mesh;
  face: number;
  ci: number;
  cj: number;
  centre: THREE.Vector3;
  /** Cosine-space reach is awkward to add, so keep the chunk's angular radius. */
  angle: number;
}

/** The visible ground. Chunked so a crater re-uploads a handful of small buffers, not the planet. */
export class TerrainMesh {
  readonly group = new THREE.Group();
  private readonly chunks: Chunk[] = [];

  constructor(
    private readonly planet: Planet,
    readonly material: THREE.Material,
  ) {
    const index: number[] = [];
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const a = j * SIDE + i;
        index.push(a, a + 1, a + SIDE + 1, a, a + SIDE + 1, a + SIDE);
      }
    }
    const shared = new THREE.BufferAttribute(new Uint16Array(index), 1);
    for (let face = 0; face < 6; face++) {
      for (let cj = 0; cj < CHUNKS; cj++) {
        for (let ci = 0; ci < CHUNKS; ci++) {
          const geo = new THREE.BufferGeometry();
          for (const name of ['position', 'normal', 'color']) {
            geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3));
          }
          geo.setIndex(shared);
          const mesh = new THREE.Mesh(geo, material);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const at = (i: number, j: number): THREE.Vector3 =>
            new THREE.Vector3().fromArray(planet.dirs, vertexIndex(face, ci * CELLS + i, cj * CELLS + j) * 3);
          const centre = at(CELLS / 2, CELLS / 2);
          const angle = Math.max(
            ...[at(0, 0), at(CELLS, 0), at(0, CELLS), at(CELLS, CELLS)].map((p) => p.angleTo(centre)),
          );
          const chunk = { mesh, face, ci, cj, centre, angle };
          this.fill(chunk);
          this.chunks.push(chunk);
          this.group.add(mesh);
        }
      }
    }
  }

  private fill({ mesh, face, ci, cj }: Chunk): void {
    const { planet } = this;
    const { position, normal, color } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    let v = 0;
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++, v++) {
        const k = vertexIndex(face, ci * CELLS + i, cj * CELLS + j);
        const r = planet.radius + planet.heights[k];
        position.setXYZ(v, planet.dirs[k * 3] * r, planet.dirs[k * 3 + 1] * r, planet.dirs[k * 3 + 2] * r);
        normal.setXYZ(v, planet.normals[k * 3], planet.normals[k * 3 + 1], planet.normals[k * 3 + 2]);
        const tint = groundColour(planet, k);
        color.setXYZ(v, tint.r, tint.g, tint.b);
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    color.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  }

  /** Refreshes the chunks around a blast. */
  update(point: Vec3, radius: number): void {
    const d = norm(point);
    const dir = new THREE.Vector3(d.x, d.y, d.z);
    const reach = (radius * 2.4) / this.planet.radius;
    for (const chunk of this.chunks) if (chunk.centre.angleTo(dir) < chunk.angle + reach) this.fill(chunk);
  }

  dispose(): void {
    for (const { mesh } of this.chunks) mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Open water as one mesh. Depth comes from the terrain as generated, so craters never flood or drain it. */
export function createWater(planet: Planet, air: AtmosphereUniforms): THREE.Mesh | null {
  if (!planet.preset.hasWater) return null;
  const { base, dirs, radius } = planet;
  const remap = new Int32Array(VERTEX_COUNT).fill(-1);
  const positions: number[] = [];
  const depths: number[] = [];
  const index: number[] = [];
  const vertex = (k: number): number => {
    if (remap[k] < 0) {
      remap[k] = depths.length;
      positions.push(dirs[k * 3] * radius, dirs[k * 3 + 1] * radius, dirs[k * 3 + 2] * radius);
      depths.push(-base[k]);
    }
    return remap[k];
  };
  for (let face = 0; face < 6; face++) {
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = vertexIndex(face, i, j);
        const b = vertexIndex(face, i + 1, j);
        const d = vertexIndex(face, i + 1, j + 1);
        const e = vertexIndex(face, i, j + 1);
        if (Math.min(base[a], base[b], base[d], base[e]) >= 0) continue;
        index.push(vertex(a), vertex(b), vertex(d), vertex(a), vertex(d), vertex(e));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
  geo.setIndex(index);
  const mat = new THREE.ShaderMaterial({
    uniforms: air,
    transparent: true,
    vertexShader: /* glsl */ `
      attribute float aDepth;
      varying float vDepth;
      varying vec3 vWorld;
      void main() {
        vDepth = aDepth;
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vDepth;
      varying vec3 vWorld;
      uniform float uTime;
      ${NOISE_GLSL}
      ${ATMOSPHERE_GLSL}
      float swell(vec3 p) {
        return vnoise(p * 1.1 + vec3(uTime * 0.35, 0.0, uTime * 0.2))
             + 0.5 * vnoise(p * 2.7 - vec3(0.0, uTime * 0.5, uTime * 0.3));
      }
      void main() {
        if (vDepth <= 0.0) discard;
        vec3 up = normalize(vWorld);
        vec3 toEye = cameraPosition - vWorld;
        float eye = length(toEye);
        toEye /= eye;
        float calm = 1.0 / (1.0 + eye * 0.045);
        float s0 = swell(vWorld);
        vec3 g = vec3(swell(vWorld + vec3(0.2, 0, 0)), swell(vWorld + vec3(0, 0.2, 0)), swell(vWorld + vec3(0, 0, 0.2))) - s0;
        vec3 n = normalize(up - g * 0.75 * calm);
        float day = smoothstep(-0.2, 0.35, dot(up, uSun));
        float lit = 0.18 + 0.82 * max(dot(n, uSun), 0.0);
        vec3 body = mix(vec3(0.10, 0.36, 0.38), vec3(0.012, 0.075, 0.15), smoothstep(0.0, 1.9, vDepth));
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, toEye), 0.0), 5.0);
        vec3 col = body * lit * 1.5 + uSky * 0.55 * fres * day;
        vec3 halfway = normalize(uSun + toEye);
        col += vec3(1.0, 0.93, 0.8) * pow(max(dot(n, halfway), 0.0), 260.0) * 3.2 * day;
        col += vec3(1.0, 0.93, 0.8) * pow(max(dot(n, halfway), 0.0), 36.0) * 0.14 * day;
        float wash = 0.10 + 0.06 * sin(uTime * 0.9 + s0 * 7.0);
        float foam = (1.0 - smoothstep(wash * 0.5, wash + 0.07, vDepth)) * smoothstep(0.35, 0.75, vnoise(vWorld * 4.0 + uTime * 0.25) + 0.25);
        col = mix(col, vec3(0.92, 0.96, 0.98) * (0.15 + lit), foam * 0.75);
        float a = max(mix(0.5, 0.96, smoothstep(0.0, 1.3, vDepth)), max(fres, foam * 0.8));
        vec4 haze = airlight(cameraPosition, -toEye, eye) * 0.6 * smoothstep(0.0, 110.0, eye);
        gl_FragColor = vec4(col * (1.0 - haze.a) + haze.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  return mesh;
}

/** Cloud deck on Earth, thin dust veils on Mars. Clears around the tanks so nobody is hidden by weather. */
export function createClouds(planet: Planet, air: AtmosphereUniforms): THREE.Mesh {
  const earth = planet.preset.id === 'earth';
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...air,
      uCover: { value: earth ? 0.54 : 0.5 },
      uOpacity: { value: 1 },
      uStrength: { value: earth ? 0.88 : 0.42 },
      uTint: { value: earth ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(0.93, 0.68, 0.47) },
      uSites: { value: planet.sites.map((s) => new THREE.Vector3(s.x, s.y, s.z)) },
      uAxis: { value: new THREE.Vector3(planet.windAxis.x, planet.windAxis.y, planet.windAxis.z) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform float uTime;
      uniform float uCover;
      uniform float uOpacity;
      uniform float uStrength;
      uniform vec3 uTint;
      uniform vec3 uSites[2];
      uniform vec3 uAxis;
      ${NOISE_GLSL}
      ${ATMOSPHERE_GLSL}
      float puffs(vec3 p) {
        return vnoise(p) * 0.5 + vnoise(p * 2.1 + 4.0) * 0.27 + vnoise(p * 4.4 - 2.0) * 0.15 + vnoise(p * 9.3) * 0.08;
      }
      void main() {
        vec3 up = normalize(vWorld);
        // Drift with the wind: rotate the sample point about the wind axis.
        float a = -uTime * 0.006;
        vec3 q = up * cos(a) + cross(uAxis, up) * sin(a) + uAxis * dot(uAxis, up) * (1.0 - cos(a));
        q *= vec3(1.0, 1.35, 1.0);
        vec3 warp = vec3(vnoise(q * 3.0), vnoise(q * 3.0 + 7.0), vnoise(q * 3.0 + 13.0)) - 0.5;
        float d = puffs(q * 4.2 + warp * 1.5);
        float body = smoothstep(uCover, uCover + 0.17, d);
        float clear = smoothstep(0.972, 0.90, max(dot(up, uSites[0]), dot(up, uSites[1])));
        vec3 toFrag = vWorld - cameraPosition;
        float eye = length(toFrag);
        float alpha = body * uStrength * uOpacity * clear * smoothstep(5.0, 22.0, eye);
        // Seen from space, thin the deck at the limb, where it would smear edge-on.
        float outside = step(length(vWorld), length(cameraPosition));
        alpha *= mix(1.0, smoothstep(0.02, 0.34, abs(dot(toFrag, up)) / eye), outside);
        if (alpha < 0.004) discard;
        float s = dot(up, uSun);
        float self = clamp((d - puffs((q + uSun * 0.045) * 4.2 + warp * 1.5)) * 2.6 + 0.72, 0.42, 1.12);
        vec3 col = uTint * mix(vec3(0.03, 0.04, 0.07), vec3(1.25), smoothstep(-0.16, 0.4, s)) * self;
        col = mix(col, uDusk * 0.8 * uTint, (1.0 - smoothstep(0.0, 0.32, abs(s - 0.04))) * 0.45);
        vec4 haze = airlight(cameraPosition, toFrag / eye, eye) * 0.62;
        gl_FragColor = vec4(col * (1.0 - haze.a) + haze.rgb, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(planet.radius * 1.15 + 1.5, 128, 80), mat);
  mesh.renderOrder = 3;
  return mesh;
}
