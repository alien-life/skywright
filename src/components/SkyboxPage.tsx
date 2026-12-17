"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { FACE_IDS } from "@/lib/sphere/geometry";
import type { JobDetail, SunSpec } from "@/lib/types";
import { api, exportUrl, fileUrl } from "./api";
import { DevDetails } from "./DevDetails";
import { ExportPanel, useDismiss, type Exportable } from "./ExportPanel";
import { PanoViewer } from "./PanoViewer";
import { ProgressBar } from "./ProgressPanel";
import { ago, Alert, Button, caps, CopyButton, duration, Icon, Segmented, Spinner, TextButton } from "./ui";

type View = "360" | "flat" | "cube";
const VIEWS = [
  { value: "360", label: "Look around" },
  { value: "flat", label: "Panorama" },
  { value: "cube", label: "Unfolded" },
] as const;
const NO_MARKERS: SunSpec[] = [];
const QUALITY: Record<string, string> = { low: "Draft", medium: "Standard", high: "High" };

/** Say what went wrong in terms of what to do about it; the raw message stays one click away. */
function explain(error: string | null): { text: string; fix?: "keys" } {
  const e = (error ?? "").toLowerCase();
  if (e.includes("401") || e.includes("api key") || e.includes("api_key") || e.includes("unauthorized") || e.includes("expired")) {
    // name whose key it was: with two providers, "the API key" sends people to the wrong one
    const who = e.includes("openai") ? "OpenAI" : e.includes("google") ? "Google" : "The image service";
    const key = who === "The image service" ? "the API key" : `the ${who} API key`;
    return { text: `${who} rejected ${key}${e.includes("expired") ? " because it has expired" : ""}. Add a working ${who === "The image service" ? "" : `${who} `}key, or pick a model from another provider, then try again.`, fix: "keys" };
  }
  if (e.includes("moderation") || e.includes("safety") || e.includes("content_policy")) return { text: "The image service's safety filter refused one of the views, three times in a row. It is often a false alarm: Try again keeps the finished views and may get through. If it keeps happening, reword the prompt." };
  if (e.includes("429") || e.includes("quota") || e.includes("rate limit") || e.includes("billing")) return { text: "The image service is rate-limiting this account or it is out of credit. Wait a little, then try again." };
  if (e.includes("restart")) return { text: "The server restarted while this was painting." };
  if (e.includes("fetch failed") || e.includes("econn") || e.includes("connection error")) return { text: "Couldn't reach the image service. Check the connection, then try again." };
  if (e.includes("timeout") || e.includes("timed out")) return { text: "The image service didn't answer in time." };
  return { text: "Something went wrong while painting." };
}

