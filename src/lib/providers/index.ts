import { config } from "../config";
import { MockProvider } from "./mock";
import { OpenAIProvider, qualitiesFor, supportsCustomSizes } from "./openai";
import type { ImageProvider, ProviderId, Quality } from "./types";

export function providerModel(id: ProviderId): string {
  return id === "openai" ? config().openai.model : "mock-test-pattern";
}

export function providerQualities(id: ProviderId): Quality[] {
  return id === "openai" ? qualitiesFor(config().openai.model) : ["low", "medium", "high", "auto"];
}

/** Why a provider can't run right now, or null if it can. */
export function providerProblem(id: ProviderId): string | null {
  if (id === "mock") return null;
  const c = config().openai;
  if (!c.apiKey) return "OPENAI_API_KEY is not set";
  if (!supportsCustomSizes(c.model)) return `${c.model} does not accept custom canvas sizes; use a gpt-image-2 family model`;
  return null;
}

export function createProvider(id: ProviderId, model: string): ImageProvider {
  if (id === "mock") return new MockProvider();
  const c = config().openai;
  return new OpenAIProvider(model, { apiKey: c.apiKey, baseURL: c.baseURL, timeoutMs: c.timeoutMs, maxRetries: c.maxRetries });
}
