import { buildExport, EXPORT_TARGETS, type ExportTarget } from "@/lib/export";
import { handle, json } from "@/lib/http";
import { getJob } from "@/lib/jobs/repo";

export function GET(_req: Request, ctx: RouteContext<"/api/jobs/[id]/export/[target]">) {
  return handle(async () => {
    const { id, target } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/.test(id) || !EXPORT_TARGETS.includes(target as ExportTarget)) return json({ error: "not found" }, 404);
    const job = await getJob(id, 0);
    if (!job) return json({ error: "not found" }, 404);
    if (job.status !== "completed") return json({ error: "this skybox isn't finished yet" }, 400);
    const { filename, data } = await buildExport(job, target as ExportTarget);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(data.length),
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
