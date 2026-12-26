import { Color, Vector3, type Material, type WebGLProgramParametersWithUniforms } from 'three';
import type { Preset } from '../sim/planet';

/** Look of each preset, shared by every material in the scene. */
export const LOOK: Record<Preset, { haze: string; sun: string; sunPower: number; ambient: string; ambientPower: number; density: number }> = {
  earth: { haze: '#8ec4ff', sun: '#fff0d6', sunPower: 3.3, ambient: '#9db9e0', ambientPower: 0.85, density: 0.021 },
  mars: { haze: '#e39a63', sun: '#ffe2bd', sunPower: 3.1, ambient: '#d3a184', ambientPower: 0.8, density: 0.026 },
};

export interface HazeUniforms {
  uSun: { value: Vector3 };
  uPlanetR: { value: number };
  uHazeColor: { value: Color };
  uHazeK: { value: number };
  uTime: { value: number };
}

export function createHaze(preset: Preset, radius: number, sun: Vector3): HazeUniforms {
  return {
    uSun: { value: sun },
    uPlanetR: { value: radius },
    uHazeColor: { value: new Color(LOOK[preset].haze) },
    uHazeK: { value: LOOK[preset].density },
    uTime: { value: 0 },
  };
}

/** March the view ray through a thin shell of air: rgb is light, a is opacity. */
export const HAZE_GLSL = /* glsl */ `
uniform vec3 uSun; uniform float uPlanetR; uniform vec3 uHazeColor; uniform float uHazeK;
vec4 airAlong(vec3 ro, vec3 rd, float tmax) {
  float top = uPlanetR * 1.3;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - top * top;
  float d = b * b - c;
  if (d <= 0.0) return vec4(0.0);
  d = sqrt(d);
  float t0 = max(-b - d, 0.0);
  float t1 = min(-b + d, tmax);
  if (t1 <= t0) return vec4(0.0);
  float dt = (t1 - t0) / 10.0;
  float depth = 0.0; float lit = 0.0;
  for (int i = 0; i < 10; i++) {
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
    float r = length(p);
    float h = max((r - uPlanetR) / (uPlanetR * 0.3), 0.0);
    float dens = exp(-h * 5.5) * (1.0 - min(h, 1.0)) * dt;
    depth += dens;
    lit += dens * smoothstep(-0.35, 0.45, dot(p / r, uSun));
  }
  float sunward = max(dot(rd, uSun), 0.0);
  float day = lit / max(depth, 1e-4);
  vec3 col = uHazeColor * (0.06 + 0.8 * day) + vec3(1.0, 0.75, 0.45) * day * (0.55 * pow(sunward, 24.0) + 0.14 * pow(sunward, 4.0));
  return vec4(col, 1.0 - exp(-depth * uHazeK));
}
`;

export const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float vfbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.07 + 11.3; a *= 0.5; } return s; }
vec3 noiseGrad(vec3 p) {
  float e = 0.18; float n = vfbm(p);
  return vec3(vfbm(p + vec3(e,0,0)) - n, vfbm(p + vec3(0,e,0)) - n, vfbm(p + vec3(0,0,e)) - n) / e;
}
`;

/** Patch a standard material with haze, plus optional extra shader code. */
export function patch(
  mat: Material,
  haze: HazeUniforms,
  key: string,
  extra?: (s: WebGLProgramParametersWithUniforms) => void,
): void {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, haze);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 hw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hw = instanceMatrix * hw;
        #endif
        vWorld = (modelMatrix * hw).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; uniform float uTime;\n${NOISE_GLSL}\n${HAZE_GLSL}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec3 ray = vWorld - cameraPosition; float rayLen = length(ray);
        vec4 air = airAlong(cameraPosition, ray / rayLen, rayLen);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);`);
    extra?.(s);
  };
  mat.customProgramCacheKey = () => key;
}
