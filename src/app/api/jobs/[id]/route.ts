import { handle, json } from "@/lib/http";
import { getJob } from "@/lib/jobs/repo";
import { removeJob } from "@/lib/jobs/service";

const UUID = /^[0-9a-f-]{36}$/;

export function GET(_req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const job = UUID.test(id) ? await getJob(id) : null;
    return job ? json(job) : json({ error: "not found" }, 404);
  });
}

export function DELETE(_req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!UUID.test(id)) return json({ error: "not found" }, 404);
    return (await removeJob(id)) ? json({ ok: true }) : json({ error: "not found" }, 404);
  });
}
