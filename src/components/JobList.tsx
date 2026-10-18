"use client";

import type { JobSummary } from "@/lib/types";
import { fileUrl } from "./api";
import { ago, StatusDot } from "./ui";

export function JobList({ jobs, selected, onSelect, now }: { jobs: JobSummary[]; selected: string | null; onSelect: (id: string) => void; now: number }) {
  if (!jobs.length) return <p className="px-1 font-mono text-xs text-zinc-600">no jobs yet</p>;
  return (
    <ul className="flex flex-col">
      {jobs.map((j) => (
        <li key={j.id}>
          <button
            onClick={() => onSelect(j.id)}
            className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-zinc-800/50 ${selected === j.id ? "bg-zinc-800/70" : ""}`}
          >
            {j.rev > 0 ? (
              <img src={fileUrl(j.id, "preview.jpg", j.rev)} alt="" loading="lazy" className="mt-0.5 h-10 w-20 shrink-0 rounded-sm border border-zinc-800 object-cover" />
            ) : (
              <span className="mt-0.5 h-10 w-20 shrink-0 rounded-sm border border-dashed border-zinc-800" />
            )}
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-xs leading-snug text-zinc-200">{j.prompt}</span>
              <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                <StatusDot status={j.status} />
                {j.id.slice(0, 8)} · {j.mode} · {j.provider} · {j.quality} · {ago(j.createdAt, now)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
