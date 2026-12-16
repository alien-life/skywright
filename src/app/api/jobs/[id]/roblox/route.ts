import { jobSource } from "@/lib/export/source";
import { handle, json } from "@/lib/http";
import { getJob } from "@/lib/jobs/repo";
import { sendToRoblox } from "@/lib/roblox";

/** Upload this skybox's six faces to the connected Roblox account (once). Answers when Roblox has given all six ids. */
export function POST(_req: Request, ctx: RouteContext<"/api/jobs/[id]/roblox">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const job = /^[0-9a-f-]{36}$/.test(id) ? await getJob(id, 0) : null;
    if (!job) return json({ error: "not found" }, 404);
    if (job.status !== "completed") return json({ error: "this skybox isn't finished yet" }, 400);
    try {
      await sendToRoblox(jobSource(job.id));
      return json({ ok: true });
    } catch (err) {
      // Roblox's own words are the useful part: wrong key, missing permission, moderation
      return json({ error: (err as Error).message }, 400);
    }
  });
}
