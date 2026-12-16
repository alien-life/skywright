import { keyProblem } from "../keys";
import { DEFAULT_SUN, type SunSpec } from "../lighting";
import { LOOK_IDS, LOOKS } from "../looks";
import { defaultModel, findModel, listModels, modelProblem, modelQualities, planningAvailable, providerModel, textEngine } from "../providers";
import { buildPlan, PIPELINE_MODES, type PipelineMode } from "../sphere/plans";
import { deleteJobDir } from "../storage";
import type { AppInfo, CreateJobInput, JobParams, LightMode, ProviderId, Quality } from "../types";
import * as repo from "./repo";
import { queue } from "./runner";

export const FACE_PX_OPTIONS = [1024, 1280, 1536];
export const OUT_WIDTH_OPTIONS = [2048, 4096, 6144, 8192];
const DEFAULT_PARAMS: JobParams = {
  facePx: 1024,
  margin: 0.5,
  blendBand: 0.25,
  outWidth: 4096,
  moderation: "auto",
  sun: DEFAULT_SUN,
  light: "auto",
  planner: true,
  verify: true,
  look: "auto",
};

export class BadRequest extends Error {}

export function appInfo(): AppInfo {
  return {
    models: listModels(),
    defaultModel: defaultModel(),
    keyProblems: (["openai", "google"] as const).filter((p) => keyProblem(p)),
    planning: planningAvailable(),
    plannerModel: textEngine("planner")?.model ?? null,
    looks: LOOKS.map(({ id, label }) => ({ id, label })),
    facePxOptions: FACE_PX_OPTIONS,
    outWidthOptions: OUT_WIDTH_OPTIONS,
    defaults: { ...DEFAULT_PARAMS, mode: "ring", quality: "high" },
  };
}

function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], name: string): T {
  if (!allowed.includes(v as T)) throw new BadRequest(`${name} must be one of: ${allowed.join(", ")}`);
  return v as T;
}

function range(v: unknown, lo: number, hi: number, name: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new BadRequest(`${name} must be within [${lo}, ${hi}]`);
  return n;
}

function parseSun(v: unknown): SunSpec | null {
  if (v === null || v === undefined) return null;
  const o = v as Record<string, unknown>;
  return { azimuth: range(o.azimuth, -180, 180, "params.sun.azimuth"), elevation: range(o.elevation, -15, 90, "params.sun.elevation") };
}

/** light: "auto" | "lock" | "off". Legacy bodies send only sun: an object locks it, null turns it off. */
function parseLighting(p: Record<string, unknown>): { light: LightMode; sun: SunSpec | null } {
  const sun = parseSun(p.sun);
  const light = p.light === undefined ? (p.sun === undefined ? DEFAULT_PARAMS.light : sun ? "lock" : "off") : oneOf<LightMode>(p.light, ["auto", "lock", "off"], "params.light");
  if (light === "lock" && !sun) throw new BadRequest("params.light = lock needs params.sun {azimuth, elevation}");
  return { light, sun: light === "lock" ? sun : null };
}

/** A request names a model, or just a provider (its configured model), or neither (the default). */
function resolveModel(b: Record<string, unknown>): { provider: ProviderId; model: string } {
  if (typeof b.model === "string" && b.model) {
    const m = findModel(b.model);
    if (!m) throw new BadRequest(`unknown model: ${b.model}`);
    if (b.provider !== undefined && b.provider !== m.provider) throw new BadRequest(`${m.id} is a ${m.provider} model, not ${String(b.provider)}`);
    return { provider: m.provider, model: m.id };
  }
  if (b.provider !== undefined) {
    const provider = oneOf<ProviderId>(b.provider, ["openai", "google", "mock"], "provider");
    return { provider, model: providerModel(provider) };
  }
  const model = defaultModel();
  return { provider: findModel(model)!.provider, model };
}

export function parseCreate(body: unknown): CreateJobInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const p = (b.params ?? {}) as Record<string, unknown>;
  const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
  if (prompt.length < 3 || prompt.length > 4000) throw new BadRequest("prompt must be 3-4000 characters");
  const { provider, model } = resolveModel(b);
  const problem = modelProblem(provider, model);
  if (problem) throw new BadRequest(problem);
  const qualities = modelQualities(provider, model);
  const margin = range(p.margin ?? DEFAULT_PARAMS.margin, 0.25, 1, "params.margin");
  // planning and checking need an OpenAI text model; the mock has its own plan and nothing to check
  const planner = (p.planner === undefined ? DEFAULT_PARAMS.planner : Boolean(p.planner)) && (provider === "mock" || planningAvailable());
  return {
    prompt,
    mode: oneOf<PipelineMode>(b.mode ?? "ring", Object.keys(PIPELINE_MODES) as PipelineMode[], "mode"),
    provider,
    model,
    quality: qualities.length ? oneOf<Quality>(b.quality ?? "high", qualities, "quality") : "auto",
    params: {
      facePx: oneOf(Number(p.facePx ?? DEFAULT_PARAMS.facePx), FACE_PX_OPTIONS, "params.facePx"),
      margin,
      blendBand: range(p.blendBand ?? DEFAULT_PARAMS.blendBand, 0.05, margin, "params.blendBand (<= margin)"),
      outWidth: oneOf(Number(p.outWidth ?? DEFAULT_PARAMS.outWidth), OUT_WIDTH_OPTIONS, "params.outWidth"),
      moderation: oneOf(p.moderation ?? "auto", ["auto", "low"] as const, "params.moderation"),
      ...parseLighting(p),
      planner,
      verify: planner && provider !== "mock" && planningAvailable() && (p.verify === undefined ? DEFAULT_PARAMS.verify : Boolean(p.verify)),
      look: oneOf(p.look ?? "auto", LOOK_IDS, "params.look"),
    },
  };
}

export async function createJob(body: unknown): Promise<string> {
  const input = parseCreate(body);
  let plans;
  try {
    plans = buildPlan(input.mode, { facePx: input.params.facePx, margin: input.params.margin });
  } catch (e) {
    throw new BadRequest((e as Error).message);
  }
  const id = await repo.createJob(input, plans);
  queue.enqueue(id);
  return id;
}

export async function resumeJob(id: string): Promise<void> {
  const job = await repo.getJob(id, 0);
  if (!job) throw new BadRequest("not found");
  if (job.status !== "failed" && job.status !== "canceled") throw new BadRequest(`cannot resume a ${job.status} job`);
  const problem = modelProblem(job.provider, job.model);
  if (problem) throw new BadRequest(problem);
  await repo.setJobStatus(id, "queued", { error: null });
  await repo.addEvent(id, "info", "resume requested");
  queue.enqueue(id);
}

export async function cancelJob(id: string): Promise<void> {
  const job = await repo.getJob(id, 0);
  if (!job) throw new BadRequest("not found");
  if (job.status !== "queued" && job.status !== "running") throw new BadRequest(`cannot cancel a ${job.status} job`);
  const wasLive = queue.cancel(id);
  // A queued job never reaches the runner, so finish it here; a running one is finished by the runner.
  if (!wasLive || job.status === "queued") {
    await repo.setJobStatus(id, "canceled", { error: "canceled by user", finished: true });
    await repo.addEvent(id, "warn", "canceled");
  }
}

export async function removeJob(id: string): Promise<boolean> {
  if (queue.isActive(id)) throw new BadRequest("job is active; cancel it first");
  const ok = await repo.deleteJob(id);
  await deleteJobDir(id);
  return ok;
}
