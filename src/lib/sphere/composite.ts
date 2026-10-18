import { FACE_BASIS, ownerFace, smoothstep01, type Bounds, type FaceId } from "./geometry";
import { harmonizeView } from "./harmonize";
import type { ViewPlan } from "./plans";

/** A generated canvas: packed RGB, plan.width x plan.height. */
export interface ViewImage {
  plan: ViewPlan;
  rgb: Uint8Array;
}

export interface CompositeOptions {
  /** Width (tangent-plane units, measured outward from the face edge) of the cross-fade band. */
  blendBand: number;
  /** Low-frequency tone matching of each view against what was painted before it (default on). */
  harmonize?: boolean;
}

interface PreparedView {
  plan: ViewPlan;
  rgb: Uint8Array;
  // flattened basis for the hot loop
  fx: number; fy: number; fz: number;
  rx: number; ry: number; rz: number;
  ux: number; uy: number; uz: number;
  sx: number; sy: number; // px per tangent unit
}

/**
 * The sphere as the painter's-algorithm composite of every finished view, in plan order.
 *
 * - A view paints its own face with alpha 1.
 * - In its margins it paints with alpha = smoothstep(1 - d / band), d = distance past the face
 *   edge, but only over directions something earlier has already painted. Context margins
 *   therefore cross-fade from the earlier face into the view's re-render of it, so the seam
 *   itself is owned by the view that was conditioned on its neighbour. Free margins (same-stage
 *   neighbours) cross-fade the same way and soften unconditioned seams.
 * - A face's own view is always painted before any margin that covers it can matter, so
 *   "covered" is equivalent to "owner face done".
 */

/**
 * Weight of a view's sample at tangent coords (a, b): 1 on its own face; in a margin it ramps to 0
 * by `band` past the face edge AND by `band` before any canvas edge. The second term matters where a
 * margin runs out along a face-aligned canvas edge (e.g. right's top margin stops at right's own
 * right edge): without it the margin would end in a hard cut.
 */
export function viewAlpha(a: number, b: number, bounds: Bounds, band: number): number {
  const past = Math.max(Math.abs(a) - 1, Math.abs(b) - 1);
  if (past <= 0) return 1;
  const toEdge = Math.min(a - bounds.a0, bounds.a1 - a, b - bounds.b0, bounds.b1 - b);
  return smoothstep01(1 - past / band) * smoothstep01(toEdge / band);
}
export class Sphere {
  private readonly views: PreparedView[];
  private readonly done = new Set<FaceId>();
  private readonly band: number;

  /** Mean low-frequency residual (0..255) each view had against earlier content, before tone matching. */
  readonly toneResidual: Partial<Record<FaceId, number>> = {};

  constructor(views: ViewImage[], opts: CompositeOptions) {
    this.band = opts.blendBand;
    this.views = [];
    // Built incrementally in paint order so each view can be tone-matched against the prefix.
    for (const { plan, rgb: raw } of [...views].sort((a, b) => a.plan.order - b.plan.order)) {
      if (raw.length !== plan.width * plan.height * 3) throw new Error(`${plan.face}: buffer size mismatch`);
      let rgb = raw;
      if (opts.harmonize !== false && this.views.length) {
        // context = faces finished in earlier stages, i.e. what this view's canvas was conditioned on
        const context = new Set(this.views.filter((v) => v.plan.stage < plan.stage).map((v) => v.plan.face));
        const h = harmonizeView(plan, raw, (x, y, z, out) => this.sample(x, y, z, out), context);
        rgb = h.rgb;
        if (h.overlapCells) this.toneResidual[plan.face] = h.meanResidual;
      }
      const { f, r, u } = FACE_BASIS[plan.face];
      const { a0, a1, b0, b1 } = plan.bounds;
      this.views.push({
        plan, rgb,
        fx: f[0], fy: f[1], fz: f[2],
        rx: r[0], ry: r[1], rz: r[2],
        ux: u[0], uy: u[1], uz: u[2],
        sx: plan.width / (a1 - a0), sy: plan.height / (b1 - b0),
      });
      this.done.add(plan.face);
    }
  }

  hasFace(face: FaceId): boolean {
    return this.done.has(face);
  }

  get faces(): FaceId[] {
    return [...this.done];
  }

  /** Composite colour for direction (x, y, z) (need not be normalized). Returns false if uncovered. */
  sample(x: number, y: number, z: number, out: Float32Array): boolean {
    if (!this.done.has(ownerFace(x, y, z))) return false;
    let covered = false;
    let cr = 0, cg = 0, cb = 0;
    for (const v of this.views) {
      const depth = v.fx * x + v.fy * y + v.fz * z;
      if (depth <= 1e-9) continue;
      const a = (v.rx * x + v.ry * y + v.rz * z) / depth;
      const b = (v.ux * x + v.uy * y + v.uz * z) / depth;
      const { a0, a1, b0, b1 } = v.plan.bounds;
      if (a < a0 || a > a1 || b < b0 || b > b1) continue;

      const alpha = viewAlpha(a, b, v.plan.bounds, this.band);
      if (alpha <= 0 || (alpha < 1 && !covered)) continue;

      // bilinear, clamped to the canvas
      const W = v.plan.width, H = v.plan.height;
      let fxp = (a - a0) * v.sx - 0.5;
      let fyp = (b1 - b) * v.sy - 0.5;
      if (fxp < 0) fxp = 0; else if (fxp > W - 1) fxp = W - 1;
      if (fyp < 0) fyp = 0; else if (fyp > H - 1) fyp = H - 1;
      const x0 = fxp | 0, y0 = fyp | 0;
      const x1 = x0 + 1 < W ? x0 + 1 : x0;
      const y1 = y0 + 1 < H ? y0 + 1 : y0;
      const tx = fxp - x0, ty = fyp - y0;
      const p00 = (y0 * W + x0) * 3, p10 = (y0 * W + x1) * 3, p01 = (y1 * W + x0) * 3, p11 = (y1 * W + x1) * 3;
      const d = v.rgb;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const r = d[p00] * w00 + d[p10] * w10 + d[p01] * w01 + d[p11] * w11;
      const g = d[p00 + 1] * w00 + d[p10 + 1] * w10 + d[p01 + 1] * w01 + d[p11 + 1] * w11;
      const bl = d[p00 + 2] * w00 + d[p10 + 2] * w10 + d[p01 + 2] * w01 + d[p11 + 2] * w11;

      if (alpha >= 1) {
        cr = r; cg = g; cb = bl;
      } else {
        cr += (r - cr) * alpha;
        cg += (g - cg) * alpha;
        cb += (bl - cb) * alpha;
      }
      covered = true;
    }
    out[0] = cr; out[1] = cg; out[2] = cb;
    return covered;
  }
}
