import { apiKey as keyFor } from "./keys";
import type { ProviderId } from "./providers/types";

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

/** Read lazily so `next build` never needs runtime env. */
export function config() {
  // a key saved from the UI wins over the environment (see keys.ts)
  const apiKey = keyFor("openai");
  const googleKey = keyFor("google");
  const requested = (process.env.IMAGE_PROVIDER || "auto").toLowerCase();
  const defaultProvider: ProviderId =
    requested === "mock" || requested === "openai" || requested === "google" ? requested : apiKey ? "openai" : googleKey ? "google" : "mock";
  return {
    databaseUrl: process.env.DATABASE_URL || "mysql://skybox:skybox@127.0.0.1:3306/skybox",
    dataDir: process.env.DATA_DIR || "./data",
    openai: {
      apiKey,
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-sunburst",
      baseURL: process.env.OPENAI_BASE_URL || undefined,
      timeoutMs: num("OPENAI_TIMEOUT_MS", 10 * 60_000),
      maxRetries: num("OPENAI_MAX_RETRIES", 3),
      plannerModel: process.env.OPENAI_PLANNER_MODEL || "gpt-6.1-sol",
      plannerEffort: process.env.OPENAI_PLANNER_EFFORT || "low",
      verifyModel: process.env.OPENAI_VERIFY_MODEL || "gpt-6-luna",
      verifyEffort: process.env.OPENAI_VERIFY_EFFORT || "low",
    },
    google: {
      apiKey: googleKey,
      model: process.env.GOOGLE_IMAGE_MODEL || "gemini-nano-banana-3",
      plannerModel: process.env.GOOGLE_PLANNER_MODEL || "gemini-4-hydrogen",
      plannerEffort: process.env.GOOGLE_PLANNER_EFFORT || "low",
      verifyModel: process.env.GOOGLE_VERIFY_MODEL || "gemini-4-hydrogen",
      verifyEffort: process.env.GOOGLE_VERIFY_EFFORT || "low",
      baseURL: process.env.GOOGLE_BASE_URL || "https://generativelanguage.googleapis.com/v1beta",
      timeoutMs: num("GOOGLE_TIMEOUT_MS", 10 * 60_000),
      maxRetries: num("GOOGLE_MAX_RETRIES", 2),
    },
    defaultProvider,
    maxConcurrentJobs: Math.max(1, num("MAX_CONCURRENT_JOBS", 2)),
  };
}

export type AppConfig = ReturnType<typeof config>;
