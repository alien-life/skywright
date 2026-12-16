/**
 * Offline check of the Roblox export (no API, no DB).
 *
 * Two independent routes to the six Sky textures must agree:
 *   ours    - our cube faces (FACE_BASIS) through ROBLOX_FACES and quarterTurn, as the export does
 *   recipe  - a textbook cube map (OpenGL face table) put through Roblox's published recipe
 *             (pz->Bk, nz->Ft, nx->Lf, px->Rt, py->Up turned 90° CW, ny->Dn turned 90° CCW),
 *             rotated with sharp rather than our own code
 * Our forward view goes to SkyboxFt, i.e. the recipe's nz, so the recipe is fed the scene turned
 * half a circle. Then the folded cube is checked directly: every pair of touching edges must
 * show the same world directions.
 *
 *   npx tsx scripts/verify-export.ts
 */
import sharp from "sharp";
import { quarterTurn, ROBLOX_FACES, type RobloxFace } from "../src/lib/export/roblox";
import { zip } from "../src/lib/export/zip";
import { testPattern } from "../src/lib/providers/mock";
import { FACE_BASIS, type FaceId } from "../src/lib/sphere/geometry";

const N = 128;
type Dir = [number, number, number];
type Prop = RobloxFace["property"];

/** OpenGL cube-map face table: direction for face coordinates s (right) and t (down) in [-1, 1]. */
const GL: Record<string, (s: number, t: number) => Dir> = {
  px: (s, t) => [1, -t, -s],
  nx: (s, t) => [-1, -t, s],
  py: (s, t) => [s, 1, t],
  ny: (s, t) => [s, -1, -t],
  pz: (s, t) => [s, -t, 1],
  nz: (s, t) => [-s, -t, -1],
};
const RECIPE: Record<Prop, { gl: string; degrees: number }> = {
  SkyboxBk: { gl: "pz", degrees: 0 },
  SkyboxFt: { gl: "nz", degrees: 0 },
  SkyboxLf: { gl: "nx", degrees: 0 },
  SkyboxRt: { gl: "px", degrees: 0 },
  SkyboxUp: { gl: "py", degrees: 90 }, // sharp: positive = clockwise
  SkyboxDn: { gl: "ny", degrees: -90 },
};

const at = (i: number) => -1 + ((i + 0.5) / N) * 2;

function render(dir: (s: number, t: number) => Dir): Uint8Array {
  const rgb = new Uint8Array(N * N * 3);
  const c = new Float32Array(3);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = dir(at(x), at(y));
      testPattern(d[0], d[1], d[2], c);
      rgb.set([c[0] + 0.5, c[1] + 0.5, c[2] + 0.5], (y * N + x) * 3);
    }
  }
  return rgb;
}

function ourFace(face: FaceId): Uint8Array {
  const { f, r, u } = FACE_BASIS[face];
  return render((s, t) => [f[0] + s * r[0] - t * u[0], f[1] + s * r[1] - t * u[1], f[2] + s * r[2] - t * u[2]]);
}

async function recipeFace(prop: Prop): Promise<Uint8Array> {
  const { gl, degrees } = RECIPE[prop];
  // the scene turned half a circle about the vertical axis, so our front is the recipe's nz
  const raw = render((s, t) => { const d = GL[gl](s, t); return [-d[0], d[1], -d[2]]; });
  const { data } = await sharp(raw, { raw: { width: N, height: N, channels: 3 } }).rotate(degrees).raw().toBuffer({ resolveWithObject: true });
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function maxDiff(a: Uint8Array, b: Uint8Array): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
}

/** World direction shown by pixel (x, y) of an exported texture, undoing the quarter turn. */
function exportedDir(face: RobloxFace, x: number, y: number): Dir {
  const sx = face.turn === "none" ? x : face.turn === "clockwise" ? y : N - 1 - y;
  const sy = face.turn === "none" ? y : face.turn === "clockwise" ? N - 1 - x : x;
  const { f, r, u } = FACE_BASIS[face.from];
  const s = at(sx), t = at(sy);
  return [f[0] + s * r[0] - t * u[0], f[1] + s * r[1] - t * u[1], f[2] + s * r[2] - t * u[2]];
}

