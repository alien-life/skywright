import { FACE_BASIS, ownerFace, type FaceId } from "./geometry";
import type { ViewPlan } from "./plans";

/**
 * Low-frequency tone matching ("gain compensation") for one view against everything painted before it.
 *
 * Image models drift in brightness/colour, also inside the context they were told to keep. The
 * cross-fade band is narrow (to keep detail sharp), so in smooth regions such as skies any drift
 * shows up as a band. Here the residual (earlier composite - this view) is measured wherever this
 * view's margins overlap earlier content, low-passed, filled into the rest of the canvas with a
 * push-pull pyramid, faded out with distance from the overlap, and added to the view. High
 * frequencies are untouched; they are still handled by the cross-fade.
 *
 * Only overlaps with faces the view was conditioned on count: there the model was told to keep the
 * content, so a residual is drift. Over same-stage neighbours (free margins) the two views drew
 * different things, and "correcting" toward that difference tints the sky.
 */

export interface HarmonizeOptions {
  /** Grid cell size in pixels for the correction field. */
  cell: number;
  /** Gaussian sigma (cells) applied to the residual. */
  sigmaCells: number;
  /** e-folding distance (tangent units) of the correction away from the overlap. */
  falloff: number;
  /** Max absolute correction per channel (0..255). */
  clamp: number;
}

export const HARMONIZE_DEFAULTS: HarmonizeOptions = { cell: 8, sigmaCells: 8, falloff: 1, clamp: 40 };

type Sampler = (x: number, y: number, z: number, out: Float32Array) => boolean;

function blur(src: Float32Array, w: number, h: number, ch: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < ch; c++) {
        let s = 0;
        for (let i = -r; i <= r; i++) {
          const xx = Math.min(w - 1, Math.max(0, x + i));
          s += src[(y * w + xx) * ch + c] * k[i + r];
        }
        tmp[(y * w + x) * ch + c] = s;
      }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < ch; c++) {
        let s = 0;
        for (let i = -r; i <= r; i++) {
          const yy = Math.min(h - 1, Math.max(0, y + i));
          s += tmp[(yy * w + x) * ch + c] * k[i + r];
        }
        out[(y * w + x) * ch + c] = s;
      }
  return out;
}

/** Fill cells with weight < 1 from coarser levels (weights in [0,1], values RGB). */
function pushPull(val: Float32Array, wt: Float32Array, w: number, h: number): Float32Array {
  if (w <= 1 && h <= 1) return val;
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
  const cv = new Float32Array(w2 * h2 * 3);
  const cw = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = (y >> 1) * w2 + (x >> 1);
      cw[j] += wt[i];
      for (let c = 0; c < 3; c++) cv[j * 3 + c] += val[i * 3 + c] * wt[i];
    }
  for (let j = 0; j < w2 * h2; j++) {
    if (cw[j] > 0) for (let c = 0; c < 3; c++) cv[j * 3 + c] /= cw[j];
    cw[j] = Math.min(1, cw[j]);
  }
  const coarse = pushPull(cv, cw, w2, h2);
  const out = new Float32Array(val.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // bilinear upsample of the coarse level
      const fx = Math.min(w2 - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
      const fy = Math.min(h2 - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const i = y * w + x;
      const a = wt[i];
      for (let c = 0; c < 3; c++) {
        const up =
          coarse[(y0 * w2 + x0) * 3 + c] * (1 - tx) * (1 - ty) + coarse[(y0 * w2 + x1) * 3 + c] * tx * (1 - ty) +
          coarse[(y1 * w2 + x0) * 3 + c] * (1 - tx) * ty + coarse[(y1 * w2 + x1) * 3 + c] * tx * ty;
        out[i * 3 + c] = a * val[i * 3 + c] + (1 - a) * up;
      }
    }
  return out;
}

/** Two-pass chamfer distance (in cells) to the nearest cell with known[i] = 1. */
function distanceField(known: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = known[i] ? 0 : INF;
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 1);
      if (y > 0) d[i] = Math.min(d[i], d[i - w] + 1);
      if (x > 0 && y > 0) d[i] = Math.min(d[i], d[i - w - 1] + D);
      if (x < w - 1 && y > 0) d[i] = Math.min(d[i], d[i - w + 1] + D);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (x < w - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
      if (y < h - 1) d[i] = Math.min(d[i], d[i + w] + 1);
      if (x < w - 1 && y < h - 1) d[i] = Math.min(d[i], d[i + w + 1] + D);
      if (x > 0 && y < h - 1) d[i] = Math.min(d[i], d[i + w - 1] + D);
    }
  return d;
}

