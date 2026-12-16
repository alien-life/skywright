import { config } from "../config";
import { GoogleProvider } from "./google";
import { MockProvider } from "./mock";
import { OpenAIProvider } from "./openai";
import type { ImageProvider, ProviderId } from "./types";

export { defaultModel, findModel, listModels, modelProblem, modelQualities, planningAvailable, providerModel, textEngine, type TextEngine } from "./catalog";

export function createProvider(id: ProviderId, model: string): ImageProvider {
  if (id === "mock") return new MockProvider();
  if (id === "google") return new GoogleProvider(model);
  const c = config().openai;
  return new OpenAIProvider(model, { apiKey: c.apiKey, baseURL: c.baseURL, timeoutMs: c.timeoutMs, maxRetries: c.maxRetries });
}
