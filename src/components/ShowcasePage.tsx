"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ShowcaseSky } from "@/lib/showcase";
import { SHOWCASE } from "@/lib/showcase";
import { api, showcaseExportUrl } from "./api";
import { ExportPanel, useDismiss, type Exportable } from "./ExportPanel";
import { PanoViewer } from "./PanoViewer";
import { Button, caps, CopyButton, Icon, TextButton } from "./ui";

/** The bundled images are all this size (see src/lib/showcase.ts). */
const WIDTH = 4096;

/**
 * The skies that ship with the app, as a place of their own: a grid to pick from, and for each a
 * page like a painted skybox's, where it can be looked around, exported, or mined for its prompt.
 */
export function ShowcasePage({
  skyId,
  modelLabel,
  onOpen,
  onUsePrompt,
  onOpenKeys,
  keysVersion,
}: {
  /** the open sky, or "" for the grid */
  skyId: string;
  modelLabel: (id: string) => string;
  onOpen: (skyId: string | null) => void;
  onUsePrompt: (prompt: string) => void;
  onOpenKeys: () => void;
  keysVersion: number;
}) {
  const sky = SHOWCASE.find((s) => s.id === skyId);
  if (sky) return <ShowcaseSkyPage key={sky.id} sky={sky} modelLabel={modelLabel} onBack={() => onOpen("")} onUsePrompt={onUsePrompt} onOpenKeys={onOpenKeys} keysVersion={keysVersion} />;
  return (
    // pointer-events-none: a drag anywhere that isn't the panel turns the world behind
    <main className="pointer-events-none relative z-10 flex-1 pb-24">
      <div className="mx-auto w-full max-w-6xl px-5 pt-8 sm:px-8 sm:pt-12">
        <section className="glass-strong rise pointer-events-auto border border-rule p-5 sm:p-8">
          <div className="mb-6">
            <div className="flex items-baseline justify-between">
              <h1 className="text-3xl font-bold tracking-tight">Showcase</h1>
              <span className={`${caps} text-mute`}>{SHOWCASE.length}</span>
            </div>
            <p className="mt-2 max-w-2xl leading-relaxed text-mute">Skies that come with Skywright. Open one to stand in it, export it for your engine, or take its prompt as a starting point.</p>
          </div>
          <ul className="grid pl-px pt-px sm:grid-cols-2 lg:grid-cols-3">
            {SHOWCASE.map((s) => (
              <li key={s.id} className="-ml-px -mt-px border border-rule">
                <button type="button" onClick={() => onOpen(s.id)} className="group block size-full text-left">
                  <span className="relative block aspect-[2/1] overflow-hidden bg-wash">
                    <img src={s.thumb} alt="" loading="lazy" className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-105" />
                  </span>
                  <span className="block border-t border-rule px-4 py-3.5 transition-colors group-hover:bg-ink group-hover:text-paper">
                    <span className="line-clamp-2 leading-snug">{s.prompt}</span>
                    <span className="mt-1.5 block truncate text-sm text-mute group-hover:text-paper/70">{modelLabel(s.model)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}

function ShowcaseSkyPage({
  sky,
  modelLabel,
  onBack,
  onUsePrompt,
  onOpenKeys,
  keysVersion,
}: {
  sky: ShowcaseSky;
  modelLabel: (id: string) => string;
  onBack: () => void;
  onUsePrompt: (prompt: string) => void;
  onOpenKeys: () => void;
  keysVersion: number;
}) {
  const [fullPrompt, setFullPrompt] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [onRoblox, setOnRoblox] = useState(false);
  const dockRef = useRef<HTMLElement>(null);
  useDismiss(exporting, dockRef, useCallback(() => setExporting(false), []));

  // whether this sky is already on Roblox is the one thing only the server knows
  const refresh = useCallback(() => {
    api.showcase().then((all) => setOnRoblox(!!all.find((s) => s.id === sky.id)?.onRoblox)).catch(() => {});
  }, [sky.id]);
  useEffect(refresh, [refresh]);

  const exportable = useMemo<Exportable>(
    () => ({
      onRoblox,
      width: WIDTH,
      facePx: WIDTH / 4,
      url: (target) => showcaseExportUrl(sky.id, target),
      send: () => api.sendShowcaseToRoblox(sky.id),
    }),
    [sky.id, onRoblox],
  );

  return (
    <>
      <div className="fixed inset-0 z-0 bg-paper">
        <PanoViewer src={sky.image} wheelZoom />
      </div>

      <main className="rise pointer-events-none relative z-10 flex-1">
        <div className="mx-auto max-w-[1500px] px-5 sm:px-8">
          <div className="flex min-h-[calc(100svh-4rem)] flex-col justify-between gap-5 pb-14 pt-5">
            <div className="pointer-events-auto self-start">
              <button type="button" onClick={onBack} className={`glass flex h-10 items-center gap-1.5 border border-rule px-3.5 transition-colors hover:bg-ink hover:text-paper ${caps}`}>
                <Icon.back />
                Showcase
              </button>
            </div>

            {/* the same bar a painted skybox has, bottom middle, with Export on its right */}
            <section ref={dockRef} className="glass-strong pointer-events-auto relative mx-auto w-full max-w-4xl border border-rule">
              {exporting && (
                <div className="glass-strong absolute bottom-full right-0 mb-2 max-h-[70svh] w-full overflow-y-auto border border-rule p-5 sm:w-[24rem]">
                  <ExportPanel item={exportable} onOpenKeys={onOpenKeys} onChanged={refresh} keysVersion={keysVersion} />
                </div>
              )}

              <div className="px-5 pb-3 pt-4">
                <div className="flex items-baseline justify-between gap-4">
                  <p className={`${caps} text-mute`}>From the showcase</p>
                  <p className="truncate text-xs text-mute">{modelLabel(sky.model)}</p>
                </div>
                <p className={`mt-2 whitespace-pre-wrap font-medium leading-snug ${fullPrompt ? "max-h-44 overflow-y-auto" : "line-clamp-2"}`}>{sky.prompt}</p>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule px-5 py-3 text-sm text-mute">
                <CopyButton text={sky.prompt} label="Copy prompt" />
                {sky.prompt.length > 150 && (
                  <TextButton aria-expanded={fullPrompt} onClick={() => setFullPrompt(!fullPrompt)}>
                    {fullPrompt ? "Show less" : "Whole prompt"}
                  </TextButton>
                )}
                <TextButton onClick={() => onUsePrompt(sky.prompt)} title="Start a new skybox from this prompt">
                  Use this prompt
                </TextButton>
                <div className="ml-auto flex items-center gap-2 text-ink">
                  <Button size="sm" tone="primary" aria-expanded={exporting} onClick={() => setExporting(!exporting)}>
                    <Icon.download />
                    Export
                  </Button>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
