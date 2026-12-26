/** Minimal vector maths so the simulation never needs Three.js. */
export interface V3 { x: number; y: number; z: number }

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addScaled = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const dist = (a: V3, b: V3): number => len(sub(a, b));
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
export const lerpV = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const DEG = Math.PI / 180;

/** Angle between two unit vectors. */
export const angleBetween = (a: V3, b: V3): number => Math.acos(clamp(dot(a, b), -1, 1));

/** Local frame on the sphere. Bearing is measured clockwise from north towards east. */
export interface Frame { up: V3; north: V3; east: V3 }
export function frameAt(dir: V3): Frame {
  const up = norm(dir);
  const pole = Math.abs(up.y) > 0.999 ? v3(0, 0, -1) : v3(0, 1, 0);
  const north = norm(addScaled(pole, up, -dot(pole, up)));
  return { up, north, east: cross(north, up) };
}

/** Unit direction for a bearing / elevation in degrees. */
export function aimDirection(f: Frame, bearing: number, elevation: number): V3 {
  const b = bearing * DEG;
  const e = elevation * DEG;
  const n = Math.cos(b) * Math.cos(e);
  const ea = Math.sin(b) * Math.cos(e);
  const u = Math.sin(e);
  return {
    x: f.north.x * n + f.east.x * ea + f.up.x * u,
    y: f.north.y * n + f.east.y * ea + f.up.y * u,
    z: f.north.z * n + f.east.z * ea + f.up.z * u,
  };
}

export const wrapDeg = (d: number): number => ((d % 360) + 360) % 360;
/** Shortest signed difference b - a in degrees. */
export const deltaDeg = (a: number, b: number): number => ((b - a + 540) % 360 + 360) % 360 - 180;

/** Great-circle bearing in degrees from one surface direction to another. */
export function bearingTo(f: Frame, to: V3): number {
  return wrapDeg(Math.atan2(dot(to, f.east), dot(to, f.north)) / DEG);
}
