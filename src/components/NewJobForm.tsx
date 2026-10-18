"use client";

import { useMemo, useState } from "react";
import { buildPlan, PIPELINE_MODES, stageCount, type PipelineMode } from "@/lib/sphere/plans";
import type { AppInfo, LightMode, Moderation, ProviderId, Quality, SunSpec } from "@/lib/types";
import { api } from "./api";
import { LightPicker } from "./SunPicker";
import { Button, fieldCls } from "./ui";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-mono text-[11px] text-zinc-500">
        {label}
        {hint && <span className="ml-1 text-zinc-600">· {hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function NewJobForm({ info, onCreated }: { info: AppInfo; onCreated: (id: string) => void }) {
  const d = info.defaults;
  const [prompt, setPrompt] = useState("");
  const [provider, setProvider] = useState<ProviderId>(info.defaultProvider);
  const [mode, setMode] = useState<PipelineMode>(d.mode);
  const [quality, setQuality] = useState<Quality>(d.quality);
  const [facePx, setFacePx] = useState(d.facePx);
  const [margin, setMargin] = useState(d.margin);
  const [blendBand, setBlendBand] = useState(d.blendBand);
  const [outWidth, setOutWidth] = useState(d.outWidth);
  const [moderation, setModeration] = useState<Moderation>(d.moderation);
  const [sun, setSun] = useState<SunSpec>(d.sun ?? { azimuth: 35, elevation: 15 });
  const [light, setLight] = useState<LightMode>(d.light);
  const [planner, setPlanner] = useState(d.planner);
  const [verify, setVerify] = useState(d.verify);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plan = useMemo(() => {
    try {
      const plans = buildPlan(mode, { facePx, margin });
      const mp = plans.reduce((s, p) => s + p.width * p.height, 0) / 1e6;
      return { plans, mp, stages: stageCount(plans), error: null };
    } catch (e) {
      return { plans: [], mp: 0, stages: 0, error: (e as Error).message };
    }
  }, [mode, facePx, margin]);

  const qualities = provider === "openai" ? info.qualities : info.qualities.filter((q) => ["low", "medium", "high", "auto"].includes(q));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.create({ prompt, mode, provider, quality, params: {
          facePx, margin, blendBand: Math.min(blendBand, margin), outWidth, moderation,
          light: light === "auto" && !planner ? "off" : light, sun: light === "lock" ? sun : null,
          planner, verify: verify && provider === "openai",
        },
      });
      onCreated(id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5">
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
        }}
        rows={4}
        placeholder="e.g. alpine valley at golden hour, low clouds drifting between pine-covered ridges, photoreal"
        className={`${fieldCls} resize-y font-sans text-sm leading-snug`}
      />
      <Field label="provider">
        <select
          value={provider}
          onChange={(e) => {
            const next = e.target.value as ProviderId;
            setProvider(next);
            if (next === "mock" && !["low", "medium", "high", "auto"].includes(quality)) setQuality("high");
          }}
          className={fieldCls}
        >
          {info.providers.map((p) => (
            <option key={p.id} value={p.id} disabled={!p.available}>
              {p.id} · {p.available ? p.model : "unavailable"}
            </option>
          ))}
        </select>
      </Field>
      {info.providers.filter((p) => !p.available && p.note).map((p) => (
        <p key={p.id} className="font-mono text-[11px] text-amber-500/80">{p.id}: {p.note}</p>
      ))}
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <Field label="pipeline">
          <select value={mode} onChange={(e) => setMode(e.target.value as PipelineMode)} className={fieldCls}>
            {Object.entries(PIPELINE_MODES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="quality">
          <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)} className={fieldCls}>
            {qualities.map((q) => <option key={q}>{q}</option>)}
          </select>
        </Field>
      </div>
      <p className="text-xs leading-snug text-zinc-500">{PIPELINE_MODES[mode].summary}</p>

      <div className="flex flex-col gap-1 rounded border border-zinc-800 px-2 py-1.5 font-mono text-[11px] text-zinc-400">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={planner} onChange={(e) => { setPlanner(e.target.checked); if (!e.target.checked && light === "auto") setLight("off"); }} className="accent-emerald-500" />
          plan scene first
          <span className="ml-auto text-zinc-600">{provider === "openai" ? info.plannerModel : "mock plan"}</span>
        </label>
        <label className={`flex items-center gap-2 ${provider !== "openai" || !planner ? "opacity-40" : ""}`}>
          <input type="checkbox" checked={verify && provider === "openai" && planner} disabled={provider !== "openai" || !planner} onChange={(e) => setVerify(e.target.checked)} className="accent-emerald-500" />
          check each view, redo once on violations
          <span className="ml-auto text-zinc-600">{info.verifyModel}</span>
        </label>
        <p className="font-sans leading-snug text-zinc-600">The planner places every subject at one azimuth/elevation; each view is told what to draw where and what not to draw (already painted elsewhere).</p>
      </div>

      <div className="rounded border border-zinc-800 px-2 py-1.5">
        <LightPicker mode={light} sun={sun} planner={planner} onChange={(m, s) => { setLight(m); setSun(s); }} />
      </div>

      <details className="rounded border border-zinc-800 px-2 py-1.5">
        <summary className="cursor-pointer font-mono text-[11px] text-zinc-400">advanced</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="face px">
            <select value={facePx} onChange={(e) => setFacePx(Number(e.target.value))} className={fieldCls}>
              {info.facePxOptions.map((v) => <option key={v}>{v}</option>)}
            </select>
          </Field>
          <Field label="equirect width">
            <select value={outWidth} onChange={(e) => setOutWidth(Number(e.target.value))} className={fieldCls}>
              {info.outWidthOptions.map((v) => <option key={v}>{v}</option>)}
            </select>
          </Field>
          <Field label="context margin" hint="tangent units">
            <input type="number" min={0.25} max={1} step={0.05} value={margin} onChange={(e) => setMargin(Number(e.target.value))} className={fieldCls} />
          </Field>
          <Field label="blend band" hint="≤ margin">
            <input type="number" min={0.05} max={margin} step={0.05} value={blendBand} onChange={(e) => setBlendBand(Number(e.target.value))} className={fieldCls} />
          </Field>
          <Field label="moderation">
            <select value={moderation} onChange={(e) => setModeration(e.target.value as Moderation)} className={fieldCls}>
              <option>auto</option>
              <option>low</option>
            </select>
          </Field>
        </div>
      </details>

      <div className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-zinc-500">
        {plan.error ? (
          <span className="text-red-400">{plan.error}</span>
        ) : (
          <>
            <div className="text-zinc-400">
              {plan.plans.length} calls · {plan.stages} stages · {plan.mp.toFixed(1)} MP generated
            </div>
            {Array.from({ length: plan.stages }, (_, s) => (
              <div key={s}>
                s{s}: {plan.plans.filter((p) => p.stage === s).map((p) => `${p.face} ${p.width}×${p.height}`).join(" · ")}
              </div>
            ))}
          </>
        )}
      </div>

      {error && <p className="font-mono text-xs text-red-400">{error}</p>}
      <Button type="submit" tone="primary" disabled={busy || prompt.trim().length < 3 || !!plan.error} className="py-1.5">
        {busy ? "submitting…" : "generate  ⌘↵"}
      </Button>
    </form>
  );
}
