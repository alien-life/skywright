/**
 * API keys in effect right now. A key saved from the UI wins over the one in the environment,
 * so a key can be replaced without editing .env or restarting. This module is only the in-memory
 * view; src/lib/settings.ts loads it from the database at boot and writes changes back.
 */
export type KeyProvider = "openai" | "google";

const g = globalThis as unknown as {
  __skyboxKeys?: Partial<Record<KeyProvider, string>>;
  __skyboxKeyProblems?: Partial<Record<KeyProvider, { key: string; reason: string }>>;
};
const saved = (g.__skyboxKeys ??= {});
const problems = (g.__skyboxKeyProblems ??= {});

const fromEnv = (p: KeyProvider) => (p === "openai" ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) || "";

export function apiKey(p: KeyProvider): string {
  return saved[p] || fromEnv(p);
}

/** Where the key in effect comes from, for the settings screen. */
export function keySource(p: KeyProvider): "saved" | "env" | null {
  return saved[p] ? "saved" : fromEnv(p) ? "env" : null;
}

export function setSavedKey(p: KeyProvider, key: string | null): void {
  if (key) saved[p] = key;
  else delete saved[p];
}

/**
 * Remember that a provider refused a key (checked at boot, or a 401 in the middle of a job), so
 * its models stop being offered until the key is replaced. Pass null once the key is known good.
 */
export function markKey(p: KeyProvider, key: string, reason: string | null): void {
  if (reason) problems[p] = { key, reason };
  else if (problems[p]?.key === key) delete problems[p];
}

/** Why the key in effect is known not to work, or null. A problem recorded for an older key doesn't count. */
export function keyProblem(p: KeyProvider): string | null {
  const key = apiKey(p);
  return key && problems[p]?.key === key ? problems[p]!.reason : null;
}

/** A job failed: if the provider said the key is no good, remember it. */
export function noteAuthFailure(message: string): void {
  const m = message.toLowerCase();
  if (/\bopenai 401\b/.test(m)) markKey("openai", apiKey("openai"), message.replace(/^.*?openai 401 \S+: (401 )?/i, ""));
  else if (/\bgoogle 40[013]\b/.test(m) && /api key/.test(m)) markKey("google", apiKey("google"), message.replace(/^.*?google 40\d \S*: /i, ""));
}
