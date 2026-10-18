import { ready } from "./boot";
import { BadRequest } from "./jobs/service";

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Wrap a route body: waits for boot, maps BadRequest -> 400 and anything else -> 500. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    await ready();
    return await fn();
  } catch (err) {
    if (err instanceof BadRequest) return json({ error: err.message }, 400);
    console.error("[api]", err);
    return json({ error: (err as Error).message ?? "internal error" }, 500);
  }
}
