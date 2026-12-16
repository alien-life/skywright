import { config } from "../config";
import { keyProblem } from "../keys";
import type { ImageModelInfo } from "../types";
import { qualitiesFor, supportsCustomSizes } from "./openai";
import type { ProviderId, Quality } from "./types";

/**
 * The image models a job can be painted with. Kept short on purpose: the picker in the UI shows
 * exactly this list, so every entry is a choice someone has to make.
 */
interface CatalogEntry {
  id: string;
  provider: ProviderId;
  label: string;
  blurb: string;
}

export const MOCK_MODEL = "mock-test-pattern";

const CATALOG: CatalogEntry[] = [
  { id: "gpt-image-2.6-sunburst", provider: "openai", label: "GPT Image 2.6 Sunburst", blurb: "OpenAI's newest model, built for detailed work." },
  { id: "gpt-image-2.6-flare", provider: "openai", label: "GPT Image 2.6 Flare", blurb: "OpenAI's newest fast model, for quick iteration." },
  { id: "gpt-image-2.5-sunburst", provider: "openai", label: "GPT Image 2.5 Sunburst", blurb: "OpenAI's previous generation, and the one this pipeline was tuned on." },
  { id: "gemini-nano-banana-3", provider: "google", label: "Nano Banana 3", blurb: "Google's newest image model." },
  { id: MOCK_MODEL, provider: "mock", label: "Test pattern", blurb: "Free and offline. Draws a labelled grid instead of your prompt, for checking seams and exports." },
];

/** Catalog plus any model named in the environment that the catalog doesn't know. */
function entries(): CatalogEntry[] {
  const c = config();
  const list = [...CATALOG];
  for (const [provider, id] of [["openai", c.openai.model], ["google", c.google.model]] as const) {
    if (!list.some((m) => m.id === id)) list.unshift({ id, provider, label: id, blurb: `Set by ${provider === "openai" ? "OPENAI_IMAGE_MODEL" : "GOOGLE_IMAGE_MODEL"}.` });
  }
  return list;
}

export function findModel(id: string): CatalogEntry | undefined {
  return entries().find((m) => m.id === id);
}

/** The model a provider uses when a request names only the provider. */
export function providerModel(provider: ProviderId): string {
  return provider === "openai" ? config().openai.model : provider === "google" ? config().google.model : MOCK_MODEL;
}

/**
 * Quality levels a model actually acts on. An empty list means it has no such setting,
 * and the UI hides the control instead of offering a choice that does nothing.
 */
export function modelQualities(provider: ProviderId, model: string): Quality[] {
  return provider === "openai" ? qualitiesFor(model) : [];
}

/** Why a model can't run right now, or null if it can. */
export function modelProblem(provider: ProviderId, model: string): string | null {
  if (provider === "mock") return null;
  if (provider === "google") return !config().google.apiKey ? "Needs a Google API key" : keyProblem("google") ? "Google rejected its API key" : null;
  if (!config().openai.apiKey) return "Needs an OpenAI API key";
  if (keyProblem("openai")) return "OpenAI rejected its API key";
  if (!supportsCustomSizes(model)) return `${model} does not accept custom canvas sizes; use a gpt-image-2 family model`;
  return null;
}

/** The text model behind a planning or checking call. */
export interface TextEngine {
  provider: "openai" | "google";
  model: string;
  effort: string;
}

/**
 * Planning and checking are text/vision calls, separate from the model that paints. They run on
 * the same provider as the painter when that provider's key works (a Gemini plan for a Nano
 * Banana skybox, a GPT plan for a GPT Image one), so one key and one vendor's way of describing a
 * scene carry the whole job. If the painter's provider can't do it, the other one stands in, so
 * a single working key of either kind still gets a planned scene. Null when neither can be used.
 */
export function textEngine(role: "planner" | "verify", painter?: ProviderId): TextEngine | null {
  const c = config();
  const engines: Record<"openai" | "google", TextEngine | null> = {
    openai: c.openai.apiKey && !keyProblem("openai") ? { provider: "openai", model: role === "planner" ? c.openai.plannerModel : c.openai.verifyModel, effort: role === "planner" ? c.openai.plannerEffort : c.openai.verifyEffort } : null,
    google: c.google.apiKey && !keyProblem("google") ? { provider: "google", model: role === "planner" ? c.google.plannerModel : c.google.verifyModel, effort: role === "planner" ? c.google.plannerEffort : c.google.verifyEffort } : null,
  };
  return (painter === "google" ? engines.google ?? engines.openai : engines.openai ?? engines.google);
}

export function planningAvailable(): boolean {
  return !!textEngine("planner");
}

export function listModels(): ImageModelInfo[] {
  return entries().map((m) => {
    const problem = modelProblem(m.provider, m.id);
    return { ...m, qualities: modelQualities(m.provider, m.id), available: !problem, note: problem ?? undefined };
  });
}

/** First choice in the picker: the configured provider's model if it can run, else whatever can. */
export function defaultModel(): string {
  const models = listModels();
  const preferred = providerModel(config().defaultProvider);
  if (models.find((m) => m.id === preferred)?.available) return preferred;
  return (models.find((m) => m.available && m.provider !== "mock") ?? models.find((m) => m.provider === "mock")!).id;
}
