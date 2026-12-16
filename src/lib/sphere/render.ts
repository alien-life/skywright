import type { Sphere } from "./composite";
import { FACE_BASIS, FACE_IDS, equirectDirection, ownerFace, type FaceId } from "./geometry";
import type { ViewPlan } from "./plans";

/** Yield to the event loop every N rows so API polling stays responsive during big renders. */
const ROWS_PER_YIELD = 32;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

export const EMPTY_RGB: readonly [number, number, number] = [24, 24, 27];

export interface CanvasRender {
  /** RGBA canvas: context opaque, everything to be generated fully transparent. */
  rgba: Uint8Array;
  /** RGBA mask in OpenAI's convention: alpha 0 = edit, alpha 255 = keep. */
  mask: Uint8Array;
  /** Faces that contributed context pixels. */
  context: FaceId[];
  contextFraction: number;
}

/** Build the edit input for a view: reproject every finished neighbour into the view's canvas. */
export async function renderCanvas(sphere: Sphere, plan: ViewPlan): Promise<CanvasRender> {
  const { width: W, height: H, bounds } = plan;
  const { f, r, u } = FACE_BASIS[plan.face];
  const rgba = new Uint8Array(W * H * 4);
  const mask = new Uint8Array(W * H * 4);
  const c = new Float32Array(3);
  const context = new Set<FaceId>();
  let known = 0;

  for (let py = 0; py < H; py++) {
    const b = bounds.b1 - ((py + 0.5) / H) * (bounds.b1 - bounds.b0);
    for (let px = 0; px < W; px++) {
      const a = bounds.a0 + ((px + 0.5) / W) * (bounds.a1 - bounds.a0);
      const x = f[0] + a * r[0] + b * u[0];
      const y = f[1] + a * r[1] + b * u[1];
      const z = f[2] + a * r[2] + b * u[2];
      const owner = ownerFace(x, y, z);
      if (owner === plan.face || !sphere.sample(x, y, z, c)) continue; // stays transparent in both
      const i = (py * W + px) * 4;
      rgba[i] = c[0] + 0.5;
      rgba[i + 1] = c[1] + 0.5;
      rgba[i + 2] = c[2] + 0.5;
      rgba[i + 3] = 255;
      mask[i + 3] = 255;
      context.add(owner);
      known++;
    }
    if (py % ROWS_PER_YIELD === 0) await tick();
  }
  return { rgba, mask, context: [...context], contextFraction: known / (W * H) };
}

/** Equirectangular RGB (2:1). Uncovered directions get EMPTY_RGB. */
export async function renderEquirect(sphere: Sphere, width: number): Promise<{ rgb: Uint8Array; width: number; height: number }> {
  const height = width / 2;
  const rgb = new Uint8Array(width * height * 3);
  const d = new Float64Array(3);
  const c = new Float32Array(3);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      equirectDirection(px, py, width, height, d);
      const i = (py * width + px) * 3;
      if (sphere.sample(d[0], d[1], d[2], c)) {
        rgb[i] = c[0] + 0.5;
        rgb[i + 1] = c[1] + 0.5;
        rgb[i + 2] = c[2] + 0.5;
      } else {
        rgb[i] = EMPTY_RGB[0];
        rgb[i + 1] = EMPTY_RGB[1];
        rgb[i + 2] = EMPTY_RGB[2];
      }
    }
    if (py % ROWS_PER_YIELD === 0) await tick();
  }
  return { rgb, width, height };
}

/** Anything that can say what colour lies in a direction: the compositor, or a finished panorama. */
export interface Sampled {
  sample(x: number, y: number, z: number, out: Float32Array): boolean;
}

/** One cube face (the composite, seams included) at size x size, written into `dst` at (ox, oy). */
async function renderFaceInto(sphere: Sampled, face: FaceId, size: number, dst: Uint8Array, dstW: number, ox: number, oy: number) {
  const { f, r, u } = FACE_BASIS[face];
  const c = new Float32Array(3);
  for (let py = 0; py < size; py++) {
    const b = 1 - ((py + 0.5) / size) * 2;
    for (let px = 0; px < size; px++) {
      const a = -1 + ((px + 0.5) / size) * 2;
      const i = ((oy + py) * dstW + ox + px) * 3;
      if (sphere.sample(f[0] + a * r[0] + b * u[0], f[1] + a * r[1] + b * u[1], f[2] + a * r[2] + b * u[2], c)) {
        dst[i] = c[0] + 0.5;
        dst[i + 1] = c[1] + 0.5;
        dst[i + 2] = c[2] + 0.5;
      } else {
        dst[i] = EMPTY_RGB[0];
        dst[i + 1] = EMPTY_RGB[1];
        dst[i + 2] = EMPTY_RGB[2];
      }
    }
    if (py % ROWS_PER_YIELD === 0) await tick();
  }
}

export async function renderCubeFace(sphere: Sampled, face: FaceId, size: number): Promise<Uint8Array> {
  const rgb = new Uint8Array(size * size * 3);
  await renderFaceInto(sphere, face, size, rgb, size, 0, 0);
  return rgb;
}

/** Horizontal-cross cube net (4 x 3 cells):  . U . . / L F R B / . D . . */
export const NET_CELLS: Record<FaceId, [number, number]> = {
  up: [1, 0],
  left: [0, 1],
  front: [1, 1],
  right: [2, 1],
  back: [3, 1],
  down: [1, 2],
};

export async function renderCubeNet(sphere: Sphere, cell: number): Promise<{ rgb: Uint8Array; width: number; height: number }> {
  const width = cell * 4;
  const height = cell * 3;
  const rgb = new Uint8Array(width * height * 3); // unused cells stay black
  for (const face of FACE_IDS) {
    const [cx, cy] = NET_CELLS[face];
    await renderFaceInto(sphere, face, cell, rgb, width, cx * cell, cy * cell);
  }
  return { rgb, width, height };
}
