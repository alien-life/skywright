import { FACE_BASIS, type Bounds, type Vec3 } from "../sphere/geometry";
import type { ViewPlan } from "../sphere/plans";

/**
 * Where a world direction lands relative to one canvas camera. Shared by the lighting clause,
 * the per-view scene checklist and the verifier, so all three agree on what a view can see.
 */

const rad = (d: number) => (d * Math.PI) / 180;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** azimuth: degrees from forward, + = right. elevation: degrees above the horizon. */
export function dirFromAzEl(azimuth: number, elevation: number): Vec3 {
  const c = Math.cos(rad(elevation));
  return [c * Math.sin(rad(azimuth)), Math.sin(rad(elevation)), c * Math.cos(rad(azimuth))];
}

export const FACE_BOUNDS: Bounds = { a0: -1, a1: 1, b0: -1, b1: 1 };

export type Located =
  | { kind: "in"; x: number; y: number } // percent of the canvas from left / top
  | { kind: "edge"; edge: string } // in front of the camera but past an edge or corner
  | { kind: "behind"; side: string }; // behind the camera ("" or "to the left and above")

export function locate(plan: ViewPlan, d: Vec3, bounds: Bounds = plan.bounds): Located {
  const { f, r, u } = FACE_BASIS[plan.face];
  const fs = dot(f, d), rs = dot(r, d), us = dot(u, d);
  const { a0, a1, b0, b1 } = bounds;
  if (fs > 1e-3) {
    const a = rs / fs, b = us / fs;
    if (a >= a0 && a <= a1 && b >= b0 && b <= b1) {
      return { kind: "in", x: Math.round(((a - a0) / (a1 - a0)) * 100), y: Math.round(((b1 - b) / (b1 - b0)) * 100) };
    }
    const v = b > b1 ? "top" : b < b0 ? "bottom" : "";
    const h = a > a1 ? "right" : a < a0 ? "left" : "";
    return { kind: "edge", edge: v && h ? `${v}-${h} corner` : `${v || h} edge` };
  }
  const side = [rs > 0.3 ? "to the right" : rs < -0.3 ? "to the left" : "", us > 0.3 ? "above" : us < -0.3 ? "below" : ""].filter(Boolean);
  return { kind: "behind", side: side.join(" and ") };
}

/** Angle (degrees) from direction d to the nearest point of the canvas; 0 if inside. */
export function angleToCanvas(plan: ViewPlan, d: Vec3, bounds: Bounds = plan.bounds): number {
  const { f, r, u } = FACE_BASIS[plan.face];
  const fs = dot(f, d);
  if (fs <= 1e-3) return 90; // behind the camera: never treated as partially visible
  const a = Math.min(bounds.a1, Math.max(bounds.a0, dot(r, d) / fs));
  const b = Math.min(bounds.b1, Math.max(bounds.b0, dot(u, d) / fs));
  const q: Vec3 = [f[0] + a * r[0] + b * u[0], f[1] + a * r[1] + b * u[1], f[2] + a * r[2] + b * u[2]];
  const c = dot(q, d) / Math.hypot(q[0], q[1], q[2]) / Math.hypot(d[0], d[1], d[2]);
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
}

/** Horizontal field of view of a canvas through its optical axis, in degrees. */
export function canvasHFov(bounds: Bounds): number {
  return ((Math.atan(bounds.a1) - Math.atan(bounds.a0)) * 180) / Math.PI;
}

export function describeLocated(l: Located): string {
  if (l.kind === "in") return `about ${l.x}% from the left and ${l.y}% from the top`;
  if (l.kind === "edge") return `just beyond this frame's ${l.edge}`;
  return `behind the camera${l.side ? `, ${l.side}` : ""}`;
}
