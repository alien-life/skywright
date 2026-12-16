"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { RobloxStatus } from "@/lib/types";
import { api, type ExportTargetId } from "./api";
import { Alert, Button, caps, Icon, Spinner, TextButton } from "./ui";

type TargetId = "roblox" | "hdr" | "panorama" | "cube";
const row = "group flex w-full items-center gap-4 px-4 py-4 text-left transition-colors";
const note = "rise bg-wash px-4 py-4 text-sm leading-relaxed";
const link = "underline decoration-1 underline-offset-4 hover:decoration-2";

/**
 * Exports are offered by where the skybox is going, not by file format: the person knows which
 * engine they use, and each choice hands over the file that engine's sky slot takes.
 *
 * Roblox is the odd one out. A Roblox file can't contain images, only name images that are
 * already on Roblox, so the one-file route uploads the six faces to the person's account first.
 */
/** What the panel needs to know about the thing being exported: a painted skybox or a bundled sky. */
export interface Exportable {
  /** already uploaded to the connected Roblox account */
  onRoblox: boolean;
  /** panorama width in pixels (its height is half) */
  width: number;
  facePx: number;
  url: (target: ExportTargetId) => string;
  /** a lighter copy of the panorama, where there is one */
  smallerJpg?: string;
  /** upload the six faces to Roblox; resolves when Roblox has taken them all */
  send: () => Promise<unknown>;
}

/** Close a floating panel on Escape or a press anywhere outside `within` (dialogs don't count as outside). */
export function useDismiss(open: boolean, within: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => !within.current?.contains(e.target as Node) && !(e.target as Element).closest?.("dialog") && close();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, within, close]);
}