export interface HarmonizeResult {
  rgb: Uint8Array;
  /** Mean |residual| over the overlap before correction (0..255), for logging. */
  meanResidual: number;
  overlapCells: number;
}

export function harmonizeView(
  plan: ViewPlan,
  rgb: Uint8Array,
  earlier: Sampler,
  context: ReadonlySet<FaceId>,
  opts: HarmonizeOptions = HARMONIZE_DEFAULTS,
): HarmonizeResult {
  const { width: W, height: H, bounds } = plan;
  const { f, r, u } = FACE_BASIS[plan.face];
  const cell = opts.cell;
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  const res = new Float32Array(gw * gh * 3);
  const wt = new Float32Array(gw * gh);
  const c = new Float32Array(3);
  let n = 0, sumAbs = 0;

  for (let j = 0; j < gh; j++) {
    const py = Math.min(H - 1, j * cell + (cell >> 1));
    const b = bounds.b1 - ((py + 0.5) / H) * (bounds.b1 - bounds.b0);
    for (let i = 0; i < gw; i++) {
      const px = Math.min(W - 1, i * cell + (cell >> 1));
      const a = bounds.a0 + ((px + 0.5) / W) * (bounds.a1 - bounds.a0);
      if (Math.max(Math.abs(a) - 1, Math.abs(b) - 1) <= 0) continue; // own face: nothing to compare
      const x = f[0] + a * r[0] + b * u[0], y = f[1] + a * r[1] + b * u[1], z = f[2] + a * r[2] + b * u[2];
      if (!context.has(ownerFace(x, y, z)) || !earlier(x, y, z, c)) continue;
      const k = j * gw + i, p = (py * W + px) * 3;
      for (let ch = 0; ch < 3; ch++) {
        const d = c[ch] - rgb[p + ch];
        res[k * 3 + ch] = d;
        sumAbs += Math.abs(d) / 3;
      }
      wt[k] = 1;
      n++;
    }
  }
  if (!n) return { rgb, meanResidual: 0, overlapCells: 0 };

  // normalized convolution: low-pass the residual where it is known
  const bw = blur(wt, gw, gh, 1, opts.sigmaCells);
  const br = blur(res.map((v, i) => v * wt[Math.floor(i / 3)]), gw, gh, 3, opts.sigmaCells);
  const known = new Uint8Array(gw * gh);
  const conf = new Float32Array(gw * gh);
  const low = new Float32Array(gw * gh * 3);
  for (let k = 0; k < gw * gh; k++) {
    if (bw[k] > 1e-4) for (let ch = 0; ch < 3; ch++) low[k * 3 + ch] = br[k * 3 + ch] / bw[k];
    conf[k] = wt[k] ? 1 : 0;
    known[k] = wt[k] ? 1 : 0;
  }
  const filled = blur(pushPull(low, conf, gw, gh), gw, gh, 3, opts.sigmaCells / 2);
  const dist = distanceField(known, gw, gh);
  const pxPerUnit = W / (bounds.a1 - bounds.a0);
  for (let k = 0; k < gw * gh; k++) {
    const att = Math.exp(-(dist[k] * cell) / pxPerUnit / opts.falloff);
    for (let ch = 0; ch < 3; ch++) filled[k * 3 + ch] = Math.max(-opts.clamp, Math.min(opts.clamp, filled[k * 3 + ch] * att));
  }

  // apply (bilinear in the grid) to every pixel
  const out = new Uint8Array(rgb.length);
  for (let py = 0; py < H; py++) {
    const fy = Math.min(gh - 1, Math.max(0, (py + 0.5) / cell - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let px = 0; px < W; px++) {
      const fx = Math.min(gw - 1, Math.max(0, (px + 0.5) / cell - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
      const p = (py * W + px) * 3;
      for (let ch = 0; ch < 3; ch++) {
        const corr =
          filled[(y0 * gw + x0) * 3 + ch] * (1 - tx) * (1 - ty) + filled[(y0 * gw + x1) * 3 + ch] * tx * (1 - ty) +
          filled[(y1 * gw + x0) * 3 + ch] * (1 - tx) * ty + filled[(y1 * gw + x1) * 3 + ch] * tx * ty;
        const v = rgb[p + ch] + corr;
        out[p + ch] = v < 0 ? 0 : v > 255 ? 255 : v + 0.5;
      }
    }
  }
  return { rgb: out, meanResidual: sumAbs / n, overlapCells: n };
}
