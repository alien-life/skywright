/**
 * Cube / sphere geometry.
 *
 * World frame: right-handed, +Y up, forward (front face) = +Z, right = +X.
 * Every face is a pinhole camera at the origin with basis {f, r, u}:
 *   direction(a, b) = f + a*r + b*u, where (a, b) are tangent-plane coordinates.
 * The face itself is the square a,b in [-1, 1] (90° FOV); canvases may extend
 * past it ("margins") and are still exact rectilinear views, so reprojection
 * between any two views is a homography (straight lines stay straight).
 *
 * Image convention for a view with bounds [a0,a1] x [b0,b1] and size W x H:
 *   a = a0 + (px + 0.5) / W * (a1 - a0)      (left -> right)
 *   b = b1 - (py + 0.5) / H * (b1 - b0)      (top  -> bottom)
 *
 * Orientations are the "turn your head" ones an image model expects:
 * up's bottom edge touches front's top edge, down's top edge touches front's
 * bottom edge, and the horizontal cross [L][F][R][B] is continuous.
 */

export type Vec3 = readonly [number, number, number];

export const FACE_IDS = ["front", "right", "back", "left", "up", "down"] as const;
export type FaceId = (typeof FACE_IDS)[number];

export interface Basis {
  f: Vec3;
  r: Vec3;
  u: Vec3;
}

export const FACE_BASIS: Record<FaceId, Basis> = {
  front: { f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },
  right: { f: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },
  back: { f: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
  left: { f: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
  up: { f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },
  down: { f: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },
};

/** Human label used in prompts. */
export const FACE_LABEL: Record<FaceId, string> = {
  front: "forward",
  right: "right",
  back: "backward",
  left: "left",
  up: "overhead",
  down: "downward",
};

/** Which cube face a direction falls on (largest absolute component). */
export function ownerFace(x: number, y: number, z: number): FaceId {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) return x > 0 ? "right" : "left";
  if (ay >= az) return y > 0 ? "up" : "down";
  return z > 0 ? "front" : "back";
}

export interface Bounds {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** Equirect pixel center -> unit direction. Center column = front, +x = turning right. */
export function equirectDirection(px: number, py: number, w: number, h: number, out: Float64Array): void {
  const lon = ((px + 0.5) / w) * 2 * Math.PI - Math.PI;
  const lat = Math.PI / 2 - ((py + 0.5) / h) * Math.PI;
  const c = Math.cos(lat);
  out[0] = c * Math.sin(lon);
  out[1] = Math.sin(lat);
  out[2] = c * Math.cos(lon);
}

export function smoothstep01(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}