export function SkyboxPage({
  job,
  now,
  modelLabel,
  lookLabel,
  onBack,
  onChanged,
  onDeleted,
  onOpen,
  onEditPrompt,
  onOpenKeys,
  keysVersion,
}: {
  job: JobDetail;
  now: number;
  modelLabel: (id: string) => string;
  lookLabel: string | null;
  onBack: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  onOpen: (id: string) => void;
  onEditPrompt: () => void;
  onOpenKeys: () => void;
  /** changes whenever the keys dialog closes, so anything showing connection state re-reads it */
  keysVersion: number;
}) {
  const [view, setView] = useState<View>("360");
  const [fullPrompt, setFullPrompt] = useState(false);
  const [details, setDetails] = useState(false);
  const [exporting, setExporting] = useState(false);
  const dockRef = useRef<HTMLElement>(null);

  // the export choices close on Escape or a click anywhere outside the bar
  useDismiss(exporting, dockRef, useCallback(() => setExporting(false), []));
  const exportable = useMemo<Exportable>(
    () => ({
      onRoblox: job.onRoblox,
      width: job.params.outWidth,
      facePx: job.params.facePx,
      // the panorama is already a file of the job's: no need to build it
      url: (target) => (target === "panorama" ? `${fileUrl(job.id, "equirect.png")}?download` : exportUrl(job.id, target)),
      smallerJpg: `${fileUrl(job.id, "equirect.jpg")}?download`,
      send: () => api.sendToRoblox(job.id),
    }),
    [job.id, job.onRoblox, job.params.outWidth, job.params.facePx],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const active = job.status === "queued" || job.status === "running";
  const done = job.status === "completed";
  const stopped = job.status === "failed" || job.status === "canceled";
  const painted = job.steps.filter((s) => s.status === "done").length;
  const problem = explain(job.error);

  const act = async (name: string, fn: () => Promise<unknown>, after: () => void = onChanged) => {
    setActionError(null);
    setBusy(name);
    try {
      await fn();
      after();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const again = () =>
    act("again", async () => {
      const { id } = await api.create({ prompt: job.prompt, model: job.model, mode: job.mode, quality: job.quality, params: job.params });
      onOpen(id);
    }, () => {});

  const panoSrc = done ? fileUrl(job.id, "equirect.jpg", job.rev) : job.rev > 0 ? fileUrl(job.id, "live.jpg", job.rev) : null;
  const light = job.params.light === "lock" ? job.params.sun : job.scene && job.scene.light.kind !== "none" ? job.scene.light : null;
  const empty = "Nothing to show in this view yet";

  // Until it is finished, the viewer shows the skybox under construction: walls with no picture
  // yet are drawn as a room. A wall counts as painted once its whole round is in the preview.
  const wallKey = done ? "" : FACE_IDS.map((f) => {
    const step = job.steps.find((x) => x.face === f);
    if (!step) return 0;
    const roundDone = job.steps.filter((x) => x.stage === step.stage).every((x) => x.status === "done");
    return step.status === "done" && roundDone && job.rev > 0 ? 2 : step.status === "running" ? 1 : 0;
  }).join("");
  const building = useMemo(() => (wallKey ? { states: [...wallKey].map(Number), live: active } : null), [wallKey, active]);

  const failed = job.status === "failed";
  const needsKey = failed && problem.fix === "keys";
  const eyebrow = active
    ? job.status === "queued" ? "Waiting to start" : `Painting your sky · ${duration(job.startedAt, null, now)}`
    : done ? "Ready" : failed ? "Didn't finish" : `Stopped · ${painted} of ${job.steps.length} views painted`;

  return (
    <>
      {/* The skybox is the page: it fills the window, and everything else floats on it as glass. */}
      <div className="fixed inset-0 z-0 bg-paper">
        {view === "360" && <PanoViewer src={panoSrc} sun={light} markers={job.scene?.elements ?? NO_MARKERS} empty={empty} building={building} wheelZoom />}
        {view === "flat" && (panoSrc ? <img src={panoSrc} alt="The skybox as a flat 360° panorama" className="size-full object-contain pb-4 pt-20" /> : <Empty text={empty} />)}
        {view === "cube" && (job.rev > 0 ? <img src={fileUrl(job.id, "net.jpg", job.rev)} alt="The six cube faces, unfolded" className="size-full object-contain pb-4 pt-20" /> : <Empty text={empty} />)}
      </div>

      {/* pointer-events-none: a drag anywhere that isn't a control reaches the viewer underneath */}
      <main className="rise pointer-events-none relative z-10 flex-1">
        <div className="mx-auto max-w-[1500px] px-5 sm:px-8">
          <div className="flex min-h-[calc(100svh-4rem)] flex-col justify-between gap-5 pb-14 pt-5">
            <div className="pointer-events-auto flex flex-wrap items-center gap-3 self-start">
              <button type="button" onClick={onBack} className={`glass flex h-10 items-center gap-1.5 border border-rule px-3.5 transition-colors hover:bg-ink hover:text-paper ${caps}`}>
                <Icon.back />
                All skyboxes
              </button>
              <Segmented label="View" inverse options={VIEWS} value={view} onChange={setView} />
            </div>

            {/*
              One bar, bottom middle, and nothing at the sides: the world stays open all the way
              round. It says what this is, how far along it is, and offers the one next step on
              its right: Stop while painting, Export once there is something to take away.
            */}
            <section ref={dockRef} className="glass-strong pointer-events-auto relative mx-auto w-full max-w-4xl border border-rule">
              {done && exporting && (
                <div className="glass-strong absolute bottom-full right-0 mb-2 max-h-[70svh] w-full overflow-y-auto border border-rule p-5 sm:w-[24rem]">
                  <ExportPanel item={exportable} onOpenKeys={onOpenKeys} onChanged={onChanged} keysVersion={keysVersion} />
                </div>
              )}

              <div className="px-5 pb-3 pt-4">
                <div className="flex items-baseline justify-between gap-4">
                  <p className={`${caps} ${failed ? "text-alert" : "text-mute"}`}>{eyebrow}</p>
                  <p className="truncate text-xs text-mute">
                    {lookLabel && `${lookLabel} look · `}
                    {modelLabel(job.model)}
                    {job.quality !== "auto" && ` · ${QUALITY[job.quality] ?? job.quality}`}
                    {done && job.startedAt ? ` · painted in ${duration(job.startedAt, job.finishedAt)}` : ` · ${ago(job.createdAt, now)}`}
                  </p>
                </div>
                {failed && <p className="mt-2 leading-relaxed">{problem.text}</p>}
                {job.status === "queued" && <p className="mt-2 text-sm text-mute">Another skybox is still painting. This one starts as soon as it&apos;s done.</p>}
                <p className={`mt-2 whitespace-pre-wrap leading-snug ${failed ? "text-sm text-mute" : "font-medium"} ${fullPrompt ? "max-h-44 overflow-y-auto" : "line-clamp-2"}`}>{job.prompt}</p>
                {failed && details && job.error && <p className="mt-2 break-words bg-wash p-3 font-mono text-xs leading-relaxed text-mute">{job.error}</p>}
                {active && (
                  <div className="mt-4">
                    <ProgressBar job={job} now={now} />
                  </div>
                )}
                {actionError && <Alert className="mt-3">{actionError}</Alert>}
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule px-5 py-3 text-sm text-mute">
                <CopyButton text={job.prompt} label="Copy prompt" />
                {job.prompt.length > 150 && (
                  <TextButton aria-expanded={fullPrompt} onClick={() => setFullPrompt(!fullPrompt)}>
                    {fullPrompt ? "Show less" : "Whole prompt"}
                  </TextButton>
                )}
                {!active && (
                  <>
                    <TextButton onClick={again} disabled={busy === "again"} title="Paint the same prompt again; every run comes out different">
                      Generate again
                    </TextButton>
                    <TextButton onClick={onEditPrompt} title="Go back to the prompt with this text filled in">
                      Edit prompt
                    </TextButton>
                  </>
                )}
                {done && job.provider !== "mock" && (
                  <TextButton aria-pressed={job.featured} disabled={busy === "feature"} onClick={() => act("feature", () => api.feature(job.id, !job.featured))} title="Use this skybox as one of the worlds behind the home page">
                    {job.featured ? "On the home page ✓" : "Show on home page"}
                  </TextButton>
                )}
                {failed && job.error && (
                  <TextButton aria-expanded={details} onClick={() => setDetails(!details)}>
                    Technical details
                  </TextButton>
                )}
                {/* the wheel zooms the sky now, so offer the way down the page explicitly */}
                <TextButton onClick={() => document.getElementById("how-made")?.scrollIntoView({ behavior: "smooth" })}>Details</TextButton>
                {!active && (
                  <TextButton className="text-alert" disabled={busy === "delete"} onClick={() => confirm("Delete this skybox and its files? This can't be undone.") && act("delete", () => api.remove(job.id), onDeleted)}>
                    Delete
                  </TextButton>
                )}

                <div className="ml-auto flex items-center gap-2 text-ink">
                  {active && (
                    <Button size="sm" onClick={() => act("cancel", () => api.cancel(job.id))} disabled={busy === "cancel"}>
                      Stop
                    </Button>
                  )}
                  {needsKey && (
                    <Button size="sm" tone="primary" onClick={onOpenKeys}>
                      Update API key
                    </Button>
                  )}
                  {stopped && (
                    <Button size="sm" tone={needsKey ? "secondary" : "primary"} onClick={() => act("resume", () => api.resume(job.id))} disabled={busy === "resume"} title={painted > 0 ? "Finished views are kept; this only paints what's missing" : undefined}>
                      {busy === "resume" && <Spinner />}
                      {failed ? "Try again" : "Carry on"}
                    </Button>
                  )}
                  {done && (
                    <Button size="sm" tone="primary" aria-expanded={exporting} onClick={() => setExporting(!exporting)}>
                      <Icon.download />
                      Export
                    </Button>
                  )}
                </div>
              </div>
            </section>
          </div>

          <DevDetails job={job} now={now} />
        </div>
      </main>
    </>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="grid size-full place-items-center px-6 text-center text-faint">{text}</div>;
}
