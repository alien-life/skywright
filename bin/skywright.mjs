#!/usr/bin/env node
// Skywright launcher: starts the app on this machine and opens it in the browser.
//
//   npx skywright                 start on http://localhost:3000 (or the next free port)
//   npx skywright --port 4000     pick the port
//   npx skywright --data ./sky    keep skyboxes and settings in ./sky instead of ~/.skywright
//   npx skywright --no-open       don't open a browser window
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

const HELP = `Skywright ${pkg.version}
Describe a place, get a seamless 360° skybox. Runs on this machine with your own API keys.

Usage: skywright [options]

  -p, --port <n>    port to listen on (default 3000, or the next free one)
      --host <h>    address to listen on (default 127.0.0.1: this machine only)
      --data <dir>  where skyboxes and settings are kept (default ~/.skywright)
      --no-open     don't open a browser window
  -v, --version     print the version
  -h, --help        this text

API keys are entered in the app (API keys, top right). OPENAI_API_KEY and GEMINI_API_KEY
in the environment are picked up too.`;

let args;
try {
  args = parseArgs({
    options: {
      port: { type: "string", short: "p" },
      host: { type: "string" },
      data: { type: "string" },
      "no-open": { type: "boolean" },
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
    },
  }).values;
} catch (err) {
  console.error(`${err.message}\n\n${HELP}`);
  process.exit(2);
}
if (args.help) { console.log(HELP); process.exit(0); }
if (args.version) { console.log(pkg.version); process.exit(0); }

const [major] = process.versions.node.split(".").map(Number);
if (major < 20) {
  console.error(`Skywright needs Node 20 or newer; this is ${process.versions.node}.`);
  process.exit(1);
}

const host = args.host ?? "127.0.0.1";
const wanted = args.port ? Number(args.port) : 3000;
if (!Number.isInteger(wanted) || wanted < 1 || wanted > 65535) {
  console.error(`--port must be a number between 1 and 65535, not "${args.port}".`);
  process.exit(2);
}

process.env.NODE_ENV = "production";
process.env.NEXT_TELEMETRY_DISABLED ??= "1";
process.env.DATA_DIR = path.resolve(args.data ?? process.env.DATA_DIR ?? path.join(os.homedir(), ".skywright"));

// The build refers to modules it leaves outside the bundle (the native ones: the SQLite driver
// and the image library) by a generated alias, "<package>-<16 hex digits>", that only exists as a
// link inside the build folder on the machine that built it. Here those modules are ordinary
// dependencies installed for this machine, so when an alias can't be found, look up the package.
// require() and import() resolve separately, and the build uses both.
Module.register("./resolve-hooks.mjs", import.meta.url);
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  try {
    return resolveFilename.call(this, request, ...rest);
  } catch (err) {
    const real = request.replace(/^((?:@[^/]+\/)?[^/]+)-[0-9a-f]{16}(?=\/|$)/, "$1");
    if (err.code !== "MODULE_NOT_FOUND" || real === request) throw err;
    return resolveFilename.call(this, real, ...rest);
  }
};

/** Listen on `port`; if it is taken and the port wasn't asked for explicitly, try the next few. */
function listen(server, port, triesLeft) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      if (err.code === "EADDRINUSE" && triesLeft > 0) resolve(listen(server, port + 1, triesLeft - 1));
      else reject(err);
    };
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      resolve(port);
    });
  });
}

function openBrowser(url) {
  const [cmd, cmdArgs] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, cmdArgs, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    // no browser to open (a server, a container): the address is printed below
  }
}

// bundled files (the showcase skies) are found from here, not from the folder the command ran in
process.env.SKYWRIGHT_ROOT = root;

try {
  const { default: next } = await import("next");
  const app = next({ dev: false, dir: root, hostname: host, port: wanted });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  const port = await listen(server, wanted, args.port ? 0 : 20);
  const url = `http://${host === "0.0.0.0" || host === "127.0.0.1" ? "localhost" : host}:${port}`;
  console.log(`\n  Skywright ${pkg.version} is running at ${url}`);
  console.log(`  Skyboxes and settings are kept in ${process.env.DATA_DIR}`);
  console.log("  Press Ctrl+C to stop.\n");
  if (!args["no-open"]) openBrowser(url);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)) && setTimeout(() => process.exit(0), 1500).unref());
} catch (err) {
  if (err.code === "EADDRINUSE") console.error(`Port ${wanted} is already in use. Try: skywright --port ${wanted + 1}`);
  else console.error(`Skywright couldn't start: ${err.message}`);
  process.exit(1);
}
