"use client";

import { useState } from "react";
import type { JobDetail } from "@/lib/types";

/** How much of one step to count while it is still running: rises quickly, then levels off short of done. */
const partway = (startedAt: string | null, now: number, typicalSeconds: number) =>
  startedAt ? 0.9 * (1 - Math.exp(-Math.max(0, now - Date.parse(startedAt)) / 1000 / typicalSeconds)) : 0;

/**
 * How far along a job is, 0..1. Planning and stitching are short, each view is long, so views
 * weigh double. A running step earns part of its share as time passes, which keeps the bar
 * moving between the moments something actually finishes.
 */
function progress(job: JobDetail, now: number): number {
  if (job.status === "completed") return 1;
  const running = job.status === "running";
  const VIEW = 2;
  let total = job.steps.length * VIEW + 1; // + stitching
  let got = 0;
  if (job.params.planner) {
    total += 1;
    got += job.scene ? 1 : running ? partway(job.startedAt, now, 8) : 0;
  }
  for (const s of job.steps) got += s.status === "done" ? VIEW : s.status === "running" ? VIEW * partway(s.startedAt, now, 35) : 0;
  if (running && job.steps.every((s) => s.status === "done")) {
    const last = Math.max(...job.steps.map((s) => (s.finishedAt ? Date.parse(s.finishedAt) : 0)));
    got += partway(new Date(last).toISOString(), now, 6);
  }
  return Math.min(0.99, got / total);
}

/**
 * One bar that fills up. Which of the six views is being painted is the pipeline's business; the
 * person waiting wants to know how far along it is, and the walls filling in around them show the rest.
 */
export function ProgressBar({ job, now }: { job: JobDetail; now: number }) {
  const pct = Math.round(progress(job, now) * 100);
  // never run backwards: a view that is repainted restarts its own clock
  const [peak, setPeak] = useState(pct);
  if (pct > peak) setPeak(pct);
  const shown = Math.max(pct, peak);
  return (
    <div className="flex items-center gap-4">
      <div className="h-1.5 flex-1 bg-ink/20" role="progressbar" aria-label="Painting progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown}>
        <div className="h-full bg-ink transition-[width] duration-1000 ease-linear" style={{ width: `${shown}%` }} />
      </div>
      <span className="w-10 text-right text-sm font-semibold tabular-nums">{shown}%</span>
    </div>
  );
}
