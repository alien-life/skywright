import type { ViewPlan } from "../sphere/plans";

export type ProviderId = "openai" | "google" | "mock";
export type Quality = "low" | "medium" | "high" | "xhigh" | "max" | "auto";
export type Moderation = "auto" | "low";

export interface ImageRequest {
  plan: ViewPlan;
  prompt: string;
  quality: Quality;
  moderation: Moderation;
  /** PNG canvas (RGBA, transparent = generate) and mask; absent for unconditioned views. */
  edit?: { image: Buffer; mask: Buffer };
  signal?: AbortSignal;
}

export interface ImageResult {
  image: Buffer;
  usage?: { inputTokens: number; outputTokens: number };
  revisedPrompt?: string;
}

export interface ImageProvider {
  id: ProviderId;
  model: string;
  generate(req: ImageRequest): Promise<ImageResult>;
}
