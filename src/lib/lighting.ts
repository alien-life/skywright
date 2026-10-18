import { FACE_BASIS, type Vec3 } from "./sphere/geometry";
import type { ViewPlan } from "./sphere/plans";
import { dirFromAzEl, locate } from "./scene/project";

/**
 * One key light shared by the whole panorama. Every view is generated independently, so
 * "golden hour" alone lets each call invent its own sun; instead each prompt states where this
 * light sits relative to that view's own camera (in frame at x%/y%, past an edge, or behind).
 *
 * azimuth: degrees from the forward view, positive to the right (90 = right view, 180 = back).
 * elevation: degrees above the horizon (negative = below, e.g. twilight).
 */
export interface SunSpec {
  azimuth: number;
  elevation: number;
}

/** Resolved key light: from the user's lock or from the scene plan. */
export interface KeyLight extends SunSpec {
  kind: "sun" | "moon";
}

export const DEFAULT_SUN: SunSpec = { azimuth: 35, elevation: 15 };

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function sunVector({ azimuth, elevation }: SunSpec): Vec3 {
  return dirFromAzEl(azimuth, elevation);
}

/** 8-way name for an image-plane direction (x right, y up). */
function imageDir(x: number, y: number): string {
  const ang = (Math.atan2(y, x) * 180) / Math.PI; // 0 = right, 90 = up
  const names = ["right", "top-right", "top", "top-left", "left", "bottom-left", "bottom", "bottom-right"];
  return names[((Math.round(ang / 45) % 8) + 8) % 8];
}

export function compass(az: number): string {
  const names = ["straight ahead (forward view)", "front-right", "to the right", "back-right", "directly behind", "back-left", "to the left", "front-left"];
  return names[((Math.round((((az % 360) + 360) % 360) / 45) % 8) + 8) % 8];
}

function height(el: number): string {
  if (el < 0) return `${Math.abs(Math.round(el))}° below the horizon (no direct light, only sky glow)`;
  if (el < 10) return `${Math.round(el)}° above the horizon, grazing the landscape with very long shadows`;
  if (el < 30) return `${Math.round(el)}° above the horizon (low, long shadows)`;
  if (el < 60) return `${Math.round(el)}° above the horizon`;
  return `${Math.round(el)}° above the horizon (high, short shadows)`;
}

/** Where the light is for this specific canvas, plus how it should shade the view. */
export function lightingClause(plan: ViewPlan, light: SunSpec & { kind?: KeyLight["kind"] }): string {
  const s = sunVector(light);
  const { f, r, u } = FACE_BASIS[plan.face];
  const fs = dot(f, s), rs = dot(r, s), us = dot(u, s);
  const body = light.kind ?? "sun or moon";
  const disc = light.kind ? `${light.kind} disc` : "sun or moon disc";

  const l = locate(plan, s);
  const where =
    l.kind === "in"
      ? `inside this frame, about ${l.x}% from the left edge and ${l.y}% from the top edge${light.elevation < 0 ? " (below the horizon there: show its glow, not its disc)" : `; draw its single ${disc} exactly there`}`
      : l.kind === "edge"
        ? `just outside this frame, beyond its ${l.edge}, so its ${disc} is not visible in this frame, only its light`
        : `behind the camera${l.side ? `, ${l.side}` : ""}, so no ${disc} is visible anywhere in this frame`;

  let shading: string;
  if (plan.face === "down") {
    const horiz = Math.hypot(rs, us);
    shading = horiz < 0.15
      ? "Cast shadows on the ground are short and fall almost straight down."
      : `Cast shadows on the ground point toward the ${imageDir(-rs, -us)} of the frame, away from the light.`;
  } else if (plan.face === "up") {
    shading = `The sky is brightest toward the ${imageDir(rs, us)} of the frame; cloud edges facing that way catch the light.`;
  } else if (fs > 0.35) {
    shading = "This view is backlit: rim light on silhouettes, shadows stretch toward the camera, the sky is brightest around the light.";
  } else if (fs < -0.35) {
    shading = "This view is front-lit: surfaces facing the camera are lit, shadows stretch away from the camera, the sky is darker and deeper in colour.";
  } else {
    const from = rs > 0 ? "right" : "left";
    shading = `This view is side-lit from the ${from}: shadows stretch toward the ${from === "right" ? "left" : "right"}, the sky is brightest on the ${from}.`;
  }

  const az = Math.round(((((light.azimuth + 180) % 360) + 360) % 360) - 180);
  const one = light.kind ? `exactly one ${light.kind}` : "exactly one sun or moon";
  return `Lighting (identical in every view of this panorama; keep it consistent): one key light, the ${body}${light.kind ? "" : " (or the dominant light if the scene calls for it)"}, located ${compass(light.azimuth)} (azimuth ${az}°, where 0° is the forward view and 90° the right view), ${height(light.elevation)}. In this view it is ${where}. ${shading} The whole panorama has ${one}: never draw another disc, crescent or bright glow in any other direction.`;
}
