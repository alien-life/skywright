import { showcaseSource } from "@/lib/export/source";
import { handle, json } from "@/lib/http";
import { SHOWCASE } from "@/lib/showcase";

/** What the server knows about the bundled skies that the page can't: which are already on Roblox. */
export function GET() {
  return handle(async () => json(SHOWCASE.map((sky) => ({ id: sky.id, onRoblox: showcaseSource(sky).robloxAssets() != null }))));
}
