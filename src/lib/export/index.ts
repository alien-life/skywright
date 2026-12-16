import sharp from "sharp";
import { FACE_IDS } from "../sphere/geometry";
import { encodePng } from "../sphere/raster";
import { readJobFile } from "../storage";
import { encodeHdr } from "./hdr";
import { APPLY_SCRIPT, quarterTurn, ROBLOX_FACES, robloxReadme } from "./roblox";
import { zip, type ZipEntry } from "./zip";

export const EXPORT_TARGETS = ["roblox", "cube", "hdr"] as const;
export type ExportTarget = (typeof EXPORT_TARGETS)[number];

const CUBE_README = `SkyboxGen cube faces
====================

Six square images of one 360° environment, each a 90° view from the same point:

  front.png (+Z)  right.png (+X)  back.png (-Z)  left.png (-X)  up.png (+Y)  down.png (-Y)

They use the usual cube-map layout: left, front, right and back join edge to edge in that
order, the bottom edge of up meets the top edge of front, and the top edge of down meets the
bottom edge of front. Engines that ask for px/nx/py/ny/pz/nz want right/left/up/down/front/back.
`;

async function robloxEntries(jobId: string, prompt: string): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  let size = 0;
  for (const face of ROBLOX_FACES) {
    const png = await readJobFile(jobId, `faces/${face.from}.png`);
    if (face.turn === "none") {
      size ||= (await sharp(png).metadata()).width ?? 0;
      entries.push({ name: `${face.property}.png`, data: png });
      continue;
    }
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== info.height || info.channels !== 3) throw new Error(`${face.from} face is ${info.width}x${info.height}x${info.channels}, expected a square RGB image`);
    const turned = quarterTurn(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, face.turn);
    entries.push({ name: `${face.property}.png`, data: await encodePng(turned, info.width, info.width, 3) });
  }
  entries.push({ name: "ApplySkybox.luau", data: Buffer.from(APPLY_SCRIPT) }, { name: "README.txt", data: Buffer.from(robloxReadme(prompt, size)) });
  return entries;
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
  const entries = target === "roblox" ? await robloxEntries(job.id, job.prompt) : await cubeEntries(job.id);
  return { filename: `${name}-${target}.zip`, data: zip(entries), type: "application/zip" };
}
