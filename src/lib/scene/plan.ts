import type { SunSpec } from "../lighting";
import type { TextEngine } from "../providers/catalog";
import { askJson } from "./llm";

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
- Plan only what the prompt asks for. Elements are the subjects the prompt names or plainly implies. Do NOT invent landmarks, creatures, vehicles, weather events or story details to fill empty directions: a direction with no element is simply filled by the ambient scenery, sky and ground. Most prompts have 1 to 5 elements; a prompt with no distinct subject has none. Keep large elements at least their own width apart.
- An element is one distinctive, recognisable thing that must appear exactly once: a creature, a specific building or structure, a landmark, vehicle, monument or named mountain. If the user asks for one of something, create exactly one element for it. For a group (a flock, three boats), create one element for the group.
- Generic scenery that could plausibly appear many times (rocks, boulders, outcrops, trees, bushes, hills, waves, plain buildings) is NOT an element: describe it in "ambient" or "ground". Things that fill the scene everywhere (rain, fog, grass, kelp forest, stars, clouds, crowds, city texture) also go into "ambient", "sky" or "ground".
- Exactly one key light. Decide whether the scene is lit by a "sun", by a "moon", or has no single dominant light ("none": neon city, overcast, interiors), and place it consistent with the time of day. Never also list a sun or moon in elements.
- extent is the element's approximate angular width as seen from the camera, in degrees (distant mountain 25-60, nearby animal 8-20, a large structure close by 40-90).
- elevation is the element's visual centre (a distant building on the horizon ≈ 3-10; a bird overhead ≈ 70).
- Descriptions are concrete and visual (colour, material, pose, scale) and contain no direction words and no camera instructions.
- style is one sentence giving the medium, palette and rendering that every view must share. camera says where the viewer stands and at what height.
- sky and ground describe what fills the overhead and underfoot views.
- ids are short lowercase slugs.
- Be brief. Every word you write is repeated to the painter in all six views, and a long plan crowds out the instructions that keep the views level and seamless. Each element description: at most 25 words. style, camera, sky and ground: one sentence of at most 25 words each. ambient: at most 4 phrases of a few words each.
- Never describe the horizon, camera tilt, or a viewpoint looking up or down. The camera is always level and the horizon is always a straight line at eye level, whatever the terrain or sea state. Rough water, swells and hills are foreground shapes in front of a level horizon: say "large swells in the foreground", never anything that implies the horizon itself heaves, slopes or curves.`;

export interface PlanResult {
  plan: ScenePlan;
  usage: { inputTokens: number; outputTokens: number };
}

export async function planScene(prompt: string, opts: { engine: TextEngine; look?: string; lock: SunSpec | null; signal?: AbortSignal }): Promise<PlanResult> {
  // a look overrides any style the prompt implies: the style line and every description are written in it
  const lookNote = opts.look ? `\n\nRequired look: ${opts.look}\nWrite "style" to state this look precisely, and describe every element, the sky and the ground as they appear in this look. If the prompt asks for a different rendering style, this look wins.` : "";
  const lockNote = opts.lock
    ? `\n\nThe key light is fixed by the user at azimuth ${opts.lock.azimuth}°, elevation ${opts.lock.elevation}°. Use exactly these values and choose "sun" or "moon" to fit the scene.`
    : "";
  const res = await askJson<ScenePlan>(opts.engine, {
    instructions: INSTRUCTIONS,
    text: `Plan this panorama:\n\n${prompt}${lookNote}${lockNote}`,
    schemaName: "scene_plan",
    schema: SCHEMA,
    signal: opts.signal,
  });
  const plan = normalizePlan(res.data, opts.lock);
  plan.planner = opts.engine.model;
  return { plan, usage: res.usage };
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
