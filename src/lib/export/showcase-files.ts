import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { config } from "../config";
import type { ShowcaseSky } from "../showcase";
import { FACE_IDS } from "../sphere/geometry";
import { encodePng } from "../sphere/raster";
import { renderCubeFace } from "../sphere/render";

/**
 * A bundled sky ships as one panorama. To export it like a skybox painted here it also needs the
 * lossless panorama and the six cube faces, so those are cut from the panorama the first time
 * someone asks and kept in the data folder (<data>/showcase/<id>-<bytes>/).
 */

/** Where the app's own files are: the CLI says, otherwise it is the folder the server runs in. */
const appRoot = () => process.env.SKYWRIGHT_ROOT || process.cwd();

/** A panorama as something the cube-face renderer can sample: bilinear, wrapping at the back seam. */
function panorama(rgb: Uint8Array, w: number, h: number) {
  const at = (x: number, y: number) => ((y < 0 ? 0 : y >= h ? h - 1 : y) * w + (((x % w) + w) % w)) * 3;
  return {
    sample(x: number, y: number, z: number, out: Float32Array): boolean {
      // the inverse of equirectDirection: centre column = front, +x = turning right
      const u = ((Math.atan2(x, z) + Math.PI) / (2 * Math.PI)) * w - 0.5;
      const v = ((Math.PI / 2 - Math.asin(y / Math.hypot(x, y, z))) / Math.PI) * h - 0.5;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      const fx = u - x0, fy = v - y0;
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      for (let k = 0; k < 3; k++) out[k] = (rgb[a + k] * (1 - fx) + rgb[b + k] * fx) * (1 - fy) + (rgb[c + k] * (1 - fx) + rgb[d + k] * fx) * fy;
      return true;
    },
  };
}

async function put(file: string, data: Buffer) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, data);
  await rename(`${file}.tmp`, file);
}

const making = new Map<string, Promise<string>>();

/** The folder holding this sky's export files, cutting them first if they aren't there yet. */
function folder(sky: ShowcaseSky): Promise<string> {
  let p = making.get(sky.id);
  if (!p) {
    p = (async () => {
      const src = path.join(/* turbopackIgnore: true */ appRoot(), "public", sky.image);
      const dir = path.resolve(config().dataDir, "showcase", `${sky.id}-${(await stat(src)).size}`);
      const done = path.join(dir, "done");
      if (await stat(done).then(() => true, () => false)) return dir;
      const { data, info } = await sharp(await readFile(src)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const rgb = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      await put(path.join(dir, "equirect.png"), await encodePng(rgb, info.width, info.height, 3));
      const size = info.width / 4; // a face spans a quarter turn, so this keeps the panorama's detail
      const pano = panorama(rgb, info.width, info.height);
      for (const face of FACE_IDS) await put(path.join(dir, "faces", `${face}.png`), await encodePng(await renderCubeFace(pano, face, size), size, size, 3));
      await put(done, Buffer.from(new Date().toISOString())); // written last: a half-made folder is made again
      return dir;
    })();
    making.set(sky.id, p);
    p.catch(() => making.delete(sky.id));
  }
  return p;
}

const FILE_RE = /^(equirect\.png|faces\/(front|right|back|left|up|down)\.png)$/;

export async function readShowcaseFile(sky: ShowcaseSky, rel: string): Promise<Buffer> {
  if (!FILE_RE.test(rel)) throw new Error(`bad file path: ${rel}`);
  return readFile(path.join(await folder(sky), rel));
}
