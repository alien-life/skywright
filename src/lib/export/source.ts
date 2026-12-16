import { db, nowIso } from "../db";
import type { RobloxAssets } from "../roblox";
import { SHOWCASE, type ShowcaseSky } from "../showcase";
import { readJobFile } from "../storage";
import { readShowcaseFile } from "./showcase-files";

/**
 * Something that can be exported: a skybox painted here, or one of the skies that ship with the
 * app. Both offer the same files (equirect.png and faces/<face>.png) and remember the image ids
 * Roblox gave them, so every export works the same for either.
 */
export interface ExportSource {
  /** short name used in download filenames and Roblox asset names */
  name: string;
  read(rel: string): Promise<Buffer>;
  robloxAssets(): RobloxAssets | null;
  saveRobloxAssets(assets: RobloxAssets): void;
}

export function jobSource(jobId: string): ExportSource {
  return {
    name: jobId.slice(0, 8),
    read: (rel) => readJobFile(jobId, rel),
    robloxAssets() {
      const row = db().prepare("SELECT roblox_assets FROM jobs WHERE id = ?").get(jobId) as { roblox_assets: string | null } | undefined;
      return row?.roblox_assets ? (JSON.parse(row.roblox_assets) as RobloxAssets) : null;
    },
    saveRobloxAssets(assets) {
      db().prepare("UPDATE jobs SET roblox_assets = ? WHERE id = ?").run(JSON.stringify(assets), jobId);
    },
  };
}

const SETTING = (id: string) => `roblox.assets.showcase.${id}`;

export function showcaseSky(id: string): ShowcaseSky | null {
  return SHOWCASE.find((s) => s.id === id) ?? null;
}

export function showcaseSource(sky: ShowcaseSky): ExportSource {
  return {
    name: sky.id,
    read: (rel) => readShowcaseFile(sky, rel),
    robloxAssets() {
      const row = db().prepare("SELECT value FROM settings WHERE name = ?").get(SETTING(sky.id)) as { value: string } | undefined;
      return row ? (JSON.parse(row.value) as RobloxAssets) : null;
    },
    saveRobloxAssets(assets) {
      db().prepare("INSERT INTO settings (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(SETTING(sky.id), JSON.stringify(assets), nowIso());
    },
  };
}
