"use client";

import { useMemo, useState } from "react";
import { buildPlan, PIPELINE_MODES, stageCount, type PipelineMode } from "@/lib/sphere/plans";
import type { AppInfo, Moderation, Quality, SunSpec } from "@/lib/types";
import { api } from "./api";
import { SunField } from "./SunPicker";
import { Alert, caps, fieldCls, Icon, Segmented, Select, Spinner, TextButton } from "./ui";

/** What "make another like this" hands back to the composer. */
export interface Draft {
  prompt: string;
  model?: string;
  quality?: Quality;
  look?: string;
}

const EXAMPLES: { label: string; prompt: string }[] = [
  { label: "Golden-hour alps", prompt: "A quiet alpine valley at golden hour, low clouds drifting between pine-covered ridges, snow on the far peaks, photoreal" },
  { label: "Neon city night", prompt: "Rooftop view over a rain-slick neon city at night, towers fading into haze, a full moon behind thin clouds, cinematic" },
  { label: "Alien desert", prompt: "Red alien desert at dusk with wind-carved rock arches, two pale moons rising, dust in the air, painterly sci-fi concept art" },
  { label: "Stormy sea", prompt: "Open ocean under a breaking storm, shafts of light through dark clouds, heavy swell to the horizon, photoreal" },
  { label: "Cartoon island", prompt: "Bright cartoon tropical island seen from the beach, puffy stylised clouds, turquoise water, simple low-poly shapes" },
];

