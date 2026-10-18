import { handle, json } from "@/lib/http";
import { cancelJob } from "@/lib/jobs/service";

export function POST(_req: Request, ctx: RouteContext<"/api/jobs/[id]/cancel">) {
  return handle(async () => {
    await cancelJob((await ctx.params).id);
    return json({ ok: true });
  });
}
