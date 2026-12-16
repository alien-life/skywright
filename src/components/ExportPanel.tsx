"use client";

import { useEffect, useRef, useState } from "react";
import type { JobDetail, RobloxStatus } from "@/lib/types";
import { api, exportUrl, fileUrl } from "./api";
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
export function ExportPanel({ job, onOpenKeys, onChanged, keysVersion }: { job: JobDetail; onOpenKeys: () => void; onChanged: () => void; keysVersion: number }) {
  const [taken, setTaken] = useState<TargetId | null>(null);
  const [roblox, setRoblox] = useState<RobloxStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const statusRef = useRef<HTMLDivElement>(null);
  const size = `${job.params.outWidth}×${job.params.outWidth / 2}`;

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
    if (!job.onRoblox) {
      setSeconds(0);
      setSending(true);
      try {
        await api.sendToRoblox(job.id);
        onChanged();
      } catch (e) {
        setError((e as Error).message);
        setSending(false);
        showStatus();
        return;
      }
      setSending(false);
    }
    download(exportUrl(job.id, "rbxmx"));
    showStatus();
  };

  const files: { id: Exclude<TargetId, "roblox">; title: string; detail: string; href: string }[] = [
    { id: "hdr", title: "Blender, Unreal", detail: `Environment map for HDRI slots, ${size} · HDR`, href: exportUrl(job.id, "hdr") },
    { id: "panorama", title: "Unity, Godot", detail: `360° panorama, ${size} · PNG`, href: `${fileUrl(job.id, "equirect.png")}?download` },
    { id: "cube", title: "Cube map", detail: `Six ${job.params.facePx}×${job.params.facePx} face images, any engine · ZIP`, href: exportUrl(job.id, "cube") },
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
            <a href={exportUrl(job.id, "roblox")} download className={link}>Download the six images</a>, each named for the Sky property it goes in.
          </p>
        </div>
      )}

        {taken === "roblox" && roblox?.connected && job.onRoblox && !sending && (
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
            <TextButton onClick={() => download(exportUrl(job.id, "rbxmx"))}>Download Sky.rbxmx again</TextButton>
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
                {sending ? "Uploading six images to your Roblox account…" : job.onRoblox ? "One Sky file, ready to insert · RBXMX" : "One Sky file to insert into Lighting · RBXMX"}
              </span>
            </span>
            {sending ? <Spinner /> : taken === "roblox" && job.onRoblox ? <Icon.check /> : <Icon.download />}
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
          <p className="mt-3 text-mute">
            <a href={`${fileUrl(job.id, "equirect.jpg")}?download`} download className={link}>Get a smaller JPG instead</a>
          </p>
        </div>
      )}
      {taken === "cube" && <p className={note}>Front, right, back, left, up and down in the usual cube-map layout. The README in the zip maps them to px/nx/py/ny/pz/nz.</p>}
    </div>
  );
}
