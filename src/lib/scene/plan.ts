import type { SunSpec } from "../lighting";
import { openaiClient } from "../providers/openai";

/**
 * Scene planning: before any pixels exist, a text model composes the whole panorama in angular
 * space. Each distinct subject gets exactly one direction, so the six independent image calls can
 * each be told what belongs in their frame and, just as important, what does not.
 */

export interface SceneElement {
  id: string;
  name: string;
  description: string;
  /** degrees, 0 = forward, +90 = right, ±180 = behind */
  azimuth: number;
  /** degrees, 0 = horizon, +90 = zenith */
  elevation: number;
  /** approximate angular width in degrees */
  extent: number;
}

export interface ScenePlan {
  summary: string;
  style: string;
  camera: string;
  light: { kind: "sun" | "moon" | "none"; azimuth: number; elevation: number; description: string };
  sky: string;
  ground: string;
  ambient: string[];
  elements: SceneElement[];
  /** set by us, not the model */
  planner?: string;
}

const str = { type: "string" } as const;
const num = { type: "number" } as const;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "style", "camera", "light", "sky", "ground", "ambient", "elements"],
  properties: {
    summary: str,
    style: str,
    camera: str,
    light: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "azimuth", "elevation", "description"],
      properties: { kind: { type: "string", enum: ["sun", "moon", "none"] }, azimuth: num, elevation: num, description: str },
    },
    sky: str,
    ground: str,
    ambient: { type: "array", items: str },
    elements: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "description", "azimuth", "elevation", "extent"],
        properties: { id: str, name: str, description: str, azimuth: num, elevation: num, extent: num },
      },
    },
  },
};

const INSTRUCTIONS = `You are the scene planner for a 360° panorama (skybox) generator.
The panorama is rendered as six 90° cube-face views from ONE fixed camera position. Each view is painted by a separate image-generation call that cannot see your reasoning, so you must compose the whole scene in angular space up front, so that every subject is painted exactly once, in one place.

Coordinates: azimuth in degrees, 0 = forward, +90 = right, ±180 = behind, -90 = left. Elevation in degrees, 0 = horizon, +90 = straight up, -90 = straight down. The forward view spans azimuth -45..45 and elevation -45..45; the overhead view is elevation above ~45; the downward view is elevation below ~-45.

Rules:
- Honour directions given in the user's prompt: "ahead" ≈ azimuth 0, "to the right" ≈ 90, "behind" ≈ 180, "to the left" ≈ -90, "overhead" = elevation 60..90, "underfoot" = elevation -60..-90. Without directions, put the main subject near azimuth 0.
- Spread the other subjects around the full 360° so every horizontal direction has something of interest, without overcrowding: usually 5 to 12 elements. Keep large elements at least their own width apart.
- An element is one distinctive, recognisable thing that must appear exactly once: a creature, a specific building or structure, a landmark, vehicle, monument or named mountain. If the user asks for one of something, create exactly one element for it. For a group (a flock, three boats), create one element for the group.
- Generic scenery that could plausibly appear many times (rocks, boulders, outcrops, trees, bushes, hills, waves, plain buildings) is NOT an element: describe it in "ambient" or "ground". Things that fill the scene everywhere (rain, fog, grass, kelp forest, stars, clouds, crowds, city texture) also go into "ambient", "sky" or "ground".
- Exactly one key light. Decide whether the scene is lit by a "sun", by a "moon", or has no single dominant light ("none": neon city, overcast, interiors), and place it consistent with the time of day. Never also list a sun or moon in elements.
- extent is the element's approximate angular width as seen from the camera, in degrees (distant mountain 25-60, nearby animal 8-20, a large structure close by 40-90).
- elevation is the element's visual centre (a distant building on the horizon ≈ 3-10; a bird overhead ≈ 70).
- Descriptions are concrete and visual (colour, material, pose, scale) and contain no direction words and no camera instructions.
- style is one sentence giving the medium, palette and rendering that every view must share. camera says where the viewer stands and at what height.
- sky and ground describe what fills the overhead and underfoot views.
- ids are short lowercase slugs.`;

export interface PlanResult {
  plan: ScenePlan;
  usage: { inputTokens: number; outputTokens: number };
}

export async function planScene(prompt: string, opts: { model: string; effort: string; lock: SunSpec | null; signal?: AbortSignal }): Promise<PlanResult> {
  const lockNote = opts.lock
    ? `\n\nThe key light is fixed by the user at azimuth ${opts.lock.azimuth}°, elevation ${opts.lock.elevation}°. Use exactly these values and choose "sun" or "moon" to fit the scene.`
    : "";
  const res = await openaiClient().responses.create(
    {
      model: opts.model,
      instructions: INSTRUCTIONS,
      input: `Plan this panorama:\n\n${prompt}${lockNote}`,
      reasoning: { effort: opts.effort as "low" | "medium" | "high" },
      text: { format: { type: "json_schema", name: "scene_plan", schema: SCHEMA, strict: true } },
    },
    { signal: opts.signal },
  );
  const plan = normalizePlan(JSON.parse(res.output_text) as ScenePlan, opts.lock);
  plan.planner = opts.model;
  return { plan, usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 } };
}

const wrapAz = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const SUN_OR_MOON = /^(the\s+)?((full|crescent|new|harvest|blood|rising|setting|pale|giant|huge)\s+)?(sun|moon)(\s+disc)?$/i;

export function normalizePlan(p: ScenePlan, lock: SunSpec | null): ScenePlan {
  const seen = new Set<string>();
  const elements = (p.elements ?? [])
    .filter((e) => e && e.name && !SUN_OR_MOON.test(e.name.trim()))
    .slice(0, 16)
    .map((e, i) => {
      let id = (e.id || e.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `el-${i}`;
      while (seen.has(id)) id += "-2";
      seen.add(id);
      return { ...e, id, azimuth: Math.round(wrapAz(e.azimuth)), elevation: Math.round(clamp(e.elevation, -90, 90)), extent: Math.round(clamp(e.extent, 3, 120)) };
    });
  const light = { ...p.light, azimuth: Math.round(wrapAz(p.light.azimuth)), elevation: Math.round(clamp(p.light.elevation, -20, 90)) };
  if (lock) Object.assign(light, { azimuth: lock.azimuth, elevation: lock.elevation, kind: light.kind === "none" ? "sun" : light.kind });
  return { ...p, light, elements, ambient: (p.ambient ?? []).slice(0, 8) };
}

/** Deterministic plan for the offline mock provider (exercises the whole checklist path). */
export function mockPlan(prompt: string, lock: SunSpec | null): ScenePlan {
  return normalizePlan(
    {
      summary: prompt.slice(0, 120),
      style: "analytic test pattern",
      camera: "eye height above a checkered ground plane",
      light: { kind: "sun", azimuth: 35, elevation: 15, description: "test sun" },
      sky: "graded blue sky with a 15° grid",
      ground: "checkered ground",
      ambient: ["latitude/longitude grid lines"],
      elements: [
        { id: "red-marker", name: "red marker", description: "red vertical band", azimuth: 0, elevation: 0, extent: 3 },
        { id: "green-marker", name: "green marker", description: "green vertical band", azimuth: 90, elevation: 0, extent: 3 },
        { id: "blue-marker", name: "blue marker", description: "blue vertical band", azimuth: 180, elevation: 0, extent: 3 },
        { id: "yellow-marker", name: "yellow marker", description: "yellow vertical band", azimuth: -90, elevation: 0, extent: 3 },
      ],
      planner: "mock",
    },
    lock,
  );
}