type Edge = "top" | "bottom" | "left" | "right";
/** Pixel i along an edge, read left-to-right or top-to-bottom. */
function edgePixel(edge: Edge, i: number): [number, number] {
  return edge === "top" ? [i, 0] : edge === "bottom" ? [i, N - 1] : edge === "left" ? [0, i] : [N - 1, i];
}

/**
 * How Roblox folds the six textures, as seen from inside. `flip` means the two edges run in
 * opposite directions. Turning right from Ft shows Lf, then Bk, then Rt. Worked out separately
 * from the recipe above, by tracing a published HDRI-to-Roblox converter's per-face transforms.
 */
const FOLD: [Prop, Edge, Prop, Edge, boolean][] = [
  ["SkyboxFt", "right", "SkyboxLf", "left", false],
  ["SkyboxLf", "right", "SkyboxBk", "left", false],
  ["SkyboxBk", "right", "SkyboxRt", "left", false],
  ["SkyboxRt", "right", "SkyboxFt", "left", false],
  ["SkyboxUp", "right", "SkyboxFt", "top", true],
  ["SkyboxUp", "top", "SkyboxLf", "top", true],
  ["SkyboxUp", "left", "SkyboxBk", "top", false],
  ["SkyboxUp", "bottom", "SkyboxRt", "top", false],
  ["SkyboxDn", "right", "SkyboxFt", "bottom", false],
  ["SkyboxDn", "bottom", "SkyboxLf", "bottom", true],
  ["SkyboxDn", "left", "SkyboxBk", "bottom", true],
  ["SkyboxDn", "top", "SkyboxRt", "bottom", false],
];

async function main() {
  let failed = false;
  const fail = (msg: string) => { failed = true; console.log(`  FAIL ${msg}`); };

  console.log("export vs. Roblox's recipe");
  for (const face of ROBLOX_FACES) {
    const ours = quarterTurn(ourFace(face.from), N, face.turn);
    const d = maxDiff(ours, await recipeFace(face.property));
    console.log(`  ${face.property} <- ${face.from.padEnd(5)} ${face.turn.padEnd(16)} max diff ${d}`);
    if (d > 0) fail(`${face.property} differs from the recipe`);
  }

  console.log("folded cube: touching edges show the same directions");
  const byProp = new Map(ROBLOX_FACES.map((f) => [f.property, f]));
  for (const [pa, ea, pb, eb, flip] of FOLD) {
    let worst = 0;
    for (let i = 0; i < N; i++) {
      const a = exportedDir(byProp.get(pa)!, ...edgePixel(ea, i));
      const b = exportedDir(byProp.get(pb)!, ...edgePixel(eb, flip ? N - 1 - i : i));
      const la = Math.hypot(...a), lb = Math.hypot(...b);
      const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
      worst = Math.max(worst, (Math.acos(Math.min(1, cos)) * 180) / Math.PI);
    }
    // neighbouring pixel centres straddle the edge, so they sit about one pixel apart
    const ok = worst < (90 / N) * 1.6;
    console.log(`  ${pa} ${ea.padEnd(6)} | ${pb} ${eb.padEnd(6)} ${flip ? "reversed" : "        "} ${worst.toFixed(2)}°${ok ? "" : "  <-- not adjacent"}`);
    if (!ok) fail(`${pa} ${ea} does not meet ${pb} ${eb}`);
  }

  console.log("zip");
  const archive = zip([{ name: "a.txt", data: Buffer.from("hello") }, { name: "dir/b.bin", data: Buffer.alloc(1000, 7) }]);
  const eocd = archive.subarray(archive.length - 22);
  if (eocd.readUInt32LE(0) !== 0x06054b50 || eocd.readUInt16LE(10) !== 2) fail("bad end-of-central-directory record");
  else console.log(`  2 entries, ${archive.length} bytes`);

  console.log(failed ? "\nFAILED" : "\nall checks passed");
  process.exit(failed ? 1 : 0);
}

main();
