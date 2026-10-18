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
  const apiKey = process.env.OPENAI_API_KEY || "";
  const requested = (process.env.IMAGE_PROVIDER || "auto").toLowerCase();
  const defaultProvider: ProviderId = requested === "mock" ? "mock" : requested === "openai" ? "openai" : apiKey ? "openai" : "mock";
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
    defaultProvider,
    maxConcurrentJobs: Math.max(1, num("MAX_CONCURRENT_JOBS", 2)),
  };
}

export type AppConfig = ReturnType<typeof config>;
