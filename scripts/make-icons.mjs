// Rebuilds the raster icons from src/app/icon.svg:
//   src/app/favicon.ico     16, 32 and 48 px in one file (what browsers and Windows ask for)
//   src/app/apple-icon.png  180 px (home-screen icon on Apple devices)
// Run after changing the SVG:  node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync("src/app/icon.svg");
// render large, then scale down: small sizes come out crisper than rasterising the SVG at 16 px
const master = await sharp(svg, { density: 1536 }).resize(1024, 1024).png().toBuffer();
const png = (size) => sharp(master).resize(size, size, { kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer();

// An .ico is a small directory followed by the images; each image may be a complete PNG.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(images.length, 4);
let offset = header.length + 16 * images.length;
const entries = images.map((img, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(sizes[i], 0); // width
  e.writeUInt8(sizes[i], 1); // height
  e.writeUInt16LE(1, 4); // colour planes
  e.writeUInt16LE(32, 6); // bits per pixel
  e.writeUInt32LE(img.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += img.length;
  return e;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([header, ...entries, ...images]));
writeFileSync("src/app/apple-icon.png", await png(180));
console.log(`favicon.ico (${sizes.join(", ")} px) and apple-icon.png (180 px) written`);
