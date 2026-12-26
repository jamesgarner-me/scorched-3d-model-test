/** Minimal vector maths so the simulation can run headless, without Three.js. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const DEG = Math.PI / 180;

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => v3(a.x * s, a.y * s, a.z * s);
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 =>
  v3(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return v3(a.x / l, a.y / l, a.z / l);
};

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Wraps an angle in degrees to (-180, 180]. */
export const wrapDeg = (a: number): number => {
  const w = ((((a + 180) % 360) + 360) % 360) - 180;
  return w === -180 ? 180 : w;
};

/** Angle in radians between two unit vectors, stable for tiny and near-opposite angles. */
export const angleBetween = (a: Vec3, b: Vec3): number => Math.atan2(len(cross(a, b)), dot(a, b));

export interface Frame {
  up: Vec3;
  north: Vec3;
  east: Vec3;
}

/** Local compass frame at a point on the sphere. North points towards the +Y pole. */
export function frameAt(up: Vec3): Frame {
  const ref = Math.abs(up.y) > 0.9995 ? v3(1, 0, 0) : v3(0, 1, 0);
  const north = norm(addScaled(ref, up, -dot(ref, up)));
  return { up, north, east: cross(north, up) };
}

/** Unit direction for a bearing (degrees clockwise from north) and elevation above the horizon. */
export function aimDirection(f: Frame, bearing: number, elevation: number): Vec3 {
  const b = bearing * DEG;
  const e = elevation * DEG;
  const cn = Math.cos(b) * Math.cos(e);
  const ce = Math.sin(b) * Math.cos(e);
  const cu = Math.sin(e);
  return v3(
    f.north.x * cn + f.east.x * ce + f.up.x * cu,
    f.north.y * cn + f.east.y * ce + f.up.y * cu,
    f.north.z * cn + f.east.z * ce + f.up.z * cu,
  );
}

/** Initial great-circle bearing in degrees from the frame's origin towards a target direction. */
export function bearingTo(f: Frame, target: Vec3): number {
  return Math.atan2(dot(target, f.east), dot(target, f.north)) / DEG;
}

/** Point reached by travelling an arc (radians) from the frame's origin along a bearing (degrees). */
export function travel(f: Frame, bearing: number, arc: number): Vec3 {
  const t = aimDirection(f, bearing, 0);
  return norm(add(scale(f.up, Math.cos(arc)), scale(t, Math.sin(arc))));
}
