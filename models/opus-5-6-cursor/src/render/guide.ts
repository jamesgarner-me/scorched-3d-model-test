import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';

const MAX_DOTS = 90;

/** Evenly spaced dots along the opening of the arc, fading out before they give anything away. */
export class GuideLine {
  readonly points: THREE.Points;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_DOTS * 3), 3));
    this.geometry.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array(MAX_DOTS), 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0.45 }, uScale: { value: 800 } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aFade;
        uniform float uScale;
        varying float vFade;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFade = aFade;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(0.24 * uScale / -mv.z, 4.0, 22.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vFade;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          float a = (1.0 - smoothstep(0.72, 0.98, r)) * uOpacity * (0.25 + 0.75 * vFade);
          vec3 col = mix(vec3(1.0, 0.72, 0.25), vec3(1.0, 0.97, 0.9), 1.0 - smoothstep(0.3, 0.62, r));
          gl_FragColor = vec4(col, a * 1.5);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.geometry.setDrawRange(0, 0);
  }

  update(path: Vec3[] | null, opacity: number, viewScale: number): void {
    this.points.visible = !!path;
    if (!path) return;
    this.material.uniforms.uOpacity.value = opacity;
    this.material.uniforms.uScale.value = viewScale;
    const position = this.geometry.attributes.position as THREE.BufferAttribute;
    const fade = this.geometry.attributes.aFade as THREE.BufferAttribute;
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y, path[i].z - path[i - 1].z);
    }
    const gap = Math.max(0.62, length / (MAX_DOTS - 1));
    let due = 0.25;
    let run = 0;
    let n = 0;
    for (let i = 1; i < path.length && n < MAX_DOTS; i++) {
      const a = path[i - 1];
      const b = path[i];
      const seg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      while (due <= run + seg && n < MAX_DOTS) {
        const t = (due - run) / (seg || 1);
        position.setXYZ(n, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
        fade.setX(n, 1 - due / length);
        n++;
        due += gap;
      }
      run += seg;
    }
    position.needsUpdate = true;
    fade.needsUpdate = true;
    this.geometry.setDrawRange(0, n);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
