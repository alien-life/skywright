import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { db } from "../db";
import type { FaceId } from "../sphere/geometry";
import type { ViewPlan } from "../sphere/plans";
import type { ScenePlan } from "../scene/plan";
import type { ViewCheck } from "../scene/verify";
import type { CreateJobInput, EventDTO, JobDetail, JobParams, JobStatus, JobSummary, StepDTO, StepStatus } from "../types";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

function toSummary(r: RowDataPacket): JobSummary {
  return {
    id: r.id,
    prompt: r.prompt,
    mode: r.mode,
    provider: r.provider,
    model: r.model,
    quality: r.quality,
    status: r.status,
    createdAt: iso(r.created_at)!,
    finishedAt: iso(r.finished_at),
    rev: r.rev,
    featured: !!r.featured,
  };
}

function toStep(r: RowDataPacket): StepDTO {
  return {
    face: r.face,
    stage: r.stage,
    order: r.paint_order,
    status: r.status,
    attempts: r.attempts,
    width: r.width,
    height: r.height,
    bounds: json(r.bounds),
    context: r.context == null ? null : json(r.context),
    contextFraction: r.context_fraction,
    prompt: r.prompt,
    revisedPrompt: r.revised_prompt,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    error: r.error,
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
    checks: r.checks == null ? null : json(r.checks),
  };
}

/** Jobs created before planning/verification existed: fill the params they lack. */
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
  const now = new Date();
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT INTO jobs (id, prompt, mode, provider, model, quality, params, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      [id, input.prompt, input.mode, input.provider, input.model, input.quality, JSON.stringify(input.params), now],
    );
    for (const p of plans) {
      await conn.execute(
        `INSERT INTO job_steps (job_id, face, stage, paint_order, width, height, bounds) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, p.face, p.stage, p.order, p.width, p.height, JSON.stringify(p.bounds)],
      );
    }
    await conn.execute(`INSERT INTO job_events (job_id, ts, level, message) VALUES (?, ?, 'info', ?)`, [
      id, now, `created: mode=${input.mode} provider=${input.provider} model=${input.model} quality=${input.quality} facePx=${input.params.facePx} margin=${input.params.margin} band=${input.params.blendBand} light=${input.params.light}${input.params.light === "lock" && input.params.sun ? `(az ${input.params.sun.azimuth}° el ${input.params.sun.elevation}°)` : ""} planner=${input.params.planner} verify=${input.params.verify} look=${input.params.look}`,
    ]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return id;
}

export async function listJobs(limit = 100): Promise<JobSummary[]> {
  const [rows] = await db().query<RowDataPacket[]>(
    `SELECT id, prompt, mode, provider, model, quality, status, created_at, finished_at, rev, featured FROM jobs ORDER BY created_at DESC LIMIT ?`,
    [limit],
  );
  return rows.map(toSummary);
}

export async function getJob(id: string, eventLimit = 400): Promise<JobDetail | null> {
  const [jobs] = await db().query<RowDataPacket[]>(`SELECT * FROM jobs WHERE id = ?`, [id]);
  if (!jobs.length) return null;
  const r = jobs[0];
  const [steps] = await db().query<RowDataPacket[]>(`SELECT * FROM job_steps WHERE job_id = ? ORDER BY paint_order`, [id]);
  const [events] = await db().query<RowDataPacket[]>(
    `SELECT * FROM (SELECT id, ts, level, message FROM job_events WHERE job_id = ? ORDER BY id DESC LIMIT ?) e ORDER BY id`,
    [id, eventLimit],
  );
  return {
    ...toSummary(r),
    params: withParamDefaults(json(r.params)),
    error: r.error,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    llmInputTokens: r.llm_input_tokens ?? 0,
    llmOutputTokens: r.llm_output_tokens ?? 0,
    scene: r.scene == null ? null : json(r.scene),
    startedAt: iso(r.started_at),
    steps: steps.map(toStep),
    events: events.map((e): EventDTO => ({ id: Number(e.id), ts: iso(e.ts)!, level: e.level, message: e.message })),
  };
}

export async function setJobStatus(
  id: string,
  status: JobStatus,
  extra: { error?: string | null; started?: boolean; finished?: boolean } = {},
): Promise<void> {
  const sets = ["status = ?"];
  const args: unknown[] = [status];
  if (extra.error !== undefined) { sets.push("error = ?"); args.push(extra.error); }
  if (extra.started) { sets.push("started_at = ?"); args.push(new Date()); }
  if (extra.finished) { sets.push("finished_at = ?"); args.push(new Date()); }
  args.push(id);
  await db().execute(`UPDATE jobs SET ${sets.join(", ")} WHERE id = ?`, args as never[]);
}

export async function setScene(id: string, scene: ScenePlan | null): Promise<void> {
  await db().execute(`UPDATE jobs SET scene = ? WHERE id = ?`, [scene ? JSON.stringify(scene) : null, id]);
}

export async function addLlmTokens(id: string, input: number, output: number): Promise<void> {
  await db().execute(`UPDATE jobs SET llm_input_tokens = llm_input_tokens + ?, llm_output_tokens = llm_output_tokens + ? WHERE id = ?`, [input, output, id]);
}

export async function setFeatured(id: string, featured: boolean): Promise<boolean> {
  const [res] = await db().execute<ResultSetHeader>(`UPDATE jobs SET featured = ? WHERE id = ?`, [featured ? 1 : 0, id]);
  return res.affectedRows > 0;
}

export async function bumpRev(id: string): Promise<void> {
  await db().execute(`UPDATE jobs SET rev = rev + 1 WHERE id = ?`, [id]);
}

export async function addJobTokens(id: string, input: number, output: number): Promise<void> {
  await db().execute(`UPDATE jobs SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?`, [input, output, id]);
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
  if (u.started) { set("started_at", new Date()); set("finished_at", null); }
  if (u.finished) set("finished_at", new Date());
  if (!sets.length) return;
  args.push(jobId, face);
  await db().execute(`UPDATE job_steps SET ${sets.join(", ")} WHERE job_id = ? AND face = ?`, args as never[]);
}

export async function addEvent(jobId: string, level: EventDTO["level"], message: string): Promise<void> {
  await db().execute(`INSERT INTO job_events (job_id, ts, level, message) VALUES (?, ?, ?, ?)`, [jobId, new Date(), level, message.slice(0, 2000)]);
}

export async function deleteJob(id: string): Promise<boolean> {
  const [res] = await db().execute<ResultSetHeader>(`DELETE FROM jobs WHERE id = ?`, [id]);
  return res.affectedRows > 0;
}

/** On boot: queued jobs are re-queued; jobs that were mid-flight are failed and can be resumed. */
export async function recoverAfterRestart(): Promise<string[]> {
  await db().execute(`UPDATE job_steps s JOIN jobs j ON j.id = s.job_id SET s.status = 'failed', s.error = 'interrupted by server restart' WHERE j.status = 'running' AND s.status = 'running'`);
  const [running] = await db().query<RowDataPacket[]>(`SELECT id FROM jobs WHERE status = 'running'`);
  for (const r of running) {
    await setJobStatus(r.id, "failed", { error: "interrupted by server restart; resume to continue", finished: true });
    await addEvent(r.id, "warn", "server restarted mid-run; marked failed (completed faces are kept)");
  }
  const [queued] = await db().query<RowDataPacket[]>(`SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at`);
  return queued.map((r) => r.id as string);
}
