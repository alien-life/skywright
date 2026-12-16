import { handle, json } from "@/lib/http";
import { BadRequest } from "@/lib/jobs/service";
import { parseCreator, robloxStatusChecked, saveRoblox } from "@/lib/roblox";
import { KEY_PROVIDERS, keyStatus, saveKey } from "@/lib/settings";

export function GET() {
  return handle(async () => json({ keys: keyStatus(), roblox: await robloxStatusChecked() }));
}

/** Body: { provider: "openai" | "google", key: string | null, force?: boolean }. A null or empty key forgets the saved one; force skips the provider check. */
export function PUT(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => {
      throw new BadRequest("body must be JSON");
    })) as { provider?: unknown; key?: unknown; force?: unknown; creator?: unknown };
    if (body.provider === "roblox") {
      // The key is saved as given. Roblox is then asked what the key may do, and the status says
      // so if it can't upload images: that is far clearer than the 403 an upload would get.
      const key = typeof body.key === "string" ? body.key.replace(/\s+/g, "") : "";
      if (!key) {
        saveRoblox(null, null);
        return json({ keys: keyStatus(), roblox: await robloxStatusChecked() });
      }
      const creator = parseCreator(typeof body.creator === "string" ? body.creator : "");
      if (!creator) throw new BadRequest("Paste the address of your Roblox profile (or your group's page), or its ID number");
      saveRoblox(key, creator);
      return json({ keys: keyStatus(), roblox: await robloxStatusChecked(true) });
    }
    const provider = KEY_PROVIDERS.find((p) => p === body.provider);
    if (!provider) throw new BadRequest(`provider must be one of: ${KEY_PROVIDERS.join(", ")}`);
    // a pasted key often carries a stray newline or space; drop them rather than refuse the paste
    const key = typeof body.key === "string" ? body.key.replace(/\s+/g, "") : "";
    if (key.length > 1000) throw new BadRequest("that is too long to be an API key");
    const check = await saveKey(provider, key || null, body.force === true);
    if (!check.ok) return json({ error: check.reason, refused: true }, 400);
    return json({ keys: keyStatus(), roblox: await robloxStatusChecked(), verified: check.verified, warning: check.warning });
  });
}
