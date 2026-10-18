import sharp from "sharp";
import type { KeyLight } from "../lighting";
import { sunVector } from "../lighting";
import { openaiClient } from "../providers/openai";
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
  violations: string[];
  notes: string;
  usage: { inputTokens: number; outputTokens: number };
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["expected_visible", "forbidden_visible", "light_discs", "notes"],
  properties: {
    expected_visible: { type: "array", items: { type: "string" } },
    forbidden_visible: { type: "array", items: { type: "string" } },
    light_discs: { type: "integer" },
    notes: { type: "string" },
  },
};

async function faceJpeg(plan: ViewPlan, rgb: Uint8Array): Promise<string> {
  const { a0, a1, b0, b1 } = plan.bounds;
  const left = Math.round(((-1 - a0) / (a1 - a0)) * plan.width);
  const top = Math.round(((b1 - 1) / (b1 - b0)) * plan.height);
  const buf = await sharp(rgb, { raw: { width: plan.width, height: plan.height, channels: 3 } })
    .extract({ left, top, width: plan.facePx, height: plan.facePx })
    .resize(1024, 1024, { fit: "fill" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

export async function verifyView(args: {
  scene: ScenePlan;
  plan: ViewPlan;
  rgb: Uint8Array;
  light: KeyLight | null;
  attempt: number;
  model: string;
  effort: string;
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
  const fmt = (es: typeof expected) => (es.length ? es.map((e) => `- ${e.id}: ${e.name}: ${e.description}`).join("\n") : "- (none)");
  const text = `This image is the ${FACE_LABEL[plan.face]} 90° view of a 360° panorama. Check it against the scene plan.

Expected subjects (planned to be visible in this image):
${fmt(expected)}

Forbidden subjects (they belong to other views of the panorama and must NOT appear anywhere in this image):
${fmt(forbidden)}

${lightLine}

Report only what is actually in the image. A forbidden subject counts as visible only if it is unmistakably that same specific subject (the same animal, building, landmark or vehicle); generic scenery such as rocks, plants, terrain, water or clouds never counts. light_discs is the number of visible ${light?.kind ?? "sun or moon"} discs or crescents (0 if none). Return subject ids exactly as given. Keep notes to one or two short sentences.`;

  const res = await openaiClient().responses.create(
    {
      model: args.model,
      reasoning: { effort: args.effort as "low" | "medium" | "high" },
      input: [{ role: "user", content: [{ type: "input_text", text }, { type: "input_image", image_url: await faceJpeg(plan, args.rgb), detail: "high" }] }],
      text: { format: { type: "json_schema", name: "view_check", schema: SCHEMA, strict: true } },
    },
    { signal: args.signal },
  );
  const out = JSON.parse(res.output_text) as { expected_visible: string[]; forbidden_visible: string[]; light_discs: number; notes: string };

  const expIds = new Set(expected.map((e) => e.id));
  const forbIds = new Map(forbidden.map((e) => [e.id, e.name]));
  const expectedVisible = out.expected_visible.filter((id) => expIds.has(id));
  const forbiddenVisible = out.forbidden_visible.filter((id) => forbIds.has(id));
  const violations = forbiddenVisible.map((id) => `${forbIds.get(id)} is visible but belongs to another view`);
  const discs = Math.max(0, Math.round(out.light_discs));
  if (light && lightExpected === "hidden" && discs > 0) violations.push(`${discs} ${light.kind} disc(s) visible, but the ${light.kind} is not in this view`);
  if (light && lightExpected === "visible" && discs > 1) violations.push(`${discs} ${light.kind} discs instead of exactly one`);

  return {
    attempt: args.attempt,
    model: args.model,
    expectedVisible,
    expectedMissing: [...expIds].filter((id) => !expectedVisible.includes(id)),
    forbiddenVisible,
    lightDiscs: discs,
    lightExpected,
    violations,
    notes: out.notes,
    usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 },
  };
}
