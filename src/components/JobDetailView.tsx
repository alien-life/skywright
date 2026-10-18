"use client";

import { useEffect, useRef, useState } from "react";
import { FACE_IDS, type FaceId } from "@/lib/sphere/geometry";
import type { JobDetail, StepDTO } from "@/lib/types";
import { api, fileUrl } from "./api";
import { PanoViewer } from "./PanoViewer";
import { ScenePlanPanel } from "./ScenePlanPanel";
import { Button, duration, KV, Panel, StatusDot } from "./ui";

type OutputTab = "360" | "equirect" | "net";

export function JobDetailView({ job, now, onChanged, onDeleted }: { job: JobDetail; now: number; onChanged: () => void; onDeleted: () => void }) {
  const [tab, setTab] = useState<OutputTab>("360");
  const [selFace, setSelFace] = useState<FaceId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const active = job.status === "queued" || job.status === "running";
  const done = job.status === "completed";

  const act = async (fn: () => Promise<unknown>, after = onChanged) => {
    setActionError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  const panoSrc = done ? fileUrl(job.id, "equirect.jpg", job.rev) : job.rev > 0 ? fileUrl(job.id, "preview.jpg", job.rev) : null;
  const stages = [...new Set(job.steps.map((s) => s.stage))].sort((a, b) => a - b);
  const step = job.steps.find((s) => s.face === selFace) ?? null;

  return (
    <div className="flex flex-col gap-3">
      <Panel
        title={`job ${job.id.slice(0, 8)}`}
        right={
          <div className="flex items-center gap-1.5">
            {active && <Button tone="danger" onClick={() => act(() => api.cancel(job.id))}>cancel</Button>}
            {(job.status === "failed" || job.status === "canceled") && <Button tone="primary" onClick={() => act(() => api.resume(job.id))}>resume</Button>}
            {!active && <Button tone="danger" onClick={() => confirm("Delete this job and its files?") && act(() => api.remove(job.id), onDeleted)}>delete</Button>}
          </div>
        }
      >
        <p className="mb-3 whitespace-pre-wrap text-sm leading-snug text-zinc-100">{job.prompt}</p>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs sm:grid-cols-3 xl:grid-cols-4">
          <KV k="status"><span className="inline-flex items-center gap-1.5"><StatusDot status={job.status} />{job.status}</span></KV>
          <KV k="mode">{job.mode}</KV>
          <KV k="model">{job.provider}/{job.model}</KV>
          <KV k="quality">{job.quality}</KV>
          <KV k="face">{job.params.facePx}px · m {job.params.margin} · band {job.params.blendBand}</KV>
          <KV k="out">{job.params.outWidth}×{job.params.outWidth / 2}</KV>
          <KV k="light">{job.params.light === "lock" && job.params.sun ? `lock az ${job.params.sun.azimuth}° el ${job.params.sun.elevation}°` : job.params.light}</KV>
          <KV k="plan">{job.params.planner ? `on${job.params.verify ? " + checks" : ""}` : "off"}</KV>
          <KV k="img tok">{job.inputTokens.toLocaleString()} in / {job.outputTokens.toLocaleString()} out</KV>
          <KV k="llm tok">{job.llmInputTokens.toLocaleString()} in / {job.llmOutputTokens.toLocaleString()} out</KV>
          <KV k="elapsed">{duration(job.startedAt, active ? null : job.finishedAt, now)}</KV>
        </dl>
        {job.error && <p className="mt-2 break-words font-mono text-xs text-red-400">{job.error}</p>}
        {actionError && <p className="mt-2 font-mono text-xs text-red-400">{actionError}</p>}
        {done && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            <span className="text-zinc-500">download</span>
            <a className="text-emerald-400 hover:underline" href={`${fileUrl(job.id, "equirect.png")}?download`}>equirect.png</a>
            <a className="text-emerald-400 hover:underline" href={`${fileUrl(job.id, "equirect.jpg")}?download`}>equirect.jpg</a>
            <span className="text-zinc-600">|</span>
            {FACE_IDS.map((f) => (
              <a key={f} className="text-zinc-300 hover:underline" href={`${fileUrl(job.id, `faces/${f}.png`)}?download`}>{f}</a>
            ))}
          </div>
        )}
      </Panel>

      <Panel
        title={done ? "output" : "preview (composite so far)"}
        right={
          <div className="flex gap-1 font-mono text-[11px]">
            {(["360", "equirect", "net"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`rounded px-1.5 py-0.5 ${tab === t ? "bg-zinc-700 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}>{t}</button>
            ))}
          </div>
        }
      >
        {tab === "360" && (
          <PanoViewer
            src={panoSrc}
            sun={job.params.light === "lock" ? job.params.sun : job.scene && job.scene.light.kind !== "none" ? job.scene.light : null}
            markers={job.scene?.elements ?? []}
          />
        )}
        {tab === "equirect" && (panoSrc ? <img src={panoSrc} alt="equirectangular" className="w-full rounded border border-zinc-800" /> : <Empty />)}
        {tab === "net" && (job.rev > 0 ? <img src={fileUrl(job.id, "net.jpg", job.rev)} alt="cube net" className="mx-auto w-full max-w-3xl rounded border border-zinc-800" /> : <Empty />)}
      </Panel>

      <ScenePlanPanel job={job} />

      <Panel title="pipeline" right={<span className="font-mono text-[11px] text-zinc-500">click a view to inspect its canvas</span>}>
        <div className="flex gap-2 overflow-x-auto">
          {stages.map((s) => (
            <div key={s} className="flex min-w-44 flex-1 flex-col gap-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-600">stage {s}{job.steps.filter((x) => x.stage === s).length > 1 ? " · parallel" : ""}</div>
              {job.steps.filter((x) => x.stage === s).map((st) => (
                <StepCard key={st.face} step={st} now={now} selected={selFace === st.face} onClick={() => setSelFace(selFace === st.face ? null : st.face)} />
              ))}
            </div>
          ))}
        </div>
        {step && <StepInspector jobId={job.id} step={step} />}
      </Panel>

      <EventLog job={job} />
    </div>
  );
}

function Empty() {
  return <div className="grid aspect-[2/1] place-items-center rounded border border-zinc-800 font-mono text-xs text-zinc-600">nothing rendered yet</div>;
}

function StepCard({ step, now, selected, onClick }: { step: StepDTO; now: number; selected: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`rounded border px-2 py-1.5 text-left font-mono text-[11px] leading-relaxed transition-colors ${selected ? "border-zinc-500 bg-zinc-800/60" : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"}`}
    >
      <div className="flex items-center gap-1.5">
        <StatusDot status={step.status} />
        <span className="text-zinc-100">{step.face}</span>
        <span className="ml-auto text-zinc-500">{step.status === "pending" ? "" : duration(step.startedAt, step.status === "running" ? null : step.finishedAt, now)}</span>
      </div>
      <div className="text-zinc-500">{step.width}×{step.height}{step.attempts > 1 ? ` · try ${step.attempts}` : ""}</div>
      <div className="truncate text-zinc-500">
        ctx {step.context == null ? "–" : step.context.length ? `${step.context.join(",")} ${((step.contextFraction ?? 0) * 100).toFixed(0)}%` : "none"}
      </div>
      {step.outputTokens != null && step.outputTokens > 0 && <div className="text-zinc-600">tok {step.inputTokens}/{step.outputTokens}</div>}
      {step.checks?.length ? <CheckBadge step={step} /> : null}
      {step.error && <div className="truncate text-red-400" title={step.error}>{step.error}</div>}
    </button>
  );
}

function CheckBadge({ step }: { step: StepDTO }) {
  const checks = step.checks ?? [];
  const last = checks.at(-1)!;
  const redo = checks.length > 1;
  if (last.violations.length) return <div className="truncate text-red-400" title={last.violations.join("; ")}>✗ check{redo ? " (after redo)" : ""}: {last.violations.length}</div>;
  return <div className="text-emerald-400">✓ check{redo ? <span className="text-amber-400"> · redo fixed</span> : ""}</div>;
}

/** Face region of the canvas, as CSS percentages. */
function faceBox(step: StepDTO) {
  const { a0, a1, b0, b1 } = step.bounds;
  return {
    left: `${((-1 - a0) / (a1 - a0)) * 100}%`,
    width: `${(2 / (a1 - a0)) * 100}%`,
    top: `${((b1 - 1) / (b1 - b0)) * 100}%`,
    height: `${(2 / (b1 - b0)) * 100}%`,
  };
}

function StepInspector({ jobId, step }: { jobId: string; step: StepDTO }) {
  const v = step.finishedAt ?? step.startedAt;
  const hasCanvas = !!step.context?.length;
  const tiles: { label: string; rel: string; show: boolean; checker?: boolean }[] = [
    { label: "input canvas (sent)", rel: `steps/${step.face}.input.png`, show: hasCanvas, checker: true },
    { label: "mask (transparent = generate)", rel: `steps/${step.face}.mask.png`, show: hasCanvas, checker: true },
    { label: "model output", rel: `steps/${step.face}.output.png`, show: step.status === "done" },
    { label: "rejected attempt (failed check)", rel: `steps/${step.face}.rejected.png`, show: (step.checks?.length ?? 0) > 1 },
  ];
  return (
    <div className="mt-3 border-t border-zinc-800 pt-3">
      <div className="mb-2 font-mono text-[11px] text-zinc-500">
        {step.face} · canvas {step.width}×{step.height} · bounds a[{step.bounds.a0.toFixed(2)}, {step.bounds.a1.toFixed(2)}] b[{step.bounds.b0.toFixed(2)}, {step.bounds.b1.toFixed(2)}] · dashed box = cube face
      </div>
      <div className="grid gap-2 md:grid-cols-3 xl:grid-cols-4">
        {tiles.filter((t) => t.show).map((t) => (
          <figure key={t.rel} className="flex flex-col gap-1">
            <div className={`relative overflow-hidden rounded border border-zinc-800 ${t.checker ? "checker" : "bg-zinc-950"}`}>
              <img src={fileUrl(jobId, t.rel, v)} alt={t.label} className="block w-full" />
              <div className="pointer-events-none absolute border border-dashed border-pink-500/80" style={faceBox(step)} />
            </div>
            <figcaption className="font-mono text-[10px] text-zinc-500">
              {t.label} ·{" "}
              <a href={`${fileUrl(jobId, t.rel)}?download`} className="text-zinc-400 hover:underline">png</a>
            </figcaption>
          </figure>
        ))}
        {!hasCanvas && step.status !== "done" && <p className="font-mono text-xs text-zinc-600">no canvas yet</p>}
      </div>
      {step.checks?.length ? (
        <div className="mt-2 flex flex-col gap-1 font-mono text-[11px]">
          {step.checks.map((c) => (
            <div key={c.attempt} className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1">
              <span className={c.violations.length ? "text-red-400" : "text-emerald-400"}>attempt {c.attempt}: {c.violations.length ? c.violations.join("; ") : "passed"}</span>
              <span className="text-zinc-500">
                {" "}· seen [{c.expectedVisible.join(", ") || "–"}]{c.expectedMissing.length ? ` · missing [${c.expectedMissing.join(", ")}]` : ""} · light discs {c.lightDiscs} ({c.lightExpected}) · {c.model}
              </span>
              {c.notes && <div className="font-sans text-xs text-zinc-400">{c.notes}</div>}
            </div>
          ))}
        </div>
      ) : null}
      {step.prompt && (
        <details className="mt-2" open>
          <summary className="cursor-pointer font-mono text-[11px] text-zinc-400">prompt sent</summary>
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-300">{step.prompt}</pre>
        </details>
      )}
      {step.revisedPrompt && (
        <details className="mt-2">
          <summary className="cursor-pointer font-mono text-[11px] text-zinc-400">revised prompt (from API)</summary>
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-300">{step.revisedPrompt}</pre>
        </details>
      )}
      {step.error && <p className="mt-2 break-words font-mono text-xs text-red-400">{step.error}</p>}
    </div>
  );
}

const LEVEL = { info: "text-zinc-400", warn: "text-amber-400", error: "text-red-400" } as const;

function EventLog({ job }: { job: JobDetail }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = job.events.at(-1)?.id;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  return (
    <Panel title="log">
      <div ref={ref} className="max-h-64 overflow-auto font-mono text-[11px] leading-relaxed">
        {job.events.map((e) => (
          <div key={e.id} className="flex gap-3">
            <span className="shrink-0 text-zinc-600">{e.ts.slice(11, 23)}</span>
            <span className={`break-words ${LEVEL[e.level]}`}>{e.message}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}
