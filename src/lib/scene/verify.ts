import sharp from "sharp";
import type { KeyLight } from "../lighting";
import { sunVector } from "../lighting";
import type { TextEngine } from "../providers/catalog";
import { askJson } from "./llm";
import { FACE_LABEL } from "../sphere/geometry";
import type { ViewPlan } from "../sphere/plans";
import { viewChecklist } from "./checklist";
import type { ScenePlan } from "./plan";
import { angleToCanvas, FACE_BOUNDS, locate } from "./project";

/**
 * "Checking the boxes": after a view is painted, a vision model compares the view's own 90° face
 * (margins excluded: they legitimately contain neighbouring content) against the checklist.
 * Forbidden subjects or an extra sun/moon are violations and trigger one regeneration.
 */

export interface ViewCheck {
  attempt: number;
  model: string;
  expectedVisible: string[];
  expectedMissing: string[];
  forbiddenVisible: string[];
  lightDiscs: number;
  lightExpected: "visible" | "hidden" | "n/a";
  /** Where the far horizon sits, % from the top (50 = level with the camera); null if none is visible or the view looks up or down. */
  horizon?: number | null;
  violations: string[];
  notes: string;
  usage: { inputTokens: number; outputTokens: number };
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["expected_visible", "forbidden_visible", "light_discs", "horizon_visible", "horizon_percent_from_top", "horizon_level", "notes"],
  properties: {
    expected_visible: { type: "array", items: { type: "string" } },
    forbidden_visible: { type: "array", items: { type: "string" } },
    light_discs: { type: "integer" },
    horizon_visible: { type: "boolean" },
    horizon_percent_from_top: { type: "number" },
    horizon_level: { type: "boolean" },
    notes: { type: "string" },
  },
};

/** How far (in % of image height) the horizon may sit from the centre line before the view is repainted: about 7° of pitch. */
const HORIZON_TOLERANCE = 8;

