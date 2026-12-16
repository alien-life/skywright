"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FaceId } from "@/lib/sphere/geometry";
import type { JobDetail, JobStatus, StepDTO, StepStatus } from "@/lib/types";
import { fileUrl } from "./api";
import { ScenePlanPanel } from "./ScenePlanPanel";
import { duration, Icon } from "./ui";

/**
 * Everything about how a skybox was made: settings, the scene plan, each view's canvas, mask,
 * prompt and checks, and the event log. Closed by default; nobody needs it to make or export a
 * skybox, but it is how a bad seam or a duplicated landmark gets diagnosed.
 */
export function DevDetails({ job, now }: { job: JobDetail; now: number }) {
  const [open, setOpen] = useState(false);
  const [selFace, setSelFace] = useState<FaceId | null>(null);
  const active = job.status === "queued" || job.status === "running";
  const stages = [...new Set(job.steps.map((s) => s.stage))].sort((a, b) => a - b);
  const step = job.steps.find((s) => s.face === selFace) ?? null;

  return (
    <section id="how-made" className="glass-strong pointer-events-auto mb-16 mt-6 scroll-mt-20 border border-rule p-5 sm:p-6">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 text-lg font-bold underline-offset-4 hover:underline">
        <Icon.chevron className={`transition-transform ${open ? "rotate-90" : ""}`} />
        How this was made
        <span className="hidden text-sm font-normal text-mute sm:inline">Settings, scene plan, each view&apos;s prompt, log</span>
      </button>

      {open && (
        <div className="rise mt-6 flex flex-col gap-6">
          <Section title="Settings">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-xs sm:grid-cols-3 xl:grid-cols-4">
              <KV k="status"><span className="inline-flex items-center gap-1.5"><StatusDot status={job.status} />{job.status}</span></KV>
              <KV k="id">{job.id.slice(0, 8)}</KV>
              <KV k="model">{job.provider}/{job.model}</KV>
              <KV k="quality">{job.quality}</KV>
              <KV k="order">{job.mode}</KV>
              <KV k="face">{job.params.facePx}px · overlap {job.params.margin} · blend {job.params.blendBand}</KV>
              <KV k="panorama">{job.params.outWidth}×{job.params.outWidth / 2}</KV>
              <KV k="light">{job.params.light === "lock" && job.params.sun ? `placed az ${job.params.sun.azimuth}° el ${job.params.sun.elevation}°` : job.params.light}</KV>
              <KV k="look">{job.params.look}</KV>
              <KV k="plan">{job.params.planner ? `on${job.params.verify ? " + checks" : ""}` : "off"}</KV>
              <KV k="image tokens">{job.inputTokens.toLocaleString()} in / {job.outputTokens.toLocaleString()} out</KV>
              <KV k="text tokens">{job.llmInputTokens.toLocaleString()} in / {job.llmOutputTokens.toLocaleString()} out</KV>
              <KV k="elapsed">{duration(job.startedAt, active ? null : job.finishedAt, now)}</KV>
            </dl>
          </Section>

          {job.scene && (
            <Section title={`Scene plan · ${job.scene.planner ?? "planner"}`}>
              <ScenePlanPanel job={job} />
            </Section>
          )}

          <Section title="Views" hint="Select a view to see what was sent and what came back">
            <div className="flex gap-2 overflow-x-auto">
              {stages.map((s) => (
                <div key={s} className="flex min-w-44 flex-1 flex-col gap-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-mute">round {s + 1}{job.steps.filter((x) => x.stage === s).length > 1 ? " · in parallel" : ""}</div>
                  {job.steps.filter((x) => x.stage === s).map((st) => (
                    <StepCard key={st.face} step={st} now={now} selected={selFace === st.face} onClick={() => setSelFace(selFace === st.face ? null : st.face)} />
                  ))}
                </div>
              ))}
            </div>
            {step && <StepInspector jobId={job.id} step={step} />}
          </Section>

          <EventLog job={job} />
        </div>
      )}
    </section>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border border-rule">
      <header className="flex items-baseline justify-between gap-3 border-b border-rule px-4 py-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em]">{title}</h3>
        {hint && <span className="text-sm text-mute">{hint}</span>}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

const DOT: Record<JobStatus | StepStatus, string> = {
  queued: "border border-ink",
  pending: "border border-faint",
  running: "bg-ink animate-pulse",
  done: "bg-ink",
  completed: "bg-ink",
  failed: "bg-alert",
  canceled: "border border-ink",
};

function StatusDot({ status }: { status: JobStatus | StepStatus }) {
  return <span className={`inline-block size-2 shrink-0 ${DOT[status]}`} title={status} />;
}

function KV({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 text-mute">{k}</dt>
      <dd className="truncate text-ink">{children}</dd>
    </div>
  );
}

function StepCard({ step, now, selected, onClick }: { step: StepDTO; now: number; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`border px-3 py-2.5 text-left font-mono text-[11px] leading-relaxed transition-colors ${selected ? "border-ink bg-wash" : "border-rule hover:border-ink"}`}
    >
      <div className="flex items-center gap-1.5">
        <StatusDot status={step.status} />
        <span className="text-ink">{step.face}</span>
        <span className="ml-auto text-mute">{step.status === "pending" ? "" : duration(step.startedAt, step.status === "running" ? null : step.finishedAt, now)}</span>
      </div>
      <div className="text-mute">{step.width}×{step.height}{step.attempts > 1 ? ` · try ${step.attempts}` : ""}</div>
      <div className="truncate text-mute">
        context {step.context == null ? "–" : step.context.length ? `${step.context.join(",")} ${((step.contextFraction ?? 0) * 100).toFixed(0)}%` : "none"}
      </div>
      {step.outputTokens != null && step.outputTokens > 0 && <div className="text-mute">tokens {step.inputTokens}/{step.outputTokens}</div>}
      {step.checks?.length ? <CheckBadge step={step} /> : null}
      {step.error && <div className="truncate text-alert" title={step.error}>{step.error}</div>}
    </button>
  );
}

function CheckBadge({ step }: { step: StepDTO }) {
  const checks = step.checks ?? [];
  const last = checks.at(-1)!;
  const redo = checks.length > 1;
  if (last.violations.length) return <div className="truncate text-alert" title={last.violations.join("; ")}>✗ check{redo ? " (after redo)" : ""}: {last.violations.length}</div>;
  return <div className="text-ink">✓ check{redo ? <span> · redo fixed it</span> : ""}</div>;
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

const pre = "mt-2 max-h-72 overflow-auto whitespace-pre-wrap bg-wash p-4 font-mono text-xs leading-relaxed";

function StepInspector({ jobId, step }: { jobId: string; step: StepDTO }) {
  const v = step.finishedAt ?? step.startedAt;
  const hasCanvas = !!step.context?.length;
  const tiles: { label: string; rel: string; show: boolean; checker?: boolean }[] = [
    { label: "canvas sent", rel: `steps/${step.face}.input.png`, show: hasCanvas, checker: true },
    { label: "mask (transparent = paint)", rel: `steps/${step.face}.mask.png`, show: hasCanvas, checker: true },
    { label: "model output", rel: `steps/${step.face}.output.png`, show: step.status === "done" },
    { label: "rejected attempt (failed its check)", rel: `steps/${step.face}.rejected.png`, show: (step.checks?.length ?? 0) > 1 },
  ];
  return (
    <div className="mt-5 border-t border-rule pt-5">
      <div className="mb-2 font-mono text-[11px] text-mute">
        {step.face} · canvas {step.width}×{step.height} · bounds a[{step.bounds.a0.toFixed(2)}, {step.bounds.a1.toFixed(2)}] b[{step.bounds.b0.toFixed(2)}, {step.bounds.b1.toFixed(2)}] · dashed box = the cube face
      </div>
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
        {tiles.filter((t) => t.show).map((t) => (
          <figure key={t.rel} className="flex flex-col gap-1.5">
            <div className={`relative overflow-hidden border border-rule ${t.checker ? "checker" : "bg-wash"}`}>
              <img src={fileUrl(jobId, t.rel, v)} alt={t.label} className="block w-full" />
              <div className="pointer-events-none absolute border border-dashed border-alert" style={faceBox(step)} />
            </div>
            <figcaption className="font-mono text-[10px] text-mute">
              {t.label} ·{" "}
              <a href={`${fileUrl(jobId, t.rel)}?download`} className="text-ink underline-offset-2 hover:underline">png</a>
            </figcaption>
          </figure>
        ))}
        {!hasCanvas && step.status !== "done" && <p className="font-mono text-xs text-mute">no canvas yet</p>}
      </div>
      {step.checks?.length ? (
        <div className="mt-3 flex flex-col gap-1.5 font-mono text-[11px]">
          {step.checks.map((c) => (
            <div key={c.attempt} className="bg-wash px-3 py-2">
              <span className={c.violations.length ? "text-alert" : "text-ink"}>attempt {c.attempt}: {c.violations.length ? c.violations.join("; ") : "passed"}</span>
              <span className="text-mute">
                {" "}· seen [{c.expectedVisible.join(", ") || "–"}]{c.expectedMissing.length ? ` · missing [${c.expectedMissing.join(", ")}]` : ""} · light discs {c.lightDiscs} ({c.lightExpected}){c.horizon != null ? ` · horizon ${c.horizon}%` : ""} · {c.model}
              </span>
              {c.notes && <div className="font-sans text-xs text-mute">{c.notes}</div>}
            </div>
          ))}
        </div>
      ) : null}
      {step.prompt && (
        <details className="mt-3" open>
          <summary className="cursor-pointer text-sm underline-offset-4 hover:underline">Prompt sent</summary>
          <pre className={pre}>{step.prompt}</pre>
        </details>
      )}
      {step.revisedPrompt && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm underline-offset-4 hover:underline">Prompt as rewritten by the API</summary>
          <pre className={pre}>{step.revisedPrompt}</pre>
        </details>
      )}
      {step.error && <p className="mt-3 break-words font-mono text-xs text-alert">{step.error}</p>}
    </div>
  );
}

const LEVEL = { info: "", warn: "font-semibold", error: "font-semibold text-alert" } as const;

function EventLog({ job }: { job: JobDetail }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = job.events.at(-1)?.id;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  return (
    <Section title="Log">
      <div ref={ref} className="max-h-64 overflow-auto font-mono text-[11px] leading-relaxed">
        {job.events.map((e) => (
          <div key={e.id} className="flex gap-3">
            <span className="shrink-0 text-mute">{e.ts.slice(11, 23)}</span>
            <span className={`break-words ${LEVEL[e.level]}`}>{e.message}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}
