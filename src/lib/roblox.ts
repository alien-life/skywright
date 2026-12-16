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

/** What Roblox reports about a key when asked: its name, whose it is, and what it may do. */
interface KeyFacts {
  name?: string;
  authorizedUserId?: number | string;
  scopes?: { name?: string; operations?: string[] }[];
  enabled?: boolean;
  expired?: boolean;
}

/** Ask Roblox what a key is allowed to do. Null when Roblox can't or won't say. */
async function inspectKey(apiKey: string): Promise<KeyFacts | null> {
  try {
    const res = await fetch(`${base()}/api-keys/v1/introspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey }),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok ? ((await res.json()) as KeyFacts) : null;
  } catch {
    return null;
  }
}

/**
 * What stops this key from uploading images, in terms of what to change; null if nothing does.
 * Uploading needs the general Assets permission with read and write. Creator Hub also offers
 * narrower ones (audio, packages) that look similar in its list and don't cover images.
 */
function keyTrouble(facts: KeyFacts, creator: RobloxCreator): string | null {
  const named = facts.name ? `The key “${facts.name}”` : "This key";
  if (facts.enabled === false) return `${named} is switched off in Creator Hub. Turn it back on there, then try again.`;
  if (facts.expired) return `${named} has expired. Create a new key in Creator Hub and connect that one.`;
  const ops = new Set((facts.scopes ?? []).filter((s) => s.name === "asset").flatMap((s) => s.operations ?? []));
  if (!ops.has("read") || !ops.has("write")) {
    const has = (facts.scopes ?? []).map((s) => `${s.name} (${(s.operations ?? []).join(", ")})`).join(", ") || "none";
    return `${named} isn't allowed to upload images. Roblox reports its permissions as: ${has}. Uploading needs the Assets API itself with both Read and Write. In Creator Hub, edit the key, add “assets” under Access Permissions with Read and Write, and save. The key stays the same, so afterwards just try again.`;
  }
  if (creator.type === "user" && facts.authorizedUserId != null && String(facts.authorizedUserId) !== creator.id)
    return `${named} belongs to Roblox user ${facts.authorizedUserId}, but the profile connected here is user ${creator.id}. A key can only upload to its own account: connect your own profile link.`;
  return null;
}

/** What the browser may know: whether it's connected, never the key. */
export function robloxStatus(): RobloxStatus {
  const a = account();
  if (!a) return { connected: false, ending: null, creator: null, problem: null };
  return { connected: true, ending: a.apiKey.slice(-4), creator: a.creator, problem: checked?.of === checkedOf(a) ? checked.problem : null };
}

// Roblox's answer about the connected key, kept briefly so opening a panel doesn't ask every time
let checked: { of: string; at: number; problem: string | null } | null = null;
const checkedOf = (a: { apiKey: string; creator: RobloxCreator }) => `${a.apiKey}|${a.creator.type}:${a.creator.id}`;

let asking: Promise<void> | null = null;

/**
 * The status, after asking Roblox whether the connected key can actually upload. `fresh` asks
 * again unless the last answer is only seconds old (six refused uploads arrive at once).
 */
export async function robloxStatusChecked(fresh = false): Promise<RobloxStatus> {
  const a = account();
  if (a && (checked?.of !== checkedOf(a) || Date.now() - checked.at > (fresh ? 3_000 : 15_000))) {
    asking ??= inspectKey(a.apiKey)
      .then((facts) => {
        checked = { of: checkedOf(a), at: Date.now(), problem: facts ? keyTrouble(facts, a.creator) : null };
      })
      .finally(() => {
        asking = null;
      });
    await asking;
  }
  return robloxStatus();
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

/** What a refusal most likely means, in terms of what to change. Roblox's own words come first. */
async function refusalHint(status: number, a: { apiKey: string; creator: RobloxCreator }): Promise<string> {
  if (status === 401) return " The API key wasn't accepted: check it was pasted whole and hasn't been revoked or expired.";
  if (status !== 403) return "";
  // Roblox's 403 text ("User not authenticated") doesn't say what is missing; the key itself does
  const problem = (await robloxStatusChecked(true)).problem;
  if (problem) return ` ${problem}`;
  const { creator } = a;
  return creator.type === "group"
    ? ` Roblox won't let this key create assets in group ${creator.id}. A key made under your own account can't upload to a group: either create the key from the group's page in Creator Hub (with the Assets API, Read and Write), or connect your own profile link to upload to your account instead.`
    : ` Roblox won't let this key create assets for user ${creator.id}. Check that the profile link is your own account, and that the key has the Assets API with both Read and Write.`;
}

async function call(pathname: string, a: { apiKey: string; creator: RobloxCreator }, init?: RequestInit): Promise<Operation> {
  const res = await fetch(`${base()}${pathname}`, { ...init, headers: { "x-api-key": a.apiKey, ...init?.headers }, signal: AbortSignal.timeout(60_000) });
  const body = (await res.json().catch(() => ({}))) as Operation;
  if (!res.ok) {
    const why = body.message ?? body.error?.message ?? body.errors?.[0]?.message ?? res.statusText;
    // Roblox's whole answer goes to the terminal: its error formats vary and the detail matters
    console.warn(`[roblox] ${init?.method ?? "GET"} ${pathname} -> ${res.status} ${JSON.stringify(body).slice(0, 600)}`);
    throw Object.assign(new Error(`Roblox answered ${res.status}: ${why}.${await refusalHint(res.status, a)}`.replace(/\.\./g, ".")), { status: res.status });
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
  let op = await call("/assets/v1/assets", a, { method: "POST", body: form });
  const id = op.operationId ?? op.path?.split("/").pop();
  for (let i = 0; !op.done; i++) {
    if (!id) throw new Error("Roblox accepted the upload but returned no operation to follow");
    if (i >= 60) throw new Error("Roblox took more than 90 seconds to process an image. Try again in a minute.");
    await new Promise((r) => setTimeout(r, 1500));
    op = await call(`/assets/v1/operations/${id}`, a);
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
