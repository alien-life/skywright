import { handle, json } from "@/lib/http";
import { getJob, setFeatured } from "@/lib/jobs/repo";
import { BadRequest, removeJob } from "@/lib/jobs/service";

const UUID = /^[0-9a-f-]{36}$/;

export function GET(_req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const job = UUID.test(id) ? await getJob(id) : null;
    return job ? json(job) : json({ error: "not found" }, 404);
  });
}

/** Body: { featured: boolean }. Puts a skybox in (or takes it out of) the home page's backdrop set. */
export function PATCH(req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!UUID.test(id)) return json({ error: "not found" }, 404);
    const body = (await req.json().catch(() => ({}))) as { featured?: unknown };
    if (typeof body.featured !== "boolean") throw new BadRequest("featured must be true or false");
    return (await setFeatured(id, body.featured)) ? json({ ok: true }) : json({ error: "not found" }, 404);
  });
}

export function DELETE(_req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!UUID.test(id)) return json({ error: "not found" }, 404);
    return (await removeJob(id)) ? json({ ok: true }) : json({ error: "not found" }, 404);
  });
}
