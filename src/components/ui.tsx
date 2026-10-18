import type { ReactNode } from "react";
import type { JobStatus, StepStatus } from "@/lib/types";

const DOT: Record<JobStatus | StepStatus, string> = {
  queued: "bg-zinc-500",
  pending: "bg-zinc-600",
  running: "bg-amber-400 animate-pulse",
  done: "bg-emerald-400",
  completed: "bg-emerald-400",
  failed: "bg-red-500",
  canceled: "bg-zinc-500",
};

export function StatusDot({ status }: { status: JobStatus | StepStatus }) {
  return <span className={`inline-block size-2 shrink-0 rounded-full ${DOT[status]}`} title={status} />;
}

export function Panel({ title, right, children, className = "" }: { title: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded border border-zinc-800 bg-zinc-900/40 ${className}`}>
      <header className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-1.5">
        <h2 className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">{title}</h2>
        {right}
      </header>
      <div className="p-3">{children}</div>
    </section>
  );
}

export function Button({ children, tone = "default", className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "default" | "primary" | "danger" }) {
  const tones = {
    default: "border-zinc-700 bg-zinc-800/60 hover:bg-zinc-700/60 text-zinc-200",
    primary: "border-emerald-700 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200",
    danger: "border-red-900 bg-red-950/40 hover:bg-red-900/40 text-red-300",
  };
  return (
    <button
      {...rest}
      className={`rounded border px-2.5 py-1 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

export function KV({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 text-zinc-500">{k}</dt>
      <dd className="truncate text-zinc-200">{children}</dd>
    </div>
  );
}

export const fieldCls =
  "w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-200 outline-none focus:border-zinc-600";

export function duration(from: string | null, to: string | null, now = Date.now()): string {
  if (!from) return "–";
  const ms = (to ? Date.parse(to) : now) - Date.parse(from);
  if (ms < 0) return "–";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}s`;
}

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
