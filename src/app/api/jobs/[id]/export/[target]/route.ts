import { EXPORT_TARGETS, exportResponse, type ExportTarget } from "@/lib/export";
import { jobSource } from "@/lib/export/source";
import { handle, json } from "@/lib/http";
import { getJob } from "@/lib/jobs/repo";

export function GET(_req: Request, ctx: RouteContext<"/api/jobs/[id]/export/[target]">) {
  return handle(async () => {
    const { id, target } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/.test(id) || !EXPORT_TARGETS.includes(target as ExportTarget)) return json({ error: "not found" }, 404);
    const job = await getJob(id, 0);
    if (!job) return json({ error: "not found" }, 404);
    if (job.status !== "completed") return json({ error: "this skybox isn't finished yet" }, 400);
    return exportResponse(jobSource(job.id), target as ExportTarget);
  });
}
