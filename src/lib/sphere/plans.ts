import { FACE_BASIS, ownerFace, type Bounds, type FaceId } from "./geometry";

export type Side = "left" | "right" | "bottom" | "top";
export type PipelineMode = "ring" | "parallel" | "staged";

export const PIPELINE_MODES: Record<PipelineMode, { label: string; summary: string }> = {
  ring: {
    label: "ring (4 stages)",
    summary: "front → {right, left} → back → {up, down}. Horizon ring first; zenith and nadir are filled last with context on all four sides, so nothing overhead can be invented that the ring doesn't support. Every seam conditioned.",
  },
  parallel: {
    label: "parallel (3 stages)",
    summary: "front → {up, down, right, left} → back. Up/down and left/right meet without conditioning; left/right carry free margins that cross-fade over those seams.",
  },
  staged: {
    label: "staged (4 stages)",
    summary: "front → {right, left} → {up, down} → back. Every seam is conditioned on its neighbour; one extra round-trip.",
  },
};

interface StageEntry {
  face: FaceId;
  /** Canvas sides that extend past the face. Whether a margin is context or free is decided per pixel at run time. */
  sides: Side[];
}

/**
 * Stage lists in paint order. Within a stage, earlier entries are painted first, so a later
 * entry's margins cross-fade over them. Up/down go before right/left in parallel mode so the
 * unconditioned up|side seams are blended on the sky/ground faces, not the horizon faces.
 */
const MODE_STAGES: Record<PipelineMode, StageEntry[][]> = {
  ring: [
    [{ face: "front", sides: [] }],
    [
      { face: "right", sides: ["left"] },
      { face: "left", sides: ["right"] },
    ],
    [{ face: "back", sides: ["left", "right"] }],
    [
      { face: "up", sides: ["left", "right", "top", "bottom"] },
      { face: "down", sides: ["left", "right", "top", "bottom"] },
    ],
  ],
  parallel: [
    [{ face: "front", sides: [] }],
    [
      { face: "up", sides: ["bottom"] },
      { face: "down", sides: ["top"] },
      { face: "right", sides: ["left", "top", "bottom"] },
      { face: "left", sides: ["right", "top", "bottom"] },
    ],
    [{ face: "back", sides: ["left", "right", "top", "bottom"] }],
  ],
  staged: [
    [{ face: "front", sides: [] }],
    [
      { face: "right", sides: ["left"] },
      { face: "left", sides: ["right"] },
    ],
    [
      { face: "up", sides: ["bottom", "left", "right"] },
      { face: "down", sides: ["top", "left", "right"] },
    ],
    [{ face: "back", sides: ["left", "right", "top", "bottom"] }],
  ],
};

export interface ViewPlan {
  face: FaceId;
  stage: number;
  /** Global paint order (0 = painted first). */
  order: number;
  facePx: number;
  width: number;
  height: number;
  bounds: Bounds;
  /** Margin per side in tangent-plane units (0 = none). */
  margins: Record<Side, number>;
}

export interface PlanOptions {
  facePx: number;
  /** Requested margin in tangent-plane units; snapped so canvas edges land on 16 px. */
  margin: number;
  /** Enforce provider size rules (off only for small offline test renders). */
  validate?: boolean;
}

/** OpenAI gpt-image-2.x custom size rules. */
export const SIZE_LIMITS = { multiple: 16, maxEdge: 3840, minPixels: 655_360, maxPixels: 8_294_400, maxRatio: 3 };

export function validateCanvasSize(w: number, h: number): string | null {
  const L = SIZE_LIMITS;
  if (w % L.multiple || h % L.multiple) return `${w}x${h}: edges must be multiples of ${L.multiple}`;
  if (Math.max(w, h) > L.maxEdge) return `${w}x${h}: max edge ${L.maxEdge}`;
  if (w * h < L.minPixels || w * h > L.maxPixels) return `${w}x${h}: pixel count must be in [${L.minPixels}, ${L.maxPixels}]`;
  if (Math.max(w, h) / Math.min(w, h) > L.maxRatio) return `${w}x${h}: aspect ratio exceeds ${L.maxRatio}:1`;
  return null;
}

export function buildPlan(mode: PipelineMode, opts: PlanOptions): ViewPlan[] {
  const stages = MODE_STAGES[mode];
  if (!stages) throw new Error(`unknown pipeline mode: ${mode}`);
  if (opts.facePx % 16) throw new Error("facePx must be a multiple of 16");
  const pxPerUnit = opts.facePx / 2;
  const marginPx = Math.max(16, Math.round((opts.margin * pxPerUnit) / 16) * 16);
  const m = marginPx / pxPerUnit;

  const plans: ViewPlan[] = [];
  let order = 0;
  stages.forEach((entries, stage) => {
    for (const { face, sides } of entries) {
      const margins: Record<Side, number> = { left: 0, right: 0, bottom: 0, top: 0 };
      for (const s of sides) margins[s] = m;
      const bounds: Bounds = { a0: -1 - margins.left, a1: 1 + margins.right, b0: -1 - margins.bottom, b1: 1 + margins.top };
      const width = Math.round((bounds.a1 - bounds.a0) * pxPerUnit);
      const height = Math.round((bounds.b1 - bounds.b0) * pxPerUnit);
      const err = opts.validate === false ? null : validateCanvasSize(width, height);
      if (err) throw new Error(`${face} canvas invalid: ${err}`);
      plans.push({ face, stage, order: order++, facePx: opts.facePx, width, height, bounds, margins });
    }
  });
  return plans;
}

export function stageCount(plans: ViewPlan[]): number {
  return plans.reduce((n, p) => Math.max(n, p.stage + 1), 0);
}

/** The face a canvas margin extends into (sampled at the margin's midpoint). */
export function neighbourOnSide(plan: ViewPlan, side: Side): FaceId | null {
  const m = plan.margins[side];
  if (!m) return null;
  const a = side === "left" ? -1 - m / 2 : side === "right" ? 1 + m / 2 : 0;
  const b = side === "bottom" ? -1 - m / 2 : side === "top" ? 1 + m / 2 : 0;
  const { f, r, u } = FACE_BASIS[plan.face];
  return ownerFace(f[0] + a * r[0] + b * u[0], f[1] + a * r[1] + b * u[1], f[2] + a * r[2] + b * u[2]);
}
