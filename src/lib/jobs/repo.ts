import { randomUUID } from "node:crypto";
import { db, nowIso } from "../db";
import type { FaceId } from "../sphere/geometry";
import type { ViewPlan } from "../sphere/plans";
import type { ScenePlan } from "../scene/plan";
import type { ViewCheck } from "../scene/verify";
import type { CreateJobInput, EventDTO, JobDetail, JobParams, JobStatus, JobSummary, StepDTO, StepStatus } from "../types";

/**
 * Job storage. SQLite calls are synchronous and take microseconds, but every function here is
 * async so callers don't depend on that.
 */
type Row = Record<string, never> & Record<string, unknown>;
const json = <T,>(v: unknown): T => JSON.parse(v as string) as T;
const str = (v: unknown) => v as string;
const strOrNull = (v: unknown) => (v == null ? null : (v as string));
const numOrNull = (v: unknown) => (v == null ? null : Number(v));

function toSummary(r: Row): JobSummary {
  return {
    id: str(r.id),
    prompt: str(r.prompt),
    mode: r.mode as JobSummary["mode"],
    provider: r.provider as JobSummary["provider"],
    model: str(r.model),
    quality: r.quality as JobSummary["quality"],
    status: r.status as JobStatus,
    createdAt: str(r.created_at),
    finishedAt: strOrNull(r.finished_at),
    rev: Number(r.rev),
    featured: !!r.featured,
  };
}

function toStep(r: Row): StepDTO {
  return {
    face: r.face as FaceId,
    stage: Number(r.stage),
    order: Number(r.paint_order),
    status: r.status as StepStatus,
    attempts: Number(r.attempts),
    width: Number(r.width),
    height: Number(r.height),
    bounds: json(r.bounds),
    context: r.context == null ? null : json(r.context),
    contextFraction: numOrNull(r.context_fraction),
    prompt: strOrNull(r.prompt),
    revisedPrompt: strOrNull(r.revised_prompt),
    inputTokens: numOrNull(r.input_tokens),
    outputTokens: numOrNull(r.output_tokens),
    error: strOrNull(r.error),
    startedAt: strOrNull(r.started_at),
    finishedAt: strOrNull(r.finished_at),
    checks: r.checks == null ? null : json(r.checks),
  };
}

/** Jobs created before a setting existed: fill the params they lack. */
function withParamDefaults(p: Partial<JobParams>): JobParams {
  return {
    facePx: p.facePx ?? 1024,
    margin: p.margin ?? 0.5,
    blendBand: p.blendBand ?? 0.25,
    outWidth: p.outWidth ?? 4096,
    moderation: p.moderation ?? "auto",
    sun: p.sun ?? null,
    light: p.light ?? (p.sun ? "lock" : "off"),
    planner: p.planner ?? false,
    verify: p.verify ?? false,
    look: p.look ?? "auto",
  };
}

