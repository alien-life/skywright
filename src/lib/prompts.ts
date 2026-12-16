import { lightingClause, type KeyLight, type SunSpec } from "./lighting";
import { planClause } from "./scene/checklist";
import type { ScenePlan } from "./scene/plan";
import { FACE_LABEL, type FaceId } from "./sphere/geometry";
import { neighbourOnSide, type Side, type ViewPlan } from "./sphere/plans";

const DIRECTION: Record<FaceId, string> = {
  front: "",
  right: "This view faces 90° to the right of the forward view. The horizon is level and lies exactly on the horizontal center line of the image.",
  left: "This view faces 90° to the left of the forward view. The horizon is level and lies exactly on the horizontal center line of the image.",
  back: "This view faces directly backward, 180° from the forward view. The horizon is level and lies exactly on the horizontal center line of the image. Do not repeat the forward view's main subject.",
  up: "This view looks straight up; the point directly overhead (zenith) is at the center of the transparent area. Continue exactly what the existing edges show rising above the camera: open sky stays open sky. Only a structure that already enters from an edge may continue toward the center, and it must stay attached where it enters. Do not add towers, spires, walls, arches, banners, branches, ceilings or floating objects that are not already present at the edges.",
  down: "This view looks straight down; the point directly beneath the camera (nadir) is at the center of the transparent area. Continue the ground or floor surface shown at the existing edges, with its texture and perspective, toward the center. Do not add walls, pillars or objects that are not already present at the edges, and do not show the camera, tripod, drone, or the photographer's body, feet or shadow.",
};

const WHERE: Record<FaceId, string> = {
  front: "ahead",
  right: "to the right",
  back: "behind",
  left: "to the left",
  up: "overhead",
  down: "underfoot",
};

/**
 * Every view receives the whole scene description, so without this each one draws the landmarks
 * meant for other directions too (three Mount Fujis, four "single" seals).
 */
function layoutClause(face: FaceId, edit: boolean): string {
  return `Scene layout: this frame shows only what the description places ${WHERE[face]}. Elements assigned to other directions (ahead, to the left or right, behind, overhead, underfoot) belong to the other views of this panorama: do not draw them here${edit ? " except where they already continue in from the existing edges" : ""}. Elements described as all around or everywhere may appear in every view. A single subject mentioned without a direction (one animal, building, landmark or moon) belongs only to the forward view${face === "front" ? ", so it goes in this frame" : ", not this one"}. Never draw a second copy of a landmark.`;
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Sides of the canvas whose margin lands on an already generated face. */
export function contextSides(plan: ViewPlan, isDone: (f: FaceId) => boolean): { side: Side; face: FaceId }[] {
  const out: { side: Side; face: FaceId }[] = [];
  for (const side of ["left", "right", "top", "bottom"] as const) {
    const n = neighbourOnSide(plan, side);
    if (n && isDone(n)) out.push({ side, face: n });
  }
  return out;
}

export interface PromptContext {
  isDone: (f: FaceId) => boolean;
  /** resolved key light (user lock or plan); kind is unknown for a bare user lock without a plan */
  light: (SunSpec & { kind?: KeyLight["kind"] }) | null;
  scene: ScenePlan | null;
  /** feedback from the verifier about the previous attempt of this view */
  correction?: string;
  /** look directive; only needed when there is no scene plan to carry it */
  look?: string;
}

/**
 * With a plan, a prompt runs to several thousand characters of subject and style detail, and the
 * one line that keeps the panorama level gets lost in the middle of it (seen as a sagging, wavy
 * waterline in planned ocean scenes that the same prompt, unplanned, painted dead level). So in
 * planned prompts the geometry comes last and says it overrides the rest.
 */
const HORIZON =
  "The horizon is a straight, level line exactly on the horizontal centre line of the image, at 50% of its height. Waves, swells, hills, buildings and other foreground shapes rise and fall in front of it, but the line where the far distance meets the sky never tilts, bends, or sits higher or lower than the centre.";

export function buildPrompt(text: string, plan: ViewPlan, pc: PromptContext): string {
  // with a plan, the look is already in its style line and descriptions
  const s = pc.look && !pc.scene ? `${text.trim()}\n\nStyle: ${pc.look}` : text.trim();
  const isDone = pc.isDone;
  const ctx = contextSides(plan, isDone);
  const light = pc.light ? `\n${lightingClause(plan, pc.light)}` : "";
  const layout = (edit: boolean) => (pc.scene ? planClause(pc.scene, plan, isDone) : layoutClause(plan.face, edit));
  const fix = pc.correction ? `\nCorrection: a check of the previous attempt of this view found: ${pc.correction}. This attempt must fix that; follow the scene plan exactly.` : "";
  const ring = plan.face !== "up" && plan.face !== "down";

  if (ctx.length === 0) {
    if (pc.scene) {
      return `${s}

${layout(false)}${light}${fix}

Format (this overrides anything above): the forward-facing view of a seamless 360° environment (one face of a cube map).
- Rectilinear pinhole perspective with exactly 90° horizontal and vertical field of view, square frame.
- Camera perfectly level at eye height. ${HORIZON}
- No fisheye or lens distortion, no tilt, vignetting, depth-of-field blur, text, watermark, frame or border.
- Even detail edge to edge; the scene must plausibly continue past every edge.`;
    }
    return `${s}

Format: the forward-facing view of a seamless 360° environment (one face of a cube map).
- Rectilinear pinhole perspective with exactly 90° horizontal and vertical field of view, square frame.
- Camera perfectly level at eye height; the horizon lies exactly on the horizontal center line.
- No fisheye or lens distortion, no tilt, vignetting, depth-of-field blur, text, watermark, frame or border.
- Even detail edge to edge; the scene must plausibly continue past every edge.
${layout(false)}${light}${fix}`;
  }

  const plural = ctx.length > 1;
  const sides = list(ctx.map((c) => c.side));
  const neighbours = list([...new Set(ctx.map((c) => FACE_LABEL[c.face]))]);
  const geometry = pc.scene && ring ? `\n\nGeometry (this overrides anything above): the camera is level. ${HORIZON} It continues the horizon of the existing content at exactly the same height.` : "";
  return `${s}

Task: complete one view of a seamless 360° environment captured from a single fixed camera position. ${DIRECTION[plan.face]}
The image uses rectilinear (pinhole) perspective with no lens distortion. The opaque region${plural ? "s" : ""} along the ${sides} edge${plural ? "s" : ""} ${plural ? "are" : "is"} existing content from the adjacent ${neighbours} view${plural ? "s" : ""}, already reprojected into this view's perspective (it may look stretched toward the outer edge). Fill every transparent area so the whole frame reads as one continuous photograph: carry lines, geometry, horizon height, light direction, shadows, colour grading, weather and level of detail straight across every boundary. Anything the existing content cuts off at a boundary (a tower, wall, tree, rock or cloud) must be completed on this side with matching size and shape, never truncated or replaced by something else. Keep the existing content unchanged. No visible seams, borders, frames, vignetting, text or watermarks.
${layout(true)}${light}${fix}${geometry}`;
}
