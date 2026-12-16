import OpenAI, { APIError } from "openai";
import { config } from "./config";
import { db, nowIso } from "./db";
import { apiKey, keyProblem, keySource, markKey, setSavedKey, type KeyProvider } from "./keys";
import type { KeyStatus } from "./types";

export const KEY_PROVIDERS: KeyProvider[] = ["openai", "google"];
const row = (p: KeyProvider) => `api_key.${p}`;

/** Pull saved keys into memory. Called once at boot, before any route or job runs. */
export async function loadSavedKeys(): Promise<void> {
  const rows = db().prepare("SELECT name, value FROM settings WHERE name LIKE 'api_key.%'").all() as { name: string; value: string }[];
  for (const p of KEY_PROVIDERS) setSavedKey(p, rows.find((r) => r.name === row(p))?.value ?? null);
}

/** Keys are never sent back to the browser: only whether one is set, where from, and its last four characters. */
export function keyStatus(): Record<KeyProvider, KeyStatus> {
  const one = (p: KeyProvider): KeyStatus => {
    const key = apiKey(p);
    return { source: keySource(p), ending: key ? key.slice(-4) : null, problem: keyProblem(p) };
  };
  return { openai: one("openai"), google: one("google") };
}

export type KeyCheck = { ok: true; verified: boolean; warning?: string } | { ok: false; reason: string };

/**
 * Ask the provider about the key with a free call (listing models).
 *
 * Only a definite "this key is not valid" refuses it. Anything else that isn't a clean yes (a
 * permission error from a restricted key, a quota error, the provider being unreachable) saves the
 * key and passes the provider's answer along as a warning: a listing call failing does not prove
 * the key can't paint, and the person holding the key knows more about it than this check does.
 */
export async function checkKey(p: KeyProvider, key: string): Promise<KeyCheck> {
  const unverified = (why: string): KeyCheck => {
    console.warn(`[keys] ${p} key not verified: ${why}`);
    return { ok: true, verified: false, warning: why };
  };
  const refused = (why: string): KeyCheck => {
    console.warn(`[keys] ${p} key refused: ${why}`);
    return { ok: false, reason: why };
  };
  try {
    if (p === "openai") {
      await new OpenAI({ apiKey: key, baseURL: config().openai.baseURL, maxRetries: 0, timeout: 15_000 }).models.list();
      return { ok: true, verified: true };
    }
    const res = await fetch(`${config().google.baseURL}/models?pageSize=1`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) return { ok: true, verified: true };
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string; details?: { reason?: string }[] } };
    const message = body.error?.message ?? res.statusText;
    const invalid = body.error?.details?.some((d) => d.reason === "API_KEY_INVALID") || /api key not valid/i.test(message);
    return invalid ? refused(message) : unverified(`Google answered ${res.status} ${body.error?.status ?? ""}: ${message}`.replace(/\s+/g, " "));
  } catch (err) {
    if (err instanceof APIError) {
      const message = err.message.replace(/^\d+\s*/, "");
      return err.status === 401 ? refused(message) : unverified(`OpenAI answered ${err.status ?? "with an error"}: ${message}`);
    }
    return unverified(`couldn't reach ${p === "openai" ? "OpenAI" : "Google"} (${(err as Error).message})`);
  }
}

/** Save a key (after checking it, unless forced) or, with null, forget the saved one and fall back to the environment. */
export async function saveKey(p: KeyProvider, key: string | null, force = false): Promise<KeyCheck> {
  if (!key) {
    db().prepare("DELETE FROM settings WHERE name = ?").run(row(p));
    setSavedKey(p, null);
    return { ok: true, verified: false };
  }
  // force: the person has seen the provider's refusal and wants the key saved regardless
  const check: KeyCheck = force ? { ok: true, verified: false } : await checkKey(p, key);
  if (!check.ok) return check;
  db().prepare("INSERT INTO settings (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(row(p), key, nowIso());
  setSavedKey(p, key);
  if (check.verified) markKey(p, key, null);
  return check;
}

/**
 * Check the keys in effect once at startup, so a key that has expired since it was put in .env
 * is flagged before anyone spends a prompt on it. Bounded: a slow provider doesn't hold up boot.
 */
export async function checkKeysInEffect(timeoutMs = 6000): Promise<void> {
  const all = Promise.all(
    KEY_PROVIDERS.filter((p) => apiKey(p)).map(async (p) => {
      const key = apiKey(p);
      const check = await checkKey(p, key);
      markKey(p, key, check.ok ? null : check.reason);
    }),
  );
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
