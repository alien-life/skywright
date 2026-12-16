import sharp from "sharp";
import { config } from "../config";
import type { ImageProvider, ImageRequest, ImageResult } from "./types";

/**
 * Google "Nano Banana" image models through the Gemini Interactions API.
 *
 * Unconditioned views are plain text-to-image. Conditioned views use hard mask editing: the
 * canvas goes in as the base image and a black/white mask marks what to paint (white = paint,
 * black = keep), which is the inverse of the alpha mask the OpenAI provider sends.
 *
 * Written from the published API reference (Api-Revision 2026-05-20); see the README for what
 * has and hasn't been exercised against the live service.
 */

const API_REVISION = "2026-05-20";
const RATIOS: [label: string, value: number][] = [
  ["1:1", 1], ["5:4", 5 / 4], ["4:5", 4 / 5], ["4:3", 4 / 3], ["3:4", 3 / 4], ["3:2", 3 / 2], ["2:3", 2 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16], ["21:9", 21 / 9],
];
/** Fill for the area to be painted; the base image must be opaque. */
const EMPTY = { r: 128, g: 128, b: 128 };

function nearestRatio(w: number, h: number): string {
  const r = Math.log(w / h);
  return RATIOS.reduce((best, c) => (Math.abs(Math.log(c[1]) - r) < Math.abs(Math.log(best[1]) - r) ? c : best))[0];
}

/** Smallest size tier that doesn't make us upscale the result. */
function sizeTier(w: number, h: number): "1K" | "2K" | "4K" {
  const px = w * h;
  return px <= 1024 * 1024 * 1.1 ? "1K" : px <= 2048 * 2048 * 1.1 ? "2K" : "4K";
}

/** OpenAI-style RGBA canvas + alpha mask -> opaque RGB base image + white-is-editable mask. */
async function toMaskedEdit(edit: { image: Buffer; mask: Buffer }): Promise<{ base: Buffer; mask: Buffer }> {
  const base = await sharp(edit.image).flatten({ background: EMPTY }).removeAlpha().png().toBuffer();
  const { data, info } = await sharp(edit.mask).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const bw = Buffer.alloc(info.width * info.height * 3);
  for (let i = 0, o = 0; i < data.length; i += 4, o += 3) {
    const v = data[i + 3] < 128 ? 255 : 0; // alpha 0 = generate
    bw[o] = v;
    bw[o + 1] = v;
    bw[o + 2] = v;
  }
  const mask = await sharp(bw, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
  return { base, mask };
}

interface Content { type?: string; data?: string; text?: string }
export interface Interaction {
  steps?: { type?: string; content?: Content[] }[];
  output_image?: { data?: string };
  output_text?: string;
  usage?: Record<string, unknown>;
  error?: { code?: number; status?: string; message?: string };
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason ?? new Error("aborted")); }, { once: true });
  });

/** What the model produced, across however many output steps it took. */
export function modelOutput(json: Interaction): Content[] {
  return (json.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []);
}

/** POST /interactions with the key in effect, retrying 429 and 5xx with backoff. Used for images and for text. */
export async function interact(body: unknown, signal?: AbortSignal): Promise<Interaction> {
  const c = config().google;
  const payload = JSON.stringify(body);
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(c.timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${c.baseURL}/interactions`, {
        method: "POST",
        headers: { "x-goog-api-key": c.apiKey, "Content-Type": "application/json", "Api-Revision": API_REVISION },
        body: payload,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (err) {
      if (signal?.aborted) throw signal.reason ?? err;
      if (attempt >= c.maxRetries) throw new Error(`google: request failed: ${(err as Error).message}`);
      await sleep(1000 * 2 ** attempt, signal);
      continue;
    }
    const json = (await res.json().catch(() => ({}))) as Interaction;
    if (res.ok) return json;
    if ((res.status === 429 || res.status >= 500) && attempt < c.maxRetries) {
      await sleep(1000 * 2 ** attempt, signal);
      continue;
    }
    throw new Error(`google ${res.status} ${json.error?.status ?? ""}: ${json.error?.message ?? res.statusText}`.replace(/\s+/g, " "));
  }
}

export class GoogleProvider implements ImageProvider {
  readonly id = "google" as const;

  constructor(readonly model: string) {}

  async generate(req: ImageRequest): Promise<ImageResult> {
    const { width, height } = req.plan;
    const image = { type: "image", mime_type: "image/png" } as const;
    const format = { type: "image", mime_type: "image/png", image_size: sizeTier(width, height) };
    let body: Record<string, unknown>;
    if (req.edit) {
      const { base, mask } = await toMaskedEdit(req.edit);
      const note = "\nIn the supplied image, the flat mid-grey region (white in the mask) is the transparent area referred to above: it is empty and must be painted. Everything outside the mask is existing content and must stay as it is.";
      body = {
        model: this.model,
        input: [
          { ...image, data: base.toString("base64"), annotations: [{ type: "image_metadata", reference_type: "base_image" }] },
          { ...image, data: mask.toString("base64"), annotations: [{ type: "image_metadata", reference_type: "mask" }] },
          { type: "text", text: req.prompt + note },
        ],
        response_modalities: ["text", "image"],
        // no aspect ratio: a masked edit comes back at the base image's size
        response_format: format,
      };
    } else {
      body = {
        model: this.model,
        input: [{ type: "text", text: req.prompt }],
        response_format: { ...format, aspect_ratio: nearestRatio(width, height) },
      };
    }

    const json = await interact(body, req.signal);
    const parts = modelOutput(json);
    const data = parts.find((c) => c.type === "image" && c.data)?.data ?? json.output_image?.data;
    if (!data) {
      const said = parts.find((c) => c.type === "text" && c.text)?.text ?? json.output_text;
      throw new Error(`google: response contained no image${said ? ` (model said: ${said.slice(0, 300)})` : ""}`);
    }
    return { image: Buffer.from(data, "base64") };
  }
}
