import { FACE_BASIS, type FaceId } from "../sphere/geometry";
import { encodePng } from "../sphere/raster";
import type { ImageProvider, ImageRequest, ImageResult } from "./types";

/**
 * Offline provider. Ignores the prompt and renders an analytic panorama (lat/long grid,
 * horizon, cardinal markers, checkered ground) through the exact camera of the requested
 * canvas. Stitching the outputs must reproduce the pattern, so any reprojection error shows
 * up as a broken grid line. A per-face tint stands in for model drift and makes the
 * cross-fade bands visible; set MOCK_TINT=0 to disable it.
 */

const SUN = normalize([0.45, 0.42, 0.79]);
const STEP = Math.PI / 12; // 15° grid
const LINE = 0.006; // rad, gaussian half-width (band-limited so resampling error stays small)

const TINT: Record<FaceId, [number, number, number]> = {
  front: [1, 1, 1],
  right: [1.07, 1.0, 0.94],
  left: [0.94, 1.0, 1.07],
  up: [1.0, 1.06, 1.0],
  down: [1.05, 1.03, 0.94],
  back: [0.93, 0.93, 0.98],
};

function normalize(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

function frac(v: number) {
  return (((v % 1) + 1.5) % 1) - 0.5;
}

/** Smooth (anti-aliased) analytic environment, RGB 0..255. */
export function testPattern(x: number, y: number, z: number, out: Float32Array): void {
  const len = Math.hypot(x, y, z);
  x /= len; y /= len; z /= len;
  const lat = Math.asin(Math.max(-1, Math.min(1, y)));
  const lon = Math.atan2(x, z);
  let r: number, g: number, b: number;

  if (y >= 0) {
    const t = Math.pow(y, 0.6);
    r = 205 + (55 - 205) * t;
    g = 215 + (105 - 215) * t;
    b = 232 + (190 - 232) * t;
    const s = x * SUN[0] + y * SUN[1] + z * SUN[2];
    const k = Math.max(0, (s - 0.95) / 0.05) ** 3 * 0.6 + smooth(0.9985, 0.9995, s) * 0.4;
    r += (255 - r) * k; g += (244 - g) * k; b += (214 - b) * k;
  } else {
    const s = -1 / y;
    const gx = x * s, gz = z * s;
    const check = 0.5 + 0.5 * Math.tanh(3 * Math.sin(Math.PI * gx) * Math.sin(Math.PI * gz));
    r = 86 + 38 * check; g = 74 + 34 * check; b = 62 + 26 * check;
    const k = 1 - Math.exp(-Math.hypot(gx, gz) / 10);
    r += (186 - r) * k; g += (188 - g) * k; b += (184 - b) * k;
  }

  const dLon = Math.abs(frac(lon / STEP)) * STEP * Math.cos(lat);
  const dLat = Math.abs(frac(lat / STEP)) * STEP;
  const grid = 0.55 * Math.exp(-((Math.min(dLon, dLat) / LINE) ** 2));
  r *= 1 - grid; g *= 1 - grid; b *= 1 - grid;
  const hz = Math.exp(-((lat / LINE) ** 2));
  r += (230 - r) * hz; g += (40 - g) * hz; b += (40 - b) * hz;

  // cardinal markers: front red, right green, back blue, left yellow (|lat| < 20°)
  const band = 1 - smooth(0.3, 0.36, Math.abs(lat));
  if (band > 0) {
    for (const [m, mr, mg, mb] of MARKERS) {
      const dd = Math.abs(Math.atan2(Math.sin(lon - m), Math.cos(lon - m)));
      const k = band * Math.exp(-((dd / 0.02) ** 4));
      r += (mr - r) * k; g += (mg - g) * k; b += (mb - b) * k;
    }
  }
  out[0] = r; out[1] = g; out[2] = b;
}

const MARKERS: [number, number, number, number][] = [
  [0, 220, 60, 60], [Math.PI / 2, 60, 200, 80], [Math.PI, 70, 110, 230], [-Math.PI / 2, 230, 200, 50],
];

function smooth(e0: number, e1: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class MockProvider implements ImageProvider {
  readonly id = "mock" as const;
  readonly model = "mock-test-pattern";
  constructor(private readonly delayMs = Number(process.env.MOCK_DELAY_MS ?? 1500), private readonly tint = process.env.MOCK_TINT !== "0") {}

  async generate(req: ImageRequest): Promise<ImageResult> {
    const { plan } = req;
    const delay = this.delayMs * (0.6 + Math.random() * 0.8);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, delay);
      req.signal?.addEventListener("abort", () => { clearTimeout(t); reject(req.signal?.reason ?? new Error("aborted")); }, { once: true });
    });

    const { width: W, height: H, bounds } = plan;
    const { f, r, u } = FACE_BASIS[plan.face];
    const tint = this.tint ? TINT[plan.face] : [1, 1, 1];
    const rgb = new Uint8Array(W * H * 3);
    const c = new Float32Array(3);
    for (let py = 0; py < H; py++) {
      const b = bounds.b1 - ((py + 0.5) / H) * (bounds.b1 - bounds.b0);
      for (let px = 0; px < W; px++) {
        const a = bounds.a0 + ((px + 0.5) / W) * (bounds.a1 - bounds.a0);
        testPattern(f[0] + a * r[0] + b * u[0], f[1] + a * r[1] + b * u[1], f[2] + a * r[2] + b * u[2], c);
        const i = (py * W + px) * 3;
        rgb[i] = Math.min(255, c[0] * tint[0] + 0.5);
        rgb[i + 1] = Math.min(255, c[1] * tint[1] + 0.5);
        rgb[i + 2] = Math.min(255, c[2] * tint[2] + 0.5);
      }
      if (py % 64 === 0) await new Promise<void>((res) => setImmediate(res));
    }
    return { image: await encodePng(rgb, W, H, 3, 1), usage: { inputTokens: 0, outputTokens: 0 } };
  }
}
