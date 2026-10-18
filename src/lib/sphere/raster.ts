import sharp from "sharp";

/** Decode any image to packed RGB at exactly w x h (providers occasionally return off-size images). */
export async function decodeRgb(buf: Buffer, w: number, h: number): Promise<{ rgb: Uint8Array; resized: boolean; srcW: number; srcH: number }> {
  const img = sharp(buf);
  const meta = await img.metadata();
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  const resized = srcW !== w || srcH !== h;
  let pipe = img.flatten({ background: { r: 0, g: 0, b: 0 } }).removeAlpha();
  if (resized) pipe = pipe.resize(w, h, { fit: "fill", kernel: "lanczos3" });
  const { data, info } = await pipe.raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 3 || info.width !== w || info.height !== h) throw new Error(`decode produced ${info.width}x${info.height}x${info.channels}`);
  return { rgb: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), resized, srcW, srcH };
}

export function encodePng(pixels: Uint8Array, w: number, h: number, channels: 3 | 4, compressionLevel = 6): Promise<Buffer> {
  return sharp(pixels, { raw: { width: w, height: h, channels } }).png({ compressionLevel }).toBuffer();
}

export function encodeJpeg(rgb: Uint8Array, w: number, h: number, quality = 88): Promise<Buffer> {
  return sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality, mozjpeg: true }).toBuffer();
}
