import { EXPORT_TARGETS, exportResponse, type ExportTarget } from "@/lib/export";
import { showcaseSky, showcaseSource } from "@/lib/export/source";
import { handle, json } from "@/lib/http";

/** A bundled sky, exported the same ways as a skybox painted here. */
export function GET(_req: Request, ctx: RouteContext<"/api/showcase/[id]/export/[target]">) {
  return handle(async () => {
    const { id, target } = await ctx.params;
    const sky = showcaseSky(id);
    if (!sky || !EXPORT_TARGETS.includes(target as ExportTarget)) return json({ error: "not found" }, 404);
    return exportResponse(showcaseSource(sky), target as ExportTarget);
  });
}
