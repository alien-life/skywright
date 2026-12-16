"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { SHOWCASE } from "@/lib/showcase";
import type { AppInfo, JobDetail, JobSummary } from "@/lib/types";
import { api, fileUrl } from "./api";
import { Composer, type Draft } from "./Composer";
import { Gallery } from "./Gallery";
import { KeysDialog } from "./KeysDialog";
import { PanoViewer } from "./PanoViewer";
import { ShowcasePage } from "./ShowcasePage";
import { SkyboxPage } from "./SkyboxPage";
import { Alert, Button, caps, Icon, Logo } from "./ui";

const HERO_TURN = "skywright.hero-turn";
const isActive = (s: string) => s === "queued" || s === "running";

/**
 * What is open lives in the URL hash so it survives reloads and can be linked: a skybox's id,
 * "showcase" for the bundled skies, or "showcase/<id>" for one of them.
 */
const readHash = () => window.location.hash.slice(1) || null;
const SHOWCASE_HASH = "showcase";
function open(id: string | null) {
  // pushState, so the browser's back button returns from a skybox to the list
  history.pushState(null, "", id ? `#${id}` : location.pathname);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  window.scrollTo(0, 0);
}
function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  window.addEventListener("popstate", cb);
  return () => {
    window.removeEventListener("hashchange", cb);
    window.removeEventListener("popstate", cb);
  };
}

/** Poll `fn` every `ms` while `enabled`; the interval is cleared on unmount / change. */
function usePoll(fn: () => void, ms: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [fn, ms, enabled]);
}

