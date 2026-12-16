import sharp from "sharp";
import { FACE_IDS } from "../sphere/geometry";
import { readJobFile } from "../storage";
import { encodeHdr } from "./hdr";
import { robloxFaces, savedAssets, skyModel } from "../roblox";
import { APPLY_SCRIPT, robloxReadme } from "./roblox";
import { zip, type ZipEntry } from "./zip";

/** The request can't be met as asked (as opposed to something breaking). */
export class BadExport extends Error {}

export const EXPORT_TARGETS = ["roblox", "cube", "hdr", "rbxmx"] as const;
export type ExportTarget = (typeof EXPORT_TARGETS)[number];

const CUBE_README = `Skywright cube faces
====================

Six square images of one 360° environment, each a 90° view from the same point:

  front.png (+Z)  right.png (+X)  back.png (-Z)  left.png (-X)  up.png (+Y)  down.png (-Y)

They use the usual cube-map layout: left, front, right and back join edge to edge in that
order, the bottom edge of up meets the top edge of front, and the top edge of down meets the
bottom edge of front. Engines that ask for px/nx/py/ny/pz/nz want right/left/up/down/front/back.
`;

async function robloxEntries(jobId: string, prompt: string): Promise<ZipEntry[]> {
  const faces = await robloxFaces(jobId);
  return [
    ...faces.map((f) => ({ name: `${f.property}.png`, data: f.png })),
    { name: "ApplySkybox.luau", data: Buffer.from(APPLY_SCRIPT) },
    { name: "README.txt", data: Buffer.from(robloxReadme(prompt, faces[0]?.size ?? 0)) },
  ];
}

async function cubeEntries(jobId: string): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  for (const face of FACE_IDS) entries.push({ name: `${face}.png`, data: await readJobFile(jobId, `faces/${face}.png`) });
  entries.push({ name: "README.txt", data: Buffer.from(CUBE_README) });
  return entries;
}

/** The panorama as a linear-light Radiance file, for HDRI slots. */
async function hdr(jobId: string): Promise<Buffer> {
  const { data, info } = await sharp(await readJobFile(jobId, "equirect.png")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return encodeHdr(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
}

/** A ready-to-use download of a finished job for one destination. */
export async function buildExport(job: { id: string; prompt: string }, target: ExportTarget): Promise<{ filename: string; data: Buffer; type: string }> {
  const name = `skybox-${job.id.slice(0, 8)}`;
  if (target === "hdr") return { filename: `${name}.hdr`, data: await hdr(job.id), type: "image/vnd.radiance" };
  if (target === "rbxmx") {
    const assets = savedAssets(job.id);
    if (!assets) throw new BadExport("This skybox hasn't been sent to Roblox yet");
    return { filename: "Sky.rbxmx", data: Buffer.from(skyModel(assets)), type: "application/xml" };
  }
  const entries = target === "roblox" ? await robloxEntries(job.id, job.prompt) : await cubeEntries(job.id);
  return { filename: `${name}-${target}.zip`, data: zip(entries), type: "application/zip" };
}
