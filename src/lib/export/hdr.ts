/**
 * Radiance .hdr (RGBE) writer, for engines whose sky slots want an "HDRI": Blender's world
 * environment, Unreal's HDRI Backdrop.
 *
 * The pixels are converted from sRGB to linear light, which is what those slots expect, so the
 * sky lights a scene with the right colours. It is not high dynamic range: an image model paints
 * 8-bit pictures, so nothing is brighter than white and the sun will not cast hard shadows the
 * way a photographed HDRI's would.
 */

/** sRGB byte -> linear 0..1 */
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** One channel of one scanline, run-length encoded the way Radiance readers expect. */
function rle(src: Uint8Array, out: number[]): void {
  const n = src.length;
  let i = 0;
  while (i < n) {
    // length of the run starting here
    let run = 1;
    while (i + run < n && run < 127 && src[i + run] === src[i]) run++;
    if (run >= 4) {
      out.push(128 + run, src[i]);
      i += run;
      continue;
    }
    // literal bytes up to the next run of four or more (at most 128 at a time)
    const start = i;
    while (i < n && i - start < 128) {
      let ahead = 1;
      while (i + ahead < n && ahead < 4 && src[i + ahead] === src[i]) ahead++;
      if (ahead >= 4) break;
      i++;
    }
    out.push(i - start);
    for (let k = start; k < i; k++) out.push(src[k]);
  }
}

/** Packed sRGB RGB -> a complete .hdr file. */
export function encodeHdr(rgb: Uint8Array, width: number, height: number): Buffer {
  if (width < 8 || width > 32767) throw new Error(`hdr: width ${width} can't be run-length encoded`);
  const header = Buffer.from(`#?RADIANCE\nSOFTWARE=Skywright\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`, "ascii");
  const chunks: Buffer[] = [header];
  const r = new Uint8Array(width), g = new Uint8Array(width), b = new Uint8Array(width), e = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const lr = LINEAR[rgb[i]], lg = LINEAR[rgb[i + 1]], lb = LINEAR[rgb[i + 2]];
      const max = Math.max(lr, lg, lb);
      if (max < 1e-32) {
        r[x] = g[x] = b[x] = e[x] = 0;
        continue;
      }
      // shared exponent: max = mantissa * 2^exp with mantissa in [0.5, 1)
      const exp = Math.floor(Math.log2(max)) + 1;
      const scale = 256 / 2 ** exp;
      r[x] = Math.min(255, lr * scale);
      g[x] = Math.min(255, lg * scale);
      b[x] = Math.min(255, lb * scale);
      e[x] = exp + 128;
    }
    const line: number[] = [2, 2, width >> 8, width & 255];
    rle(r, line);
    rle(g, line);
    rle(b, line);
    rle(e, line);
    chunks.push(Buffer.from(line));
  }
  return Buffer.concat(chunks);
}