/**
 * Two screens, one job each: the home screen is for describing a sky (and finding earlier ones),
 * a skybox's own screen is for looking at it and taking it somewhere.
 */
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const selected = useSyncExternalStore(subscribeHash, readHash, () => null);
  const [loaded, setJob] = useState<JobDetail | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const job = loaded?.id === selected ? loaded : null;
  // null: not in the showcase; "": its grid; otherwise the bundled sky that is open
  const showcaseId = selected === SHOWCASE_HASH ? "" : selected?.startsWith(`${SHOWCASE_HASH}/`) ? selected.slice(SHOWCASE_HASH.length + 1) : null;
  const [draft, setDraft] = useState<{ key: number; value: Draft } | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [keysVersion, setKeysVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // Which backdrop this visit gets. A plain random pick repeats itself one refresh in six, which
  // reads as "it never changes", so take turns instead: remember the last turn in the browser and
  // move on by one every time the page loads.
  const [heroTurn] = useState(() => {
    try {
      const last = Number(window.localStorage.getItem(HERO_TURN));
      // the very first visit starts at the top of the list: the showpiece
      return Number.isFinite(last) && window.localStorage.getItem(HERO_TURN) !== null ? last + 1 : 0;
    } catch {
      return 0; // no storage (or not in a browser): always the first
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(HERO_TURN, String(heroTurn));
    } catch {
      // private mode or storage disabled: nothing to remember
    }
  }, [heroTurn]);

  // A request can fail for a moment (the server restarting, the browser out of connections after
  // a burst of reloads). Neither failure is final: both are asked again until they answer.
  const [jobsFailed, setJobsFailed] = useState(false);
  const refreshInfo = useCallback(() => {
    api.info().then((i) => { setInfo(i); setBootError(null); }).catch((e) => setBootError((e as Error).message));
  }, []);

  const refreshJobs = useCallback(() => {
    api.jobs().then((j) => { setJobs(j); setJobsFailed(false); }).catch(() => setJobsFailed(true));
  }, []);

  const refreshJob = useCallback(() => {
    if (!selected || selected.startsWith(SHOWCASE_HASH)) return;
    api.job(selected).then(setJob).catch((e) => {
      if ((e as Error).message === "not found") setMissing(selected);
    });
  }, [selected]);

  useEffect(() => {
    refreshInfo();
    refreshJobs();
  }, [refreshInfo, refreshJobs]);

  useEffect(refreshJob, [refreshJob]);

  const anyActive = !!jobs?.some((j) => isActive(j.status));
  const jobActive = !!job && isActive(job.status);
  usePoll(refreshJobs, anyActive || !jobs ? 2000 : 10000);
  usePoll(refreshInfo, 3000, !info);
  usePoll(refreshJob, 1500, jobActive);
  usePoll(useCallback(() => setNow(Date.now()), []), 1000, jobActive || anyActive);

  // when the open skybox finishes, pull its final state once more
  useEffect(() => {
    const s = jobs?.find((j) => j.id === selected);
    if (s && job && s.status !== job.status) refreshJob();
  }, [jobs, selected, job, refreshJob]);

  const modelLabel = useCallback((id: string) => info?.models.find((m) => m.id === id)?.label ?? id, [info]);
  const goHome = () => open(null);

  // The home page's backdrop, a different one on every visit: your own skyboxes if you have
  // marked any for it, otherwise the ones that ship with the app.
  const hero = useMemo(() => {
    const own = (jobs ?? []).filter((j) => j.status === "completed" && j.featured);
    if (own.length) {
      const job = own[heroTurn % own.length];
      return { key: job.id, src: fileUrl(job.id, "equirect.jpg", job.rev), open: job.id };
    }
    // before the list has loaded we can't know whether you have your own: wait rather than flash a
    // bundled one. But if the list can't be had at all, a bundled sky beats a black page.
    if ((!jobs && !jobsFailed) || !SHOWCASE.length) return null;
    const sky = SHOWCASE[heroTurn % SHOWCASE.length];
    return { key: sky.id, src: sky.image, open: `${SHOWCASE_HASH}/${sky.id}` };
  }, [jobs, jobsFailed, heroTurn]);
  const openKeys = () => setKeysOpen(true);
  const keysNeedAttention = !!info && (info.keyProblems.length > 0 || !info.models.some((m) => m.available && m.provider !== "mock"));

  return (
    <div className="relative flex min-h-full flex-col">
      {/* Home and the showcase grid: the world you land in. A skybox's own page brings its own. */}
      {(!selected || showcaseId === "") && hero && (
        <div className="fixed inset-0 z-0">
          <PanoViewer key={hero.key} ambient src={hero.src} />
          {/* a light scrim so the headline reads over any sky; the glass panels do the rest */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25" />
        </div>
      )}

      <header className="glass sticky top-0 z-30 border-b border-rule">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-4 px-5 sm:gap-6 sm:px-8">
          <button type="button" onClick={goHome} className="flex items-center gap-2.5 text-sm font-bold uppercase tracking-[0.1em] sm:gap-3 sm:text-lg sm:tracking-[0.12em]">
            <Logo />
            Skywright
          </button>
          <nav className="ml-auto flex items-center gap-4 whitespace-nowrap sm:gap-5">
            <button type="button" onClick={() => open(SHOWCASE_HASH)} aria-current={showcaseId !== null ? "page" : undefined} className="text-sm font-semibold tracking-wide underline-offset-4 hover:underline aria-[current]:underline">
              Showcase
            </button>
            <button type="button" onClick={openKeys} className="flex items-center gap-2 text-sm font-semibold tracking-wide underline-offset-4 hover:underline">
              {keysNeedAttention && <span className="size-2 bg-alert" title={info?.keyProblems.length ? "A key was rejected" : "No API key yet"} />}
              API keys
            </button>
            {selected && (
              <Button size="sm" tone="primary" onClick={() => { setDraft(null); goHome(); }}>
                <Icon.plus />
                <span>
                  New<span className="hidden sm:inline"> skybox</span>
                </span>
              </Button>
            )}
          </nav>
        </div>
      </header>

      {bootError && (
        <div className="relative z-10 mx-auto w-full max-w-6xl px-5 pt-6 sm:px-8">
          <Alert className="glass-strong">Can&apos;t reach the server. {bootError}</Alert>
        </div>
      )}

      {showcaseId !== null ? (
        <ShowcasePage
          skyId={showcaseId}
          modelLabel={modelLabel}
          onOpen={(id) => open(id ? `${SHOWCASE_HASH}/${id}` : id === "" ? SHOWCASE_HASH : null)}
          onUsePrompt={(prompt) => { setDraft({ key: Date.now(), value: { prompt } }); goHome(); }}
          onOpenKeys={openKeys}
          keysVersion={keysVersion}
        />
      ) : selected ? (
        job && info ? (
          <SkyboxPage
            key={job.id}
            job={job}
            now={now}
            modelLabel={modelLabel}
            lookLabel={info.looks.find((l) => l.id === job.params.look && l.id !== "auto")?.label ?? null}
            onBack={goHome}
            onChanged={() => { refreshJob(); refreshJobs(); }}
            onDeleted={() => { goHome(); refreshJobs(); }}
            onOpen={(id) => { refreshJobs(); open(id); }}
            onEditPrompt={() => { setDraft({ key: Date.now(), value: { prompt: job.prompt, model: job.model, quality: job.quality, look: job.params.look } }); goHome(); }}
            onOpenKeys={openKeys}
            keysVersion={keysVersion}
          />
        ) : (
          <main className="grid min-h-64 flex-1 place-items-center text-mute">
            {missing === selected ? (
              <span className="flex flex-col items-center gap-4">
                This skybox doesn&apos;t exist any more.
                <Button onClick={goHome}>Back to your skyboxes</Button>
              </span>
            ) : (
              "Loading…"
            )}
          </main>
        )
      ) : (
        // pointer-events-none: anywhere that isn't a panel, a drag turns the world behind
        <main className="pointer-events-none relative z-10 flex-1 pb-24">
          <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
            {/* headline and prompt box sit together in the middle of the window, with the world all around them */}
            <section className="relative flex min-h-[calc(100svh-4rem)] flex-col items-center justify-center py-16 text-center">
              <h1 className="max-w-4xl text-balance text-5xl font-bold leading-[1.02] tracking-tight drop-shadow-[0_2px_24px_rgb(0_0_0/0.45)] sm:text-7xl">What sky do you want to stand under?</h1>
              <p className="mt-5 max-w-2xl text-balance text-lg leading-relaxed text-ink/90 drop-shadow-[0_1px_12px_rgb(0_0_0/0.5)]">Describe a place. You get a seamless 360° skybox, ready for Roblox, Unity or Unreal.</p>
              <div className="pointer-events-auto mt-10 w-full max-w-4xl text-left">
                {info ? (
                  <Composer key={draft?.key ?? 0} info={info} initial={draft?.value} onCreated={(id) => { setDraft(null); refreshJobs(); open(id); }} onOpenKeys={openKeys} />
                ) : (
                  !bootError && <div className="glass h-56 animate-pulse border border-rule" />
                )}
              </div>
              {hero && (
                <button
                  type="button"
                  // your own skybox or a bundled one: either has a page to stand in it and export it
                  onClick={() => open(hero.open)}
                  className={`glass pointer-events-auto absolute bottom-5 right-0 flex h-10 items-center gap-2 border border-rule px-4 transition-colors hover:bg-ink hover:text-paper ${caps}`}
                >
                  Stand in this one
                  <Icon.chevron />
                </button>
              )}
            </section>

            {jobs && jobs.length > 0 && (
              <section className="glass-strong pointer-events-auto mt-10 border border-rule p-5 sm:p-8">
                <div className="mb-6 flex items-baseline justify-between">
                  <h2 className="text-3xl font-bold tracking-tight">Your skyboxes</h2>
                  <span className={`${caps} text-mute`}>{jobs.length}</span>
                </div>
                <Gallery jobs={jobs} modelLabel={modelLabel} onSelect={open} now={now} />
              </section>
            )}
          </div>
        </main>
      )}

      <KeysDialog open={keysOpen} onClose={() => { setKeysOpen(false); setKeysVersion((v) => v + 1); }} onChanged={refreshInfo} />
    </div>
  );
}
