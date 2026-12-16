import OpenAI, { APIError, toFile } from "openai";
import { config } from "../config";
import type { ImageProvider, ImageRequest, ImageResult, Quality } from "./types";

const g = globalThis as unknown as { __skyboxOpenAI?: { key: string; client: OpenAI } };

/** Shared client for text/vision calls (planner, verifier). The SDK retries 429/5xx with backoff. */
export function openaiClient(): OpenAI {
  const c = config().openai;
  // rebuilt when the key changes, so a key saved from the UI takes effect on the next call
  if (g.__skyboxOpenAI?.key !== c.apiKey) g.__skyboxOpenAI = { key: c.apiKey, client: new OpenAI({ apiKey: c.apiKey, baseURL: c.baseURL, timeout: c.timeoutMs, maxRetries: c.maxRetries }) };
  return g.__skyboxOpenAI.client;
}

/** Canvases are arbitrary multiples of 16, which only the gpt-image-2 family accepts. */
export function supportsCustomSizes(model: string): boolean {
  return /^gpt-image-2/.test(model);
}

/** 2.5 and later: xhigh/max quality and an explicit opaque background. */
function is25(model: string): boolean {
  return /^gpt-image-2\.[5-9]/.test(model);
}

export function qualitiesFor(model: string): Quality[] {
  return is25(model) ? ["low", "medium", "high", "xhigh", "max", "auto"] : ["low", "medium", "high", "auto"];
}

export class OpenAIProvider implements ImageProvider {
  readonly id = "openai" as const;
  private readonly client: OpenAI;

  constructor(readonly model: string, opts: { apiKey: string; baseURL?: string; timeoutMs: number; maxRetries: number }) {
    // The SDK retries 408/409/429/5xx and connection errors with backoff.
    this.client = new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL, timeout: opts.timeoutMs, maxRetries: opts.maxRetries });
  }

  async generate(req: ImageRequest): Promise<ImageResult> {
    const common = {
      model: this.model,
      prompt: req.prompt,
      size: `${req.plan.width}x${req.plan.height}`,
      quality: req.quality,
      n: 1,
      output_format: "png" as const,
      // 2.5 can be told to never return alpha; others default to auto (we flatten anyway)
      ...(is25(this.model) ? { background: "opaque" as const } : {}),
    };
    try {
      const res = req.edit
        ? await this.client.images.edit(
            {
              ...common,
              image: await toFile(req.edit.image, "canvas.png", { type: "image/png" }),
              mask: await toFile(req.edit.mask, "mask.png", { type: "image/png" }),
            },
            { signal: req.signal },
          )
        : await this.client.images.generate({ ...common, moderation: req.moderation }, { signal: req.signal });
      const img = res.data?.[0];
      if (!img?.b64_json) throw new Error("response contained no image data");
      return {
        image: Buffer.from(img.b64_json, "base64"),
        usage: res.usage ? { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } : undefined,
        revisedPrompt: img.revised_prompt ?? undefined,
      };
    } catch (err) {
      throw describe(err);
    }
  }
}

export function describe(err: unknown): Error {
  if (err instanceof APIError) {
    const body = err.error as { moderation_details?: { categories?: string[]; moderation_stage?: string } } | undefined;
    const mod = body?.moderation_details;
    const extra = mod ? ` [moderation ${mod.moderation_stage ?? "?"}: ${(mod.categories ?? []).join(", ")}]` : "";
    return new Error(`openai ${err.status ?? "-"} ${err.code ?? err.type ?? ""}: ${err.message}${extra}`.replace(/\s+/g, " "));
  }
  return err instanceof Error ? err : new Error(String(err));
}
