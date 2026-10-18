"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { AppInfo, JobDetail, JobSummary } from "@/lib/types";
import { api } from "./api";
import { JobDetailView } from "./JobDetailView";
import { JobList } from "./JobList";
import { NewJobForm } from "./NewJobForm";
import { Panel } from "./ui";

const isActive = (s: string) => s === "queued" || s === "running";

/** The selected job lives in the URL hash so it survives reloads and can be linked. */
function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
const readHash = () => window.location.hash.slice(1) || null;
function selectJob(id: string | null) {
  history.replaceState(null, "", id ? `#${id}` : location.pathname);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Poll `fn` every `ms` while `enabled`; the interval is cleared on unmount / change. */
function usePoll(fn: () => void, ms: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [fn, ms, enabled]);
}

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const selected = useSyncExternalStore(subscribeHash, readHash, () => null);
  const [loaded, setJob] = useState<JobDetail | null>(null);
  const job = loaded?.id === selected ? loaded : null;
  const [now, setNow] = useState(() => Date.now());

  const refreshJobs = useCallback(() => {
    api.jobs().then(setJobs).catch(() => {});
  }, []);

  const refreshJob = useCallback(() => {
    if (!selected) return;
    api.job(selected).then(setJob).catch(() => setJob(null));
  }, [selected]);

  useEffect(() => {
    api.info().then(setInfo).catch((e) => setBootError((e as Error).message));
    refreshJobs();
  }, [refreshJobs]);

  useEffect(refreshJob, [refreshJob]);

  const anyActive = jobs.some((j) => isActive(j.status));
  const jobActive = !!job && isActive(job.status);
  usePoll(refreshJobs, anyActive ? 2000 : 10000);
  usePoll(refreshJob, 1500, jobActive);
  usePoll(useCallback(() => setNow(Date.now()), []), 1000, jobActive || anyActive);

  // when the selected job finishes, pull the final state once more
  useEffect(() => {
    const s = jobs.find((j) => j.id === selected);
    if (s && job && s.status !== job.status) refreshJob();
  }, [jobs, selected, job, refreshJob]);

  const openai = info?.providers.find((p) => p.id === "openai");

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-2">
        <span className="font-mono text-sm font-semibold tracking-tight text-zinc-100">skyboxgen</span>
        <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">prompt → 6 coherent cube faces → equirect</span>
        <span className="ml-auto flex items-center gap-2 font-mono text-[11px]">
          {openai && (
            <span className={openai.available ? "text-emerald-400" : "text-amber-500"}>
              openai: {openai.available ? openai.model : "unavailable"}
            </span>
          )}
          {bootError && <span className="text-red-400">api: {bootError}</span>}
        </span>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex w-full shrink-0 flex-col gap-3 border-zinc-800 p-3 lg:h-full lg:w-[23rem] lg:overflow-y-auto lg:border-r">
          <Panel title="new skybox">
            {info ? <NewJobForm info={info} onCreated={(id) => { selectJob(id); refreshJobs(); }} /> : <p className="font-mono text-xs text-zinc-600">loading…</p>}
          </Panel>
          <Panel title={`jobs (${jobs.length})`} className="min-h-0">
            <JobList jobs={jobs} selected={selected} onSelect={selectJob} now={now} />
          </Panel>
        </aside>

        <main className="min-w-0 flex-1 p-3 lg:overflow-y-auto">
          {job ? (
            <JobDetailView
              job={job}
              now={now}
              onChanged={() => { refreshJob(); refreshJobs(); }}
              onDeleted={() => { selectJob(null); refreshJobs(); }}
            />
          ) : (
            <div className="grid h-full min-h-64 place-items-center font-mono text-xs text-zinc-600">
              {selected ? "loading job…" : "select a job or generate a new skybox"}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
