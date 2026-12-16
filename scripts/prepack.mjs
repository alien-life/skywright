// Runs after `next build` when the npm package is packed.
//
// The build records the absolute path of the folder it was built in (the server needs
// .next/required-server-files.json to exist, but when started through bin/skyboxgen.mjs it is
// told where the app is and doesn't use those paths). A published package shouldn't carry the
// directory layout of the machine that built it, so swap it for a neutral placeholder.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const variants = [root, JSON.stringify(root).slice(1, -1)];
let swapped = 0;
for (const file of [".next/required-server-files.json", ".next/required-server-files.js"]) {
  const full = path.join(root, file);
  let text = readFileSync(full, "utf8");
  for (const v of variants) {
    swapped += text.split(v).length - 1;
    text = text.split(v).join("/skyboxgen");
  }
  writeFileSync(full, text);
}
console.log(`prepack: replaced ${swapped} build-machine path(s)`);
