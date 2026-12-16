import sharp from "sharp";
import { FACE_IDS } from "../sphere/geometry";
import { encodeHdr } from "./hdr";
import { robloxFaces, skyModel } from "../roblox";
import type { ExportSource } from "./source";
import { zip, type ZipEntry } from "./zip";

/** The request can't be met as asked (as opposed to something breaking). */
export class BadExport extends Error {}

export const EXPORT_TARGETS = ["roblox", "cube", "hdr", "rbxmx", "panorama"] as const;
export type ExportTarget = (typeof EXPORT_TARGETS)[number];

const CUBE_README = `Skywright cube faces
====================

Six square images of one 360° environment, each a 90° view from the same point:

  front.png (+Z)  right.png (+X)  back.png (-Z)  left.png (-X)  up.png (+Y)  down.png (-Y)

They use the usual cube-map layout: left, front, right and back join edge to edge in that
order, the bottom edge of up meets the top edge of front, and the top edge of down meets the
bottom edge of front. Engines that ask for px/nx/py/ny/pz/nz want right/left/up/down/front/back.
`;

/**
 * Roblox by hand: just the six images, already turned and named after the Sky property each one
 * goes in (SkyboxFt.png into SkyboxFt, and so on). Nothing to run.
 */
async function robloxEntries(source: ExportSource): Promise<ZipEntry[]> {
  return (await robloxFaces(source)).map((f) => ({ name: `${f.property}.png`, data: f.png }));
}

async function cubeEntries(source: ExportSource): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  for (const face of FACE_IDS) entries.push({ name: `${face}.png`, data: await source.read(`faces/${face}.png`) });
  entries.push({ name: "README.txt", data: Buffer.from(CUBE_README) });
  return entries;
}

/** The panorama as a linear-light Radiance file, for HDRI slots. */
async function hdr(source: ExportSource): Promise<Buffer> {
  const { data, info } = await sharp(await source.read("equirect.png")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return encodeHdr(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
}

/** A ready-to-use download of a finished skybox for one destination. */
export async function buildExport(source: ExportSource, target: ExportTarget): Promise<{ filename: string; data: Buffer; type: string }> {
  const name = `skybox-${source.name}`;
  if (target === "hdr") return { filename: `${name}.hdr`, data: await hdr(source), type: "image/vnd.radiance" };
  if (target === "panorama") return { filename: `${name}.png`, data: await source.read("equirect.png"), type: "image/png" };
  if (target === "rbxmx") {
    const assets = source.robloxAssets();
    if (!assets) throw new BadExport("This skybox hasn't been sent to Roblox yet");
    return { filename: "Sky.rbxmx", data: Buffer.from(skyModel(assets)), type: "application/xml" };
  }
  const entries = target === "roblox" ? await robloxEntries(source) : await cubeEntries(source);
  return { filename: `${name}-${target}.zip`, data: zip(entries), type: "application/zip" };
}

/** The download itself, or a plain refusal when the request can't be met as asked. */
export async function exportResponse(source: ExportSource, target: ExportTarget): Promise<Response> {
  let built;
  try {
    built = await buildExport(source, target);
  } catch (err) {
    if (err instanceof BadExport) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
  const { filename, data, type } = built;
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": type,
      "Content-Length": String(data.length),
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
