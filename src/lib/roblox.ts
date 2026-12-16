import sharp from "sharp";
import { db, nowIso } from "./db";
import { quarterTurn, ROBLOX_FACES, type RobloxFace } from "./export/roblox";
import { encodePng } from "./sphere/raster";
import { readJobFile } from "./storage";
import type { RobloxStatus } from "./types";

/**
 * Putting a skybox into Roblox for the user.
 *
 * A Roblox file cannot carry images: a Sky's six textures must be image assets on Roblox, and
 * the file only names them. So to hand over one file that becomes the sky, the app uploads the
 * six faces to the user's own Roblox account (Open Cloud Assets API, their API key) and then
 * writes a Sky model file that refers to the uploaded images.
 */

type Prop = RobloxFace["property"];
export type RobloxAssets = Record<Prop, string>;
export interface RobloxCreator { type: "user" | "group"; id: string }

const base = () => process.env.ROBLOX_API_BASE || "https://apis.roblox.com";
const KEY = "roblox.api_key";
const CREATOR = "roblox.creator";

const setting = (name: string) => (db().prepare("SELECT value FROM settings WHERE name = ?").get(name) as { value: string } | undefined)?.value ?? null;

function account(): { apiKey: string; creator: RobloxCreator } | null {
  const apiKey = setting(KEY);
  const [type, id] = (setting(CREATOR) ?? "").split(":");
  return apiKey && id && (type === "user" || type === "group") ? { apiKey, creator: { type, id } } : null;
}

/** What the browser may know: whether it's connected, never the key. */
export function robloxStatus(): RobloxStatus {
  const a = account();
  return a ? { connected: true, ending: a.apiKey.slice(-4), creator: a.creator } : { connected: false, ending: null, creator: null };
}

/**
 * People have a profile or group page open, not an id memorised: accept either the bare number
 * or the page's address. A group (community) address means the images are uploaded to the group.
 */
