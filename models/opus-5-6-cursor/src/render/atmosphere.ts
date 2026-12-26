import * as THREE from 'three';
import type { Planet, PresetId } from '../sim/planet';
import type { Vec3 } from '../sim/vec';

interface Air {
  sky: [number, number, number];
  dusk: [number, number, number];
  density: number;
  scaleHeight: number;
}

const AIR: Record<PresetId, Air> = {
  earth: { sky: [0.3, 0.56, 1.05], dusk: [1.0, 0.46, 0.2], density: 0.068, scaleHeight: 0.045 },
  // Martian dust scatters forwards, so days are butterscotch and dusk turns blue.
  mars: { sky: [0.92, 0.6, 0.38], dusk: [0.42, 0.5, 0.72], density: 0.07, scaleHeight: 0.055 },
};

/** One set of uniforms per planet, shared by every material that needs haze. */
export interface AtmosphereUniforms {
  [name: string]: THREE.IUniform;
  uSun: THREE.IUniform<THREE.Vector3>;
  uRadius: THREE.IUniform<number>;
  uAirTop: THREE.IUniform<number>;
  uScaleH: THREE.IUniform<number>;
  uSky: THREE.IUniform<THREE.Vector3>;
  uDusk: THREE.IUniform<THREE.Vector3>;
  uDensity: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

export function createAtmosphere(planet: Planet, sun: Vec3): AtmosphereUniforms {
  const air = AIR[planet.preset.id];
  return {
    uSun: { value: new THREE.Vector3(sun.x, sun.y, sun.z) },
    uRadius: { value: planet.radius },
    uAirTop: { value: planet.radius * 1.32 },
    uScaleH: { value: planet.radius * air.scaleHeight },
    uSky: { value: new THREE.Vector3(...air.sky) },
    uDusk: { value: new THREE.Vector3(...air.dusk) },
    uDensity: { value: air.density },
    uTime: { value: 0 },
  };
}

export const airDensity = (preset: PresetId): number => AIR[preset].density;

export const NOISE_GLSL = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

/** In-scattered light (rgb) and opacity (a) of the air between the eye and a point. */
export const ATMOSPHERE_GLSL = /* glsl */ `
uniform vec3 uSun;
uniform float uRadius;
uniform float uAirTop;
uniform float uScaleH;
uniform vec3 uSky;
uniform vec3 uDusk;
uniform float uDensity;

vec4 airlight(vec3 o, vec3 d, float reach) {
  float b = dot(o, d);
  float c = dot(o, o) - uAirTop * uAirTop;
  float h = b * b - c;
  if (h <= 0.0) return vec4(0.0);
  h = sqrt(h);
  float t0 = max(-b - h, 0.0);
  float t1 = min(-b + h, reach);
  if (t1 <= t0) return vec4(0.0);
  const int STEPS = 10;
  float dt = (t1 - t0) / float(STEPS);
  float depth = 0.0;
  vec3 light = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = o + d * (t0 + dt * (float(i) + 0.5));
    float r = length(p);
    float dens = exp(-max(r - uRadius, 0.0) / uScaleH) * uDensity * dt;
    float s = dot(p / r, uSun);
    vec3 tint = mix(uDusk, uSky, smoothstep(-0.05, 0.42, s)) * smoothstep(-0.28, 0.32, s);
    light += tint * dens * exp(-depth - dens * 0.5);
    depth += dens;
  }
  float mu = max(dot(d, uSun), 0.0);
  light *= 0.72 + 0.28 * mu * mu + 0.9 * pow(mu, 24.0);
  return vec4(light, 1.0 - exp(-depth));
}
`;

/** The sky itself: the far side of the air shell, so terrain always sits in front of it. */
export function createSkyMaterial(uniforms: AtmosphereUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      ${ATMOSPHERE_GLSL}
      void main() {
        gl_FragColor = airlight(cameraPosition, normalize(vWorld - cameraPosition), 1e6);
        gl_FragColor.rgb *= 1.35;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