export async function createJob(input: CreateJobInput, plans: ViewPlan[]): Promise<string> {
  const id = randomUUID();
  const now = nowIso();
  const p = input.params;
  db().transaction(() => {
    db()
      .prepare(`INSERT INTO jobs (id, prompt, mode, provider, model, quality, params, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`)
      .run(id, input.prompt, input.mode, input.provider, input.model, input.quality, JSON.stringify(p), now);
    const step = db().prepare(`INSERT INTO job_steps (job_id, face, stage, paint_order, width, height, bounds) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const v of plans) step.run(id, v.face, v.stage, v.order, v.width, v.height, JSON.stringify(v.bounds));
    db()
      .prepare(`INSERT INTO job_events (job_id, ts, level, message) VALUES (?, ?, 'info', ?)`)
      .run(
        id,
        now,
        `created: mode=${input.mode} provider=${input.provider} model=${input.model} quality=${input.quality} facePx=${p.facePx} margin=${p.margin} band=${p.blendBand} light=${p.light}${p.light === "lock" && p.sun ? `(az ${p.sun.azimuth}° el ${p.sun.elevation}°)` : ""} planner=${p.planner} verify=${p.verify} look=${p.look}`,
      );
  })();
  return id;
}

export async function listJobs(limit = 100): Promise<JobSummary[]> {
  const rows = db()
    .prepare(`SELECT id, prompt, mode, provider, model, quality, status, created_at, finished_at, rev, featured FROM jobs ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Row[];
  return rows.map(toSummary);
}

export async function getJob(id: string, eventLimit = 400): Promise<JobDetail | null> {
  const r = db().prepare(`SELECT * FROM jobs WHERE id = ?`).get(id) as Row | undefined;
  if (!r) return null;
  const steps = db().prepare(`SELECT * FROM job_steps WHERE job_id = ? ORDER BY paint_order`).all(id) as Row[];
  const events = db()
    .prepare(`SELECT * FROM (SELECT id, ts, level, message FROM job_events WHERE job_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id`)
    .all(id, eventLimit) as Row[];
  return {
    ...toSummary(r),
    params: withParamDefaults(json(r.params)),
    error: strOrNull(r.error),
    inputTokens: Number(r.input_tokens),
    outputTokens: Number(r.output_tokens),
    llmInputTokens: Number(r.llm_input_tokens),
    llmOutputTokens: Number(r.llm_output_tokens),
    scene: r.scene == null ? null : json(r.scene),
    onRoblox: r.roblox_assets != null,
    startedAt: strOrNull(r.started_at),
    steps: steps.map(toStep),
    events: events.map((e): EventDTO => ({ id: Number(e.id), ts: str(e.ts), level: e.level as EventDTO["level"], message: str(e.message) })),
  };
}

export async function setJobStatus(id: string, status: JobStatus, extra: { error?: string | null; started?: boolean; finished?: boolean } = {}): Promise<void> {
  const sets = ["status = ?"];
  const args: unknown[] = [status];
  if (extra.error !== undefined) { sets.push("error = ?"); args.push(extra.error); }
  if (extra.started) { sets.push("started_at = ?"); args.push(nowIso()); }
  if (extra.finished) { sets.push("finished_at = ?"); args.push(nowIso()); }
  db().prepare(`UPDATE jobs SET ${sets.join(", ")} WHERE id = ?`).run(...args, id);
}

export async function setScene(id: string, scene: ScenePlan | null): Promise<void> {
  db().prepare(`UPDATE jobs SET scene = ? WHERE id = ?`).run(scene ? JSON.stringify(scene) : null, id);
}

export async function addLlmTokens(id: string, input: number, output: number): Promise<void> {
  db().prepare(`UPDATE jobs SET llm_input_tokens = llm_input_tokens + ?, llm_output_tokens = llm_output_tokens + ? WHERE id = ?`).run(input, output, id);
}

export async function setFeatured(id: string, featured: boolean): Promise<boolean> {
  return db().prepare(`UPDATE jobs SET featured = ? WHERE id = ?`).run(featured ? 1 : 0, id).changes > 0;
}

export async function bumpRev(id: string): Promise<void> {
  db().prepare(`UPDATE jobs SET rev = rev + 1 WHERE id = ?`).run(id);
}

export async function addJobTokens(id: string, input: number, output: number): Promise<void> {
  db().prepare(`UPDATE jobs SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?`).run(input, output, id);
}

export interface StepUpdate {
  status?: StepStatus;
  incAttempts?: boolean;
  context?: FaceId[];
  contextFraction?: number;
  prompt?: string;
  revisedPrompt?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  error?: string | null;
  started?: boolean;
  finished?: boolean;
  checks?: ViewCheck[] | null;
}

export async function updateStep(jobId: string, face: FaceId, u: StepUpdate): Promise<void> {
  const sets: string[] = [];
  const args: unknown[] = [];
  const set = (col: string, v: unknown) => { sets.push(`${col} = ?`); args.push(v); };
  if (u.status !== undefined) set("status", u.status);
  if (u.incAttempts) sets.push("attempts = attempts + 1");
  if (u.context !== undefined) set("context", JSON.stringify(u.context));
  if (u.contextFraction !== undefined) set("context_fraction", u.contextFraction);
  if (u.prompt !== undefined) set("prompt", u.prompt);
  if (u.revisedPrompt !== undefined) set("revised_prompt", u.revisedPrompt);
  if (u.inputTokens !== undefined) set("input_tokens", u.inputTokens);
  if (u.outputTokens !== undefined) set("output_tokens", u.outputTokens);
  if (u.error !== undefined) set("error", u.error);
  if (u.checks !== undefined) set("checks", u.checks ? JSON.stringify(u.checks) : null);
  if (u.started) { set("started_at", nowIso()); set("finished_at", null); }
  if (u.finished) set("finished_at", nowIso());
  if (!sets.length) return;
  db().prepare(`UPDATE job_steps SET ${sets.join(", ")} WHERE job_id = ? AND face = ?`).run(...args, jobId, face);
}

export async function addEvent(jobId: string, level: EventDTO["level"], message: string): Promise<void> {
  db().prepare(`INSERT INTO job_events (job_id, ts, level, message) VALUES (?, ?, ?, ?)`).run(jobId, nowIso(), level, message.slice(0, 2000));
}

export async function deleteJob(id: string): Promise<boolean> {
  return db().prepare(`DELETE FROM jobs WHERE id = ?`).run(id).changes > 0;
}

/** On boot: queued jobs are re-queued; jobs that were mid-flight are failed and can be resumed. */
export async function recoverAfterRestart(): Promise<string[]> {
  db().prepare(`UPDATE job_steps SET status = 'failed', error = 'interrupted by server restart' WHERE status = 'running' AND job_id IN (SELECT id FROM jobs WHERE status = 'running')`).run();
  const running = db().prepare(`SELECT id FROM jobs WHERE status = 'running'`).all() as { id: string }[];
  for (const r of running) {
    await setJobStatus(r.id, "failed", { error: "interrupted by server restart; resume to continue", finished: true });
    await addEvent(r.id, "warn", "server restarted mid-run; marked failed (completed faces are kept)");
  }
  return (db().prepare(`SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at`).all() as { id: string }[]).map((r) => r.id);
}
