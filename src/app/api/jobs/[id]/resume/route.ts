import { handle, json } from "@/lib/http";
import { resumeJob } from "@/lib/jobs/service";

export function POST(_req: Request, ctx: RouteContext<"/api/jobs/[id]/resume">) {
  return handle(async () => {
    await resumeJob((await ctx.params).id);
    return json({ ok: true });
  });
}