export function ExportPanel({ item, onOpenKeys, onChanged, keysVersion }: { item: Exportable; onOpenKeys: () => void; onChanged: () => void; keysVersion: number }) {
  const [taken, setTaken] = useState<TargetId | null>(null);
  const [roblox, setRoblox] = useState<RobloxStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const statusRef = useRef<HTMLDivElement>(null);
  const size = `${item.width}×${item.width / 2}`;

  // re-read after the keys dialog closes: that is where Roblox gets connected
  useEffect(() => {
    api.keys().then((r) => setRoblox(r.roblox)).catch(() => {});
  }, [keysVersion]);

  // count the wait out loud: the upload takes a while and silence reads as "nothing happened"
  useEffect(() => {
    if (!sending) return;
    const t = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [sending]);

  // the panel can be taller than its window: bring whatever just changed into view
  const showStatus = () => requestAnimationFrame(() => statusRef.current?.scrollIntoView({ block: "nearest" }));

  const download = (href: string) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = "";
    a.click();
  };

  const toRoblox = async () => {
    setTaken("roblox");
    setError(null);
    showStatus();
    if (!roblox?.connected) return;
    if (!item.onRoblox) {
      setSeconds(0);
      setSending(true);
      try {
        await item.send();
        onChanged();
      } catch (e) {
        setError((e as Error).message);
        setSending(false);
        showStatus();
        return;
      }
      setSending(false);
    }
    download(item.url("rbxmx"));
    showStatus();
  };

  const files: { id: Exclude<TargetId, "roblox">; title: string; detail: string; href: string }[] = [
    { id: "hdr", title: "Blender, Unreal", detail: `Environment map for HDRI slots, ${size} · HDR`, href: item.url("hdr") },
    { id: "panorama", title: "Unity, Godot", detail: `360° panorama, ${size} · PNG`, href: item.url("panorama") },
    { id: "cube", title: "Cube map", detail: `Six ${item.facePx}×${item.facePx} face images, any engine · ZIP`, href: item.url("cube") },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={`${caps} text-mute`}>Export</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight">Where is it going?</h2>
      </div>
      {/* What the Roblox export is doing, above the choices so it can't end up out of sight. */}
      <div ref={statusRef} className="flex flex-col gap-3 empty:hidden" aria-live="polite">
        {taken === "roblox" && sending && (
          <div className={note}>
            <p className={`flex items-center gap-2 ${caps}`}>
              <Spinner />
              Uploading to Roblox · {seconds}s
            </p>
            <p className="mt-2">Sending the six images to your Roblox account. This usually takes under a minute; the Sky file downloads by itself when it&apos;s done.</p>
            <div className="mt-3 h-1 overflow-hidden bg-ink/20">
              <div className="slide h-full w-1/3 bg-ink" />
            </div>
          </div>
        )}
        {taken === "roblox" && error && !sending && (
          <Alert>
            <p className="font-semibold">Roblox didn&apos;t take the upload, so there is no Sky file yet.</p>
            <p className="mt-1">{error}</p>
            <p className="mt-2">
              <TextButton className="font-semibold" onClick={onOpenKeys}>Check the Roblox connection</TextButton>
              {" · "}
              <TextButton onClick={toRoblox}>Try again</TextButton>
            </p>
          </Alert>
        )}
      {taken === "roblox" && roblox && !roblox.connected && (
          <div className={note}>
          <p className={caps}>Connect Roblox once</p>
          <p className="mt-2">Roblox only shows images that live on Roblox, so a sky can&apos;t arrive as one file with the pictures inside. Connect your account and Skywright uploads the six images for you, then gives you a single Sky file.</p>
          <Button size="sm" tone="primary" className="mt-3" onClick={onOpenKeys}>
            Connect Roblox
          </Button>
          <p className="mt-3 text-mute">
            Rather do it by hand?{" "}
            <a href={item.url("roblox")} download className={link}>Download the six images</a>, each named for the Sky property it goes in.
          </p>
        </div>
      )}

        {taken === "roblox" && roblox?.connected && item.onRoblox && !sending && (
          <div className={note}>
          <p className={`flex items-center gap-2 ${caps}`}>
            <Icon.check />
            Sky.rbxmx downloaded · now, in Roblox Studio
          </p>
          <p className="mt-2">
            In the Explorer, right-click <strong className="font-semibold">Lighting</strong>, choose <strong className="font-semibold">Insert from File…</strong> and pick <span className="font-mono text-xs">Sky.rbxmx</span>.
          </p>
          <p className="mt-3 text-mute">It has to go into Lighting: a Sky dropped into the Workspace does nothing. Roblox reviews new images, so the sky can take a little while to appear.</p>
          <p className="mt-3 text-mute">
            <TextButton onClick={() => download(item.url("rbxmx"))}>Download Sky.rbxmx again</TextButton>
          </p>
        </div>
      )}

      </div>

      <ul className="border border-rule">
        <li>
          <button type="button" onClick={toRoblox} disabled={sending} className={`${row} bg-ink text-paper hover:bg-ink/85`}>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-bold leading-tight">Roblox</span>
              <span className="mt-0.5 block text-sm leading-snug text-paper/70">
                {sending ? "Uploading six images to your Roblox account…" : item.onRoblox ? "One Sky file, ready to insert · RBXMX" : "One Sky file to insert into Lighting · RBXMX"}
              </span>
            </span>
            {sending ? <Spinner /> : taken === "roblox" && item.onRoblox ? <Icon.check /> : <Icon.download />}
          </button>
        </li>
        {files.map((t) => (
          <li key={t.id} className="border-t border-rule">
            <a href={t.href} download onClick={() => setTaken(t.id)} className={`${row} hover:bg-ink hover:text-paper`}>
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-bold leading-tight">{t.title}</span>
                <span className="mt-0.5 block text-sm leading-snug text-mute group-hover:text-paper/70">{t.detail}</span>
              </span>
              {taken === t.id ? <Icon.check /> : <Icon.download />}
            </a>
          </li>
        ))}
      </ul>

      {taken === "hdr" && (
        <div className={note}>
          <p><strong className="font-semibold">Blender:</strong> World › Color › Environment Texture, then open this file.</p>
          <p className="mt-1"><strong className="font-semibold">Unreal:</strong> import it, then pick it as the cubemap of an HDRI Backdrop.</p>
          <p className="mt-3 text-mute">The colours are in linear light, as those slots expect. Brightness stops at white, though: this is a painted sky, so its sun won&apos;t cast hard shadows like a photographed HDRI.</p>
        </div>
      )}
      {taken === "panorama" && (
        <div className={note}>
          <p><strong className="font-semibold">Unity:</strong> make a material with the Skybox › Panoramic shader, give it this image, and set it under Lighting › Environment.</p>
          <p className="mt-1"><strong className="font-semibold">Godot:</strong> WorldEnvironment › Sky › New PanoramaSkyMaterial, and drop this in as the panorama.</p>
          {item.smallerJpg && (
            <p className="mt-3 text-mute">
              <a href={item.smallerJpg} download className={link}>Get a smaller JPG instead</a>
            </p>
          )}
        </div>
      )}
      {taken === "cube" && <p className={note}>Front, right, back, left, up and down in the usual cube-map layout. The README in the zip maps them to px/nx/py/ny/pz/nz.</p>}
    </div>
  );
}
