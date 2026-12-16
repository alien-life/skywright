import { showcaseSky, showcaseSource } from "@/lib/export/source";
import { handle, json } from "@/lib/http";
import { sendToRoblox } from "@/lib/roblox";

/** Upload a bundled sky's six faces to the connected Roblox account (once). */
export function POST(_req: Request, ctx: RouteContext<"/api/showcase/[id]/roblox">) {
  return handle(async () => {
    const sky = showcaseSky((await ctx.params).id);
    if (!sky) return json({ error: "not found" }, 404);
    try {
      await sendToRoblox(showcaseSource(sky));
      return json({ ok: true });
    } catch (err) {
      return json({ error: (err as Error).message }, 400);
    }
  });
}