const QUALITY = [
  { value: "low", label: "Draft" },
  { value: "medium", label: "Standard" },
  { value: "high", label: "High" },
] as const;
type SimpleQuality = (typeof QUALITY)[number]["value"];

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className={`${caps} text-mute`}>
        {label}
        {hint && <span className="font-normal normal-case tracking-normal text-faint"> · {hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Composer({ info, initial, onCreated, onOpenKeys }: { info: AppInfo; initial?: Draft | null; onCreated: (id: string) => void; onOpenKeys: () => void }) {
  const d = info.defaults;
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [picked, setPicked] = useState<string | null>(initial?.model ?? null);
  const [quality, setQuality] = useState<SimpleQuality>(() => (QUALITY.some((q) => q.value === initial?.quality) ? (initial!.quality as SimpleQuality) : "high"));
  const [look, setLook] = useState(initial?.look ?? d.look);
  const [placeSun, setPlaceSun] = useState(false);
  const [sun, setSun] = useState<SunSpec>(d.sun ?? { azimuth: 35, elevation: 15 });
  const [advanced, setAdvanced] = useState(false);
  const [mode, setMode] = useState<PipelineMode>(d.mode);
  const [facePx, setFacePx] = useState(d.facePx);
  const [margin, setMargin] = useState(d.margin);
  const [blendBand, setBlendBand] = useState(d.blendBand);
  const [outWidth, setOutWidth] = useState(d.outWidth);
  const [moderation, setModeration] = useState<Moderation>(d.moderation);
  const [planner, setPlanner] = useState(d.planner);
  const [verify, setVerify] = useState(d.verify);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // until someone picks, follow the default (it changes when a key is added); a pick that can't run falls back to it
  const wanted = info.models.find((m) => m.id === picked);
  const model = wanted?.available ? wanted : (info.models.find((m) => m.id === info.defaultModel) ?? info.models[0]);
  const hasQuality = QUALITY.every((q) => model.qualities.includes(q.value));
  const noRealModel = !info.models.some((m) => m.available && m.provider !== "mock");
  const canPlan = model.provider === "mock" || info.planning;

  const plan = useMemo(() => {
    try {
      const plans = buildPlan(mode, { facePx, margin });
      return { calls: plans.length, stages: stageCount(plans), mp: plans.reduce((s, p) => s + p.width * p.height, 0) / 1e6, error: null };
    } catch (e) {
      return { calls: 0, stages: 0, mp: 0, error: (e as Error).message };
    }
  }, [mode, facePx, margin]);

  const ready = prompt.trim().length >= 3 && model.available && !plan.error;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.create({
        prompt,
        model: model.id,
        mode,
        quality: hasQuality ? quality : undefined,
        params: {
          facePx, margin, blendBand: Math.min(blendBand, margin), outWidth, moderation,
          light: placeSun ? "lock" : planner && canPlan ? "auto" : "off",
          sun: placeSun ? sun : null,
          planner, verify, look,
        },
      });
      onCreated(id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {noRealModel && (
        <Alert className="glass-strong">
          {info.keyProblems.length ? `${info.keyProblems.map((p) => (p === "openai" ? "OpenAI" : "Google")).join(" and ")} rejected the API key on file` : "No image model is connected yet"}, so for now this paints a test
          grid instead of your prompt.{" "}
          <TextButton className="font-semibold" onClick={onOpenKeys}>
            {info.keyProblems.length ? "Update the API key" : "Add an API key"}
          </TextButton>
        </Alert>
      )}

      <form onSubmit={submit} className="glass border border-rule">
        <label htmlFor="prompt" className="sr-only">Describe your sky</label>
        <textarea
          id="prompt"
          autoFocus
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
          rows={3}
          maxLength={4000}
          placeholder="A quiet alpine valley at golden hour, low clouds drifting between pine-covered ridges…"
          className="block max-h-80 min-h-32 w-full resize-none bg-transparent px-6 pb-4 pt-6 text-2xl leading-snug outline-none [field-sizing:content] placeholder:text-faint"
        />

        <div className="flex flex-wrap items-end gap-x-8 gap-y-5 border-t border-rule px-6 py-5">
          <Field label="Look">
            <Select value={look} onChange={(e) => setLook(e.target.value)} className="w-44 max-w-full">
              {info.looks.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </Select>
          </Field>
          <Field label="Model">
            <Select value={model.id} onChange={(e) => setPicked(e.target.value)} className="w-64 max-w-full">
              {info.models.map((m) => (
                <option key={m.id} value={m.id} disabled={!m.available}>
                  {m.label}{m.available ? "" : m.note?.includes("rejected") ? " (key rejected)" : " (needs a key)"}
                </option>
              ))}
            </Select>
          </Field>
          {hasQuality && (
            <div className="flex flex-col gap-2">
              <span className={`${caps} text-mute`}>Quality</span>
              <Segmented label="Quality" options={QUALITY} value={quality} onChange={setQuality} />
            </div>
          )}
          <div className="flex flex-col gap-2">
            <span className={`${caps} text-mute`}>Sun</span>
            <Segmented label="Sun" options={[{ value: "auto", label: "Automatic" }, { value: "place", label: "Place it" }] as const} value={placeSun ? "place" : "auto"} onChange={(v) => setPlaceSun(v === "place")} />
          </div>
        </div>

        {placeSun && (
          <div className="border-t border-rule px-6 py-5">
            <div className="max-w-2xl">
            <SunField sun={sun} onChange={setSun} />
            </div>
          </div>
        )}

        {advanced && (
          <div className="border-t border-rule px-6 py-5">
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
              <Field label="Face size" hint="pixels">
                <Select value={facePx} onChange={(e) => setFacePx(Number(e.target.value))}>
                  {info.facePxOptions.map((v) => <option key={v}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Panorama width" hint="pixels">
                <Select value={outWidth} onChange={(e) => setOutWidth(Number(e.target.value))}>
                  {info.outWidthOptions.map((v) => <option key={v}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Paint order">
                <Select value={mode} onChange={(e) => setMode(e.target.value as PipelineMode)}>
                  {Object.entries(PIPELINE_MODES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </Select>
              </Field>
              <Field label="Overlap" hint="0.25–1">
                <input type="number" min={0.25} max={1} step={0.05} value={margin} onChange={(e) => setMargin(Number(e.target.value))} className={fieldCls} />
              </Field>
              <Field label="Blend width" hint="≤ overlap">
                <input type="number" min={0.05} max={margin} step={0.05} value={blendBand} onChange={(e) => setBlendBand(Number(e.target.value))} className={fieldCls} />
              </Field>
              <Field label="Safety filter">
                <Select value={moderation} onChange={(e) => setModeration(e.target.value as Moderation)}>
                  <option value="auto">Standard</option>
                  <option value="low">Relaxed</option>
                </Select>
              </Field>
            </div>
            <div className="mt-5 flex flex-col gap-2 text-sm">
              <label className={`flex items-center gap-2.5 ${canPlan ? "" : "text-faint"}`}>
                <input type="checkbox" checked={planner && canPlan} disabled={!canPlan} onChange={(e) => setPlanner(e.target.checked)} className="size-4 rounded-none accent-ink" />
                Plan the scene first, so each landmark is painted once
              </label>
              <label className={`flex items-center gap-2.5 ${canPlan && planner && model.provider !== "mock" ? "" : "text-faint"}`}>
                <input type="checkbox" checked={verify && planner && canPlan && model.provider !== "mock"} disabled={!canPlan || !planner || model.provider === "mock"} onChange={(e) => setVerify(e.target.checked)} className="size-4 rounded-none accent-ink" />
                Check each view against the plan and repaint it once if it&apos;s wrong
              </label>
              {!canPlan && <p className="text-mute">Planning and checking need a working OpenAI or Google key.</p>}
            </div>
            <p className={`mt-5 font-mono text-xs leading-relaxed ${plan.error ? "text-alert" : "text-mute"}`}>
              {plan.error ?? `${PIPELINE_MODES[mode].summary} ${plan.calls} images in ${plan.stages} rounds, ${plan.mp.toFixed(1)} MP.`}
            </p>
          </div>
        )}

        <div className="flex items-stretch border-t border-rule">
          <p className="hidden min-w-0 flex-1 items-center px-6 text-sm text-mute sm:flex">{model.blurb}</p>
          <button
            type="submit"
            disabled={!ready || busy}
            title={ready ? "Ctrl + Enter" : "Describe your sky first"}
            className="flex h-16 flex-1 items-center justify-center gap-3 bg-ink px-10 text-sm font-semibold uppercase tracking-[0.14em] text-paper transition-opacity hover:opacity-85 disabled:pointer-events-none disabled:bg-wash disabled:text-faint sm:flex-none"
          >
            {busy && <Spinner />}
            {busy ? "Starting…" : "Generate skybox"}
          </button>
        </div>
      </form>

      {error && <Alert className="glass-strong">{error}</Alert>}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm drop-shadow-[0_1px_8px_rgb(0_0_0/0.6)]">
        <span className={`${caps} text-mute`}>Try</span>
        {EXAMPLES.map((ex) => (
          <TextButton key={ex.label} onClick={() => { setPrompt(ex.prompt); document.getElementById("prompt")?.focus(); }}>
            {ex.label}
          </TextButton>
        ))}
        <button type="button" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced} className={`ml-auto flex items-center gap-1.5 ${caps} text-mute hover:text-ink`}>
          Advanced
          <Icon.chevron className={`transition-transform ${advanced ? "-rotate-90" : "rotate-90"}`} />
        </button>
      </div>
    </div>
  );
}
