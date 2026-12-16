import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { handle, json } from "@/lib/http";
import { isServableFile, jobFile } from "@/lib/storage";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg" };

export function GET(req: Request, ctx: RouteContext<"/api/jobs/[id]/files/[...path]">) {
  return handle(async () => {
    const { id, path } = await ctx.params;
    const rel = path.join("/");
    if (!/^[0-9a-f-]{36}$/.test(id) || !isServableFile(rel)) return json({ error: "not found" }, 404);
    let file = jobFile(id, rel);
    let st = await stat(file).catch(() => null);
    // skyboxes made before live.jpg existed, or between rounds: the small preview stands in
    if (!st?.isFile() && rel === "live.jpg") {
      file = jobFile(id, "preview.jpg");
      st = await stat(file).catch(() => null);
    }
    if (!st?.isFile()) return json({ error: "not found" }, 404);

    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const headers = new Headers({ ETag: etag, "Cache-Control": "no-cache", "Content-Type": TYPES[rel.split(".").pop()!] ?? "application/octet-stream" });
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    if (new URL(req.url).searchParams.has("download")) {
      headers.set("Content-Disposition", `attachment; filename="skybox-${id.slice(0, 8)}-${rel.replace(/\//g, "-")}"`);
    }
    headers.set("Content-Length", String(st.size));
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { headers });
  });
}
