"use client";

import { useState } from "react";
import type { JobDetail } from "@/lib/types";
import { exportUrl, fileUrl } from "./api";
import { caps, Icon } from "./ui";

type TargetId = "roblox" | "panorama" | "cube";

/**
 * Exports are offered by where the skybox is going, not by file format: the person knows which
 * engine they use, and each choice hands over exactly what that engine wants.
 */
export function ExportPanel({ job }: { job: JobDetail }) {
  const [taken, setTaken] = useState<TargetId | null>(null);
  const targets: { id: TargetId; title: string; detail: string; href: string }[] = [
    { id: "roblox", title: "Roblox", detail: "Six images named for the Sky object, with a setup script · ZIP", href: exportUrl(job.id, "roblox") },
    { id: "panorama", title: "Unity, Unreal, Blender, Godot", detail: `One 360° panorama, ${job.params.outWidth}×${job.params.outWidth / 2} · PNG`, href: `${fileUrl(job.id, "equirect.png")}?download` },
    { id: "cube", title: "Cube map", detail: `Six ${job.params.facePx}×${job.params.facePx} face images · ZIP`, href: exportUrl(job.id, "cube") },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={`${caps} text-mute`}>Export</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight">Where is it going?</h2>
      </div>
      <ul className="border border-rule">
        {targets.map((t, i) => (
          <li key={t.id} className={i ? "border-t border-rule" : ""}>
            <a
              href={t.href}
              download
              onClick={() => setTaken(t.id)}
              className={`group flex items-center gap-4 px-4 py-4 transition-colors ${i === 0 ? "bg-ink text-paper hover:bg-ink/85" : "hover:bg-ink hover:text-paper"}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-bold leading-tight">{t.title}</span>
                <span className={`mt-0.5 block text-sm leading-snug ${i === 0 ? "text-paper/70" : "text-mute group-hover:text-paper/70"}`}>{t.detail}</span>
              </span>
              {taken === t.id ? <Icon.check /> : <Icon.download />}
            </a>
          </li>
        ))}
      </ul>

      {taken === "roblox" && (
        <div className="rise bg-wash px-4 py-4 text-sm leading-relaxed">
          <p className={caps}>Next, in Roblox Studio</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Unzip, then import the six images in <strong className="font-semibold">View › Asset Manager</strong>.</li>
            <li>Copy each image&apos;s asset ID into <span className="font-mono text-xs">ApplySkybox.luau</span>.</li>
            <li>Paste the script into the <strong className="font-semibold">Command Bar</strong> and press Enter.</li>
          </ol>
          <p className="mt-3 text-mute">The images are already rotated and named for Roblox. The README in the zip has the details.</p>
        </div>
      )}
      {taken === "panorama" && (
        <p className="rise bg-wash px-4 py-4 text-sm leading-relaxed">
          This is an equirectangular (lat-long) image. Use it wherever your engine takes a panoramic sky texture.{" "}
          <a href={`${fileUrl(job.id, "equirect.jpg")}?download`} download className="underline decoration-1 underline-offset-4 hover:decoration-2">Get a smaller JPG instead</a>
        </p>
      )}
      {taken === "cube" && (
        <p className="rise bg-wash px-4 py-4 text-sm leading-relaxed">
          Front, right, back, left, up and down in the usual cube-map layout. The README in the zip maps them to px/nx/py/ny/pz/nz.
        </p>
      )}
    </div>
  );
}
