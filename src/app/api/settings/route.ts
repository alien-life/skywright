import { handle, json } from "@/lib/http";
import { BadRequest } from "@/lib/jobs/service";
import { KEY_PROVIDERS, keyStatus, saveKey } from "@/lib/settings";

export function GET() {
  return handle(async () => json({ keys: keyStatus() }));
}

/** Body: { provider: "openai" | "google", key: string | null, force?: boolean }. A null or empty key forgets the saved one; force skips the provider check. */
export function PUT(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => {
      throw new BadRequest("body must be JSON");
    })) as { provider?: unknown; key?: unknown; force?: unknown };
    const provider = KEY_PROVIDERS.find((p) => p === body.provider);
    if (!provider) throw new BadRequest(`provider must be one of: ${KEY_PROVIDERS.join(", ")}`);
    // a pasted key often carries a stray newline or space; drop them rather than refuse the paste
    const key = typeof body.key === "string" ? body.key.replace(/\s+/g, "") : "";
    if (key.length > 1000) throw new BadRequest("that is too long to be an API key");
    const check = await saveKey(provider, key || null, body.force === true);
    if (!check.ok) return json({ error: check.reason, refused: true }, 400);
    return json({ keys: keyStatus(), verified: check.verified, warning: check.warning });
  });
}
