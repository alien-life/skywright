import { FACE_LABEL, ownerFace, type FaceId } from "../sphere/geometry";
import type { ViewPlan } from "../sphere/plans";
import type { ScenePlan, SceneElement } from "./plan";
import { angleToCanvas, canvasHFov, describeLocated, dirFromAzEl, FACE_BOUNDS, locate, type Located } from "./project";

/**
 * Per-view checklist derived from the scene plan by projecting every element through the view's
 * actual camera. The same projection drives the prompt (what to draw where / what not to draw)
 * and the verifier (what must and must not be visible), so "checking a box" means the same thing
 * in both places.
 */

export interface ChecklistItem {
  element: SceneElement;
  /** face that contains the element's centre: the view responsible for painting it */
  owner: FaceId;
  located: Located;
}

export interface ViewChecklist {
  /** centre inside the region */
  draw: ChecklistItem[];
  /** centre outside but its extent reaches into the region */
  partial: ChecklistItem[];
  /** nowhere near the region: drawing it would duplicate it */
  exclude: ChecklistItem[];
}

export function elementOwner(e: SceneElement): FaceId {
  const d = dirFromAzEl(e.azimuth, e.elevation);
  return ownerFace(d[0], d[1], d[2]);
}

/** region "canvas" = everything the model sees/paints; "face" = the 90° square the view owns. */
export function viewChecklist(scene: ScenePlan, plan: ViewPlan, region: "canvas" | "face" = "canvas"): ViewChecklist {
  const bounds = region === "face" ? FACE_BOUNDS : plan.bounds;
  const out: ViewChecklist = { draw: [], partial: [], exclude: [] };
  for (const element of scene.elements) {
    const d = dirFromAzEl(element.azimuth, element.elevation);
    const item = { element, owner: elementOwner(element), located: locate(plan, d, bounds) };
    if (item.located.kind === "in") out.draw.push(item);
    else if (angleToCanvas(plan, d, bounds) < element.extent / 2) out.partial.push(item);
    else out.exclude.push(item);
  }
  return out;
}

const seesSky = (f: FaceId) => f !== "down";
const seesGround = (f: FaceId) => f !== "up";

/** Prompt section describing exactly what this canvas contains, built from the plan. */
export function planClause(scene: ScenePlan, plan: ViewPlan, isDone: (f: FaceId) => boolean): string {
  const list = viewChecklist(scene, plan, "canvas");
  const hfov = canvasHFov(plan.bounds);
  const lines: string[] = [
    `Scene plan: the whole 360° panorama was composed in advance and this frame shows only its ${FACE_LABEL[plan.face]} part. Follow the plan exactly.`,
    `Style (shared by every view): ${scene.style}`,
    `Camera: ${scene.camera}`,
  ];
  if (list.draw.length) {
    lines.push("Draw in this frame, each exactly once:");
    for (const { element: e, located } of list.draw) {
      const w = Math.max(3, Math.min(100, Math.round((e.extent / hfov) * 100)));
      lines.push(`- ${e.name}: ${e.description}. Centred ${describeLocated(located)}, about ${w}% of the frame wide.`);
    }
  } else {
    lines.push("No individual landmark belongs in this frame: fill it only with the shared environment below.");
  }
  if (list.partial.length) {
    lines.push(`Only partly in this frame (show just the part that crosses the edge, consistent with any existing content there): ${list.partial.map(({ element: e, located }) => `${e.name} (${describeLocated(located)})`).join("; ")}.`);
  }
  if (scene.ambient.length) lines.push(`Everywhere in the scene: ${scene.ambient.join("; ")}.`);
  if (seesSky(plan.face)) lines.push(`Sky: ${scene.sky}`);
  if (seesGround(plan.face)) lines.push(`Ground: ${scene.ground}`);
  if (list.exclude.length) {
    const names = list.exclude.map(({ element: e, owner }) => `${e.name} (${isDone(owner) ? `already painted in the ${FACE_LABEL[owner]} view` : `belongs to the ${FACE_LABEL[owner]} view`})`);
    lines.push(`Do NOT draw any of these in this frame; each exists exactly once elsewhere in the panorama, and a second copy would be a mistake: ${names.join("; ")}.`);
  }
  return lines.join("\n");
}
