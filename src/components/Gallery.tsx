"use client";

import type { JobStatus, JobSummary } from "@/lib/types";
import { fileUrl } from "./api";
import { ago, caps, Spinner } from "./ui";

const BADGE: Partial<Record<JobStatus, { text: string; cls: string }>> = {
  queued: { text: "Waiting", cls: "bg-paper/80 text-ink" },
  running: { text: "Painting", cls: "bg-ink text-paper" },
  failed: { text: "Didn't finish", cls: "bg-alert text-paper" },
  canceled: { text: "Stopped", cls: "bg-paper/80 text-ink" },
};

/** Earlier skyboxes as a ruled grid of tiles: the pictures do the talking. */
export function Gallery({ jobs, modelLabel, onSelect, now }: { jobs: JobSummary[]; modelLabel: (id: string) => string; onSelect: (id: string) => void; now: number }) {
  if (!jobs.length) return null;
  return (
    <ul className="grid pl-px pt-px sm:grid-cols-2 lg:grid-cols-3">
      {jobs.map((j) => {
        const badge = BADGE[j.status];
        return (
          <li key={j.id} className="-ml-px -mt-px border border-rule">
            <button type="button" onClick={() => onSelect(j.id)} className="group block size-full text-left">
              <span className="relative block aspect-[2/1] overflow-hidden bg-wash">
                {j.rev > 0 && <img src={fileUrl(j.id, "preview.jpg", j.rev)} alt="" loading="lazy" className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-105" />}
                {badge && (
                  <span className={`absolute left-0 top-0 flex items-center gap-1.5 px-2.5 py-1.5 ${caps} ${badge.cls}`}>
                    {j.status === "running" && <Spinner className="size-2.5 border-[1.5px]" />}
                    {badge.text}
                  </span>
                )}
              </span>
              <span className="block border-t border-rule px-4 py-3.5 transition-colors group-hover:bg-ink group-hover:text-paper">
                <span className="line-clamp-2 leading-snug">{j.prompt}</span>
                <span className="mt-1.5 block truncate text-sm text-mute group-hover:text-paper/70">
                  {ago(j.createdAt, now)} · {modelLabel(j.model)}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