async function faceJpeg(plan: ViewPlan, rgb: Uint8Array): Promise<string> {
  const { a0, a1, b0, b1 } = plan.bounds;
  const left = Math.round(((-1 - a0) / (a1 - a0)) * plan.width);
  const top = Math.round(((b1 - 1) / (b1 - b0)) * plan.height);
  const buf = await sharp(rgb, { raw: { width: plan.width, height: plan.height, channels: 3 } })
    .extract({ left, top, width: plan.facePx, height: plan.facePx })
    .resize(1024, 1024, { fit: "fill" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return buf.toString("base64");
}

export async function verifyView(args: {
  scene: ScenePlan;
  plan: ViewPlan;
  rgb: Uint8Array;
  light: KeyLight | null;
  attempt: number;
  engine: TextEngine;
  signal?: AbortSignal;
}): Promise<ViewCheck> {
  const { scene, plan, light } = args;
  const list = viewChecklist(scene, plan, "face");
  const expected = list.draw.map((i) => i.element);
  const forbidden = list.exclude.map((i) => i.element);

  let lightExpected: ViewCheck["lightExpected"] = "n/a";
  let lightLine = "";
  if (light) {
    const s = sunVector(light);
    const l = locate(plan, s, FACE_BOUNDS);
    if (l.kind === "in" && light.elevation > 0) {
      lightExpected = "visible";
      lightLine = `Light: exactly one ${light.kind} should be visible, about ${l.x}% from the left and ${l.y}% from the top.`;
    } else if (angleToCanvas(plan, s, FACE_BOUNDS) > 8) {
      lightExpected = "hidden";
      lightLine = `Light: the ${light.kind} is outside this view, so no ${light.kind} disc or crescent should be visible.`;
    }
  }
  const ring = plan.face !== "up" && plan.face !== "down";
  const fmt = (es: typeof expected) => (es.length ? es.map((e) => `- ${e.id}: ${e.name}: ${e.description}`).join("\n") : "- (none)");
  const text = `This image is the ${FACE_LABEL[plan.face]} 90° view of a 360° panorama. Check it against the scene plan.

Expected subjects (planned to be visible in this image):
${fmt(expected)}

Forbidden subjects (they belong to other views of the panorama and must NOT appear anywhere in this image):
${fmt(forbidden)}

${lightLine}

${ring ? `Horizon: this camera is level, so a flat far horizon should be straight and exactly at mid-height. Set horizon_visible to true only if a flat far horizon can be seen: open sea, a lake, a plain or a flat desert meeting the sky in one straight line. Where the skyline is made by hills, mountains, trees, buildings, walls or clouds, there is no horizon to measure: set horizon_visible to false, horizon_percent_from_top to 50 and horizon_level to true. If a flat horizon is visible, horizon_percent_from_top is its height in the image (0 = top edge, 50 = exact middle, 100 = bottom edge), measured at the far distance and not at nearby wave crests; horizon_level is false only if that line is clearly slanted or curved.` : "Horizon: this view looks straight up or down; set horizon_visible to false, horizon_percent_from_top to 50 and horizon_level to true."}

Report only what is actually in the image. A forbidden subject counts as visible only if it is unmistakably that same specific subject (the same animal, building, landmark or vehicle); generic scenery such as rocks, plants, terrain, water or clouds never counts. light_discs is the number of visible ${light?.kind ?? "sun or moon"} discs or crescents (0 if none). Return subject ids exactly as given. Keep notes to one or two short sentences.`;

  const res = await askJson<{ expected_visible: string[]; forbidden_visible: string[]; light_discs: number; horizon_visible?: boolean; horizon_percent_from_top?: number; horizon_level?: boolean; notes: string }>(args.engine, {
    text,
    jpeg: await faceJpeg(plan, args.rgb),
    schemaName: "view_check",
    schema: SCHEMA,
    signal: args.signal,
  });
  const out = { expected_visible: res.data.expected_visible ?? [], forbidden_visible: res.data.forbidden_visible ?? [], light_discs: Number(res.data.light_discs) || 0, notes: res.data.notes ?? "" };

  const expIds = new Set(expected.map((e) => e.id));
  const forbIds = new Map(forbidden.map((e) => [e.id, e.name]));
  const expectedVisible = out.expected_visible.filter((id) => expIds.has(id));
  const forbiddenVisible = out.forbidden_visible.filter((id) => forbIds.has(id));
  const violations = forbiddenVisible.map((id) => `${forbIds.get(id)} is visible but belongs to another view`);
  const discs = Math.max(0, Math.round(out.light_discs));
  if (light && lightExpected === "hidden" && discs > 0) violations.push(`${discs} ${light.kind} disc(s) visible, but the ${light.kind} is not in this view`);
  if (light && lightExpected === "visible" && discs > 1) violations.push(`${discs} ${light.kind} discs instead of exactly one`);

  // Every later view continues this one, so an off-level horizon here bends the whole panorama.
  // Only a flat horizon (sea, plain) is measured. A skyline of hills or rooftops is not level and
  // not at mid-height, and judging it as one had most views of hilly scenes painted twice.
  const seen = ring && res.data.horizon_visible === true && Number.isFinite(Number(res.data.horizon_percent_from_top));
  const horizon = seen ? Math.round(Number(res.data.horizon_percent_from_top)) : null;
  if (horizon !== null && Math.abs(horizon - 50) > HORIZON_TOLERANCE) violations.push(`the horizon sits ${horizon}% from the top; it must be exactly on the centre line (50%)`);
  if (horizon !== null && res.data.horizon_level === false) violations.push("the horizon is tilted or bent; it must be one straight, level line");

  return {
    attempt: args.attempt,
    model: args.engine.model,
    expectedVisible,
    expectedMissing: [...expIds].filter((id) => !expectedVisible.includes(id)),
    forbiddenVisible,
    lightDiscs: discs,
    lightExpected,
    horizon,
    violations,
    notes: out.notes,
    usage: res.usage,
  };
}