export function parseCreator(input: string): RobloxCreator | null {
  const text = input.trim();
  const id = /(\d{3,})/.exec(text)?.[1];
  if (!id) return null;
  return { type: /groups?\/|communities\//i.test(text) ? "group" : "user", id };
}

export function saveRoblox(apiKey: string | null, creator: RobloxCreator | null): void {
  const put = db().prepare("INSERT INTO settings (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at");
  const del = db().prepare("DELETE FROM settings WHERE name = ?");
  db().transaction(() => {
    if (apiKey && creator) {
      put.run(KEY, apiKey, nowIso());
      put.run(CREATOR, `${creator.type}:${creator.id}`, nowIso());
    } else {
      del.run(KEY);
      del.run(CREATOR);
    }
  })();
}

interface Operation {
  path?: string;
  operationId?: string;
  done?: boolean;
  response?: { assetId?: string | number; moderationResult?: { moderationState?: string } };
  error?: { message?: string };
  message?: string;
  errors?: { message?: string }[];
}

async function call(pathname: string, apiKey: string, init?: RequestInit): Promise<Operation> {
  const res = await fetch(`${base()}${pathname}`, { ...init, headers: { "x-api-key": apiKey, ...init?.headers }, signal: AbortSignal.timeout(60_000) });
  const body = (await res.json().catch(() => ({}))) as Operation;
  if (!res.ok) {
    const why = body.message ?? body.error?.message ?? body.errors?.[0]?.message ?? res.statusText;
    const hint = res.status === 401 || res.status === 403 ? " Check that the key is valid and has the Assets API with Read and Write." : "";
    throw new Error(`Roblox answered ${res.status}: ${why}.${hint}`.replace(/\.\./g, "."));
  }
  return body;
}

/** Upload one PNG as an Image asset and wait for Roblox to hand back its id. */
async function uploadImage(a: { apiKey: string; creator: RobloxCreator }, name: string, png: Buffer): Promise<string> {
  const form = new FormData();
  form.append(
    "request",
    JSON.stringify({
      // Image, not Decal: a decal id doesn't load in a texture property
      assetType: "Image",
      displayName: name,
      description: "Skybox face made with Skywright",
      // expectedPrice 0: the upload fails rather than ever charging the account
      creationContext: { creator: a.creator.type === "group" ? { groupId: a.creator.id } : { userId: a.creator.id }, expectedPrice: 0 },
    }),
  );
  form.append("fileContent", new Blob([new Uint8Array(png)], { type: "image/png" }), `${name}.png`);
  let op = await call("/assets/v1/assets", a.apiKey, { method: "POST", body: form });
  const id = op.operationId ?? op.path?.split("/").pop();
  for (let i = 0; !op.done; i++) {
    if (!id) throw new Error("Roblox accepted the upload but returned no operation to follow");
    if (i >= 60) throw new Error("Roblox took more than 90 seconds to process an image. Try again in a minute.");
    await new Promise((r) => setTimeout(r, 1500));
    op = await call(`/assets/v1/operations/${id}`, a.apiKey);
  }
  if (op.error?.message) throw new Error(`Roblox rejected an image: ${op.error.message}`);
  if (op.response?.moderationResult?.moderationState === "Rejected") throw new Error("Roblox's moderation rejected one of the images, so this skybox can't be used there.");
  const assetId = op.response?.assetId;
  if (!assetId) throw new Error("Roblox finished the upload but returned no asset id");
  return String(assetId);
}

/** The six textures as Roblox wants them: named for the Sky properties, Up and Down turned. */
export async function robloxFaces(jobId: string): Promise<{ property: Prop; png: Buffer; size: number }[]> {
  const out = [];
  for (const face of ROBLOX_FACES) {
    const png = await readJobFile(jobId, `faces/${face.from}.png`);
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (face.turn === "none") {
      out.push({ property: face.property, png, size: info.width });
      continue;
    }
    if (info.width !== info.height || info.channels !== 3) throw new Error(`${face.from} face is ${info.width}x${info.height}x${info.channels}, expected a square RGB image`);
    const turned = quarterTurn(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, face.turn);
    out.push({ property: face.property, png: await encodePng(turned, info.width, info.width, 3), size: info.width });
  }
  return out;
}

export function savedAssets(jobId: string): RobloxAssets | null {
  const row = db().prepare("SELECT roblox_assets FROM jobs WHERE id = ?").get(jobId) as { roblox_assets: string | null } | undefined;
  return row?.roblox_assets ? (JSON.parse(row.roblox_assets) as RobloxAssets) : null;
}

/** Upload a finished skybox's faces to the connected Roblox account, once; later calls return the same ids. */
export async function sendToRoblox(job: { id: string }): Promise<RobloxAssets> {
  const done = savedAssets(job.id);
  if (done) return done;
  const a = account();
  if (!a) throw new Error("Roblox isn't connected yet");
  const faces = await robloxFaces(job.id);
  const ids = await Promise.all(faces.map((f) => uploadImage(a, `Skywright ${job.id.slice(0, 8)} ${f.property.replace("Skybox", "")}`, f.png)));
  const assets = Object.fromEntries(faces.map((f, i) => [f.property, ids[i]])) as RobloxAssets;
  db().prepare("UPDATE jobs SET roblox_assets = ? WHERE id = ?").run(JSON.stringify(assets), job.id);
  return assets;
}

/**
 * A Roblox model file holding one Sky that points at the uploaded images. Written in the
 * long-standing form (<url> under the Skybox* names), which Studio versions before and after
 * Roblox's late-2026 change to content properties both read.
 */
export function skyModel(assets: RobloxAssets): string {
  const content = ROBLOX_FACES.map((f) => `\t\t\t<Content name="${f.property}"><url>rbxassetid://${assets[f.property]}</url></Content>`).join("\n");
  return `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
\t<External>null</External>
\t<External>nil</External>
\t<Item class="Sky" referent="RBX00000000000000000000000000000001">
\t\t<Properties>
\t\t\t<string name="Name">Sky</string>
\t\t\t<bool name="CelestialBodiesShown">false</bool>
\t\t\t<int name="StarCount">0</int>
\t\t\t<Vector3 name="SkyboxOrientation">
\t\t\t\t<X>0</X>
\t\t\t\t<Y>0</Y>
\t\t\t\t<Z>0</Z>
\t\t\t</Vector3>
${content}
\t\t</Properties>
\t</Item>
</roblox>
`;
}
