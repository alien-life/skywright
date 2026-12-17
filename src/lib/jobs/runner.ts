import { config } from "../config";
import { noteAuthFailure } from "../keys";
import type { KeyLight, SunSpec } from "../lighting";
import { buildPrompt } from "../prompts";
import { elementOwner } from "../scene/checklist";
import { mockPlan, planScene, type ScenePlan } from "../scene/plan";
import { verifyView, type ViewCheck } from "../scene/verify";
import { createProvider, textEngine } from "../providers";
import { lookDirective } from "../looks";
import type { ImageProvider, ImageResult } from "../providers/types";
import { Sphere, type ViewImage } from "../sphere/composite";
import { FACE_IDS, type FaceId } from "../sphere/geometry";
import { buildPlan, stageCount, type ViewPlan } from "../sphere/plans";
import { decodeRgb, encodeJpeg, encodePng } from "../sphere/raster";
import { renderCanvas, renderCubeFace, renderCubeNet, renderEquirect } from "../sphere/render";
import sharp from "sharp";
import { deleteJobFile, readJobFile, writeJobFile } from "../storage";
import { describe as describeApiError } from "../providers/openai";
import type { JobDetail, JobParams } from "../types";
import * as repo from "./repo";

const PREVIEW_WIDTH = 1024;
const NET_CELL = 256;

class Canceled extends Error {
  constructor() {
    super("canceled");
  }
}

/**
 * In-process FIFO job queue. The app runs as one long-lived Node server (Docker), so jobs run
 * in the background of the web process; all state lives in skybox.db + the data folder, which makes
 * every job resumable from its last finished face.
 */
class JobQueue {
  private pending: string[] = [];
  private running = new Map<string, AbortController>();

  enqueue(id: string) {
    if (this.running.has(id) || this.pending.includes(id)) return;
    this.pending.push(id);
    this.pump();
  }

  isActive(id: string) {
    return this.running.has(id) || this.pending.includes(id);
  }

  /** Returns true if the job was queued or running here. */
  cancel(id: string): boolean {
    const i = this.pending.indexOf(id);
    if (i >= 0) {
      this.pending.splice(i, 1);
      return true;
    }
    const ac = this.running.get(id);
    if (ac) ac.abort(new Canceled());
    return !!ac;
  }

  private pump() {
    while (this.running.size < config().maxConcurrentJobs && this.pending.length) {
      const id = this.pending.shift()!;
      const ac = new AbortController();
      this.running.set(id, ac);
      runJob(id, ac.signal)
        .catch((err) => console.error(`[job ${id}] runner crashed`, err))
        .finally(() => {
          this.running.delete(id);
          this.pump();
        });
    }
  }
}

const g = globalThis as unknown as { __skyboxQueue?: JobQueue };
export const queue: JobQueue = (g.__skyboxQueue ??= new JobQueue());

const stepFile = (face: FaceId, kind: "input" | "mask" | "output" | "rejected") => `steps/${face}.${kind}.png`;
/** generation attempts per view when verification is on (1 = no regeneration) */
const MAX_VIEW_ATTEMPTS = 2;

/**
 * An image service's safety filter sometimes refuses a harmless view (seen: a painted village
 * refused once on the way in and once on the way out, while the views either side of it passed).
 * The same request often goes through when sent again, so a refusal is retried as it stands
 * before it is allowed to fail the skybox. The prompt is never altered to get past the filter.
 */
const SAFETY_RETRIES = 2;
const isSafetyRefusal = (err: unknown) => /moderation_blocked|safety system|content_policy_violation|IMAGE_SAFETY|PROHIBITED_CONTENT/i.test((err as Error)?.message ?? "");

type Log = (level: "info" | "warn" | "error", msg: string) => Promise<void>;
type Light = (SunSpec & { kind?: KeyLight["kind"] }) | null;

/** The key light every prompt describes: the user's lock, else the planner's choice, else none. */
function resolveLight(params: JobParams, scene: ScenePlan | null): Light {
  const kind = scene && scene.light.kind !== "none" ? scene.light.kind : undefined;
  if (params.light === "off") return null;
  if (params.light === "lock" && params.sun) return { ...params.sun, kind };
  if (scene && scene.light.kind !== "none") return { azimuth: scene.light.azimuth, elevation: scene.light.elevation, kind: scene.light.kind };
  return null;
}

async function ensureScene(job: JobDetail, signal: AbortSignal, log: Log): Promise<ScenePlan | null> {
  if (!job.params.planner) return null;
  if (job.scene) return job.scene;
  const lock = job.params.light === "lock" ? job.params.sun : null;
  const t0 = performance.now();
  let scene: ScenePlan;
  if (job.provider === "mock") {
    scene = mockPlan(job.prompt, lock);
  } else {
    const engine = textEngine("planner", job.provider);
    if (!engine) {
      await log("warn", "plan: skipped, no working API key for a planner; views get the generic layout clause");
      return null;
    }
    await log("info", `plan: composing scene with ${engine.provider} ${engine.model} (effort ${engine.effort})`);
    try {
      const res = await planScene(job.prompt, { engine, look: lookDirective(job.params.look), lock, signal });
      scene = res.plan;
      await repo.addLlmTokens(job.id, res.usage.inputTokens, res.usage.outputTokens);
    } catch (err) {
      if (signal.aborted) throw new Canceled();
      const why = describeApiError(err).message;
      noteAuthFailure(why);
      // The plan is an OpenAI text call. When another provider paints, losing it costs composition
      // quality, not the skybox: carry on with the generic layout clause instead of failing the job.
      if (job.provider !== "openai") {
        await log("warn", `plan: skipped, the planner failed (${why}); views get the generic layout clause`);
        return null;
      }
      throw new Error(`scene planner failed: ${why}`);
    }
  }
  await repo.setScene(job.id, scene);
  const els = scene.elements.map((e) => `${e.name} @${e.azimuth}°/${e.elevation}° (${elementOwner(e)})`).join(", ");
  await log("info", `plan ready in ${ms(t0)}: ${scene.elements.length} elements: ${els}; light ${scene.light.kind}${scene.light.kind !== "none" ? ` @${scene.light.azimuth}°/${scene.light.elevation}°` : ""}`);
  return scene;
}
const ms = (t0: number) => `${((performance.now() - t0) / 1000).toFixed(1)}s`;

async function runJob(id: string, signal: AbortSignal): Promise<void> {
  const job = await repo.getJob(id);
  if (!job || job.status !== "queued") return;
  const log = (level: "info" | "warn" | "error", msg: string) => repo.addEvent(id, level, msg).catch(() => {});

  const plans = buildPlan(job.mode, { facePx: job.params.facePx, margin: job.params.margin });
  const provider = createProvider(job.provider, job.model);
  const views = new Map<FaceId, ViewImage>();
  const t0 = performance.now();

  await repo.setJobStatus(id, "running", { error: null, started: true });
  await log("info", `run started (${stageCount(plans)} stages, ${plans.length} views)`);

  try {
    const scene = await ensureScene(job, signal, log);
    const light = resolveLight(job.params, scene);

    // load faces that finished in an earlier attempt
    for (const step of job.steps.filter((s) => s.status === "done")) {
      const plan = plans.find((p) => p.face === step.face)!;
      const { rgb } = await decodeRgb(await readJobFile(id, stepFile(step.face, "output")), plan.width, plan.height);
      views.set(step.face, { plan, rgb });
    }
    if (views.size) await log("info", `resuming with ${views.size} finished view(s): ${[...views.keys()].join(", ")}`);

    let previews: Promise<unknown> = Promise.resolve();
    for (let stage = 0; stage < stageCount(plans); stage++) {
      const stagePlans = plans.filter((p) => p.stage === stage);
      const todo = stagePlans.filter((p) => !views.has(p.face));
      if (!todo.length) continue;
      if (signal.aborted) throw new Canceled();

      // Every view in a stage is conditioned on the same snapshot: all earlier stages.
      const snapshot = new Sphere(
        [...views.values()].filter((v) => v.plan.stage < stage),
        { blendBand: job.params.blendBand },
      );
      const ts = performance.now();
      await log("info", `stage ${stage}: ${todo.map((p) => p.face).join(", ")}${todo.length > 1 ? " in parallel" : ""}`);
      const results = await Promise.allSettled(todo.map((plan) => runStep(job, plan, snapshot, provider, scene, light, signal, log)));
      results.forEach((r, i) => r.status === "fulfilled" && views.set(todo[i].face, r.value));
      const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failed.length) {
        if (failed.some((f) => f.reason instanceof Canceled) || signal.aborted) throw new Canceled();
        throw new Error(`stage ${stage}: ${failed.length} view(s) failed: ${failed.map((f) => (f.reason as Error).message).join(" | ")}`);
      }
      // Rendered alongside the next round instead of before it: the next round is mostly waiting
      // on the image service, so a full-size preview costs the job no time. Each one renders the
      // views as they stood when its round ended.
      const soFar = new Sphere([...views.values()], { blendBand: job.params.blendBand });
      previews = previews.then(() => writePreview(id, soFar, job.params.outWidth)).catch((err) => log("warn", `preview skipped: ${(err as Error).message}`));
      await log("info", `stage ${stage} done in ${ms(ts)}`);
    }

    const tf = performance.now();
    const sphere = new Sphere([...views.values()], { blendBand: job.params.blendBand });
    const eq = await renderEquirect(sphere, job.params.outWidth);
    await writeJobFile(id, "equirect.png", await encodePng(eq.rgb, eq.width, eq.height, 3));
    await writeJobFile(id, "equirect.jpg", await encodeJpeg(eq.rgb, eq.width, eq.height, 90));
    for (const face of FACE_IDS) {
      const rgb = await renderCubeFace(sphere, face, job.params.facePx);
      await writeJobFile(id, `faces/${face}.png`, await encodePng(rgb, job.params.facePx, job.params.facePx, 3));
    }
    await previews;
    await writePreview(id, sphere);
    await deleteJobFile(id, "live.jpg"); // equirect.jpg takes over
    await log("info", `stitched ${eq.width}x${eq.height} equirect + ${FACE_IDS.length} cube faces in ${ms(tf)}`);
    await repo.setJobStatus(id, "completed", { finished: true });
    await log("info", `completed in ${ms(t0)}`);
  } catch (err) {
    if (err instanceof Canceled || signal.aborted) {
      await repo.setJobStatus(id, "canceled", { error: "canceled by user", finished: true });
      await log("warn", "canceled");
    } else {
      const msg = (err as Error).message;
      noteAuthFailure(msg);
      await repo.setJobStatus(id, "failed", { error: msg, finished: true });
      await log("error", msg);
    }
  }
}

async function runStep(
  job: JobDetail,
  plan: ViewPlan,
  snapshot: Sphere,
  provider: ImageProvider,
  scene: ScenePlan | null,
  light: Light,
  signal: AbortSignal,
  log: Log,
): Promise<ViewImage> {
  const face = plan.face;
  const isDone = (f: FaceId) => snapshot.hasFace(f);
  await repo.updateStep(job.id, face, { status: "running", started: true, error: null, checks: null });
  const t0 = performance.now();
  try {
    let edit: { image: Buffer; mask: Buffer } | undefined;
    if (snapshot.faces.length) {
      const canvas = await renderCanvas(snapshot, plan);
      const image = await encodePng(canvas.rgba, plan.width, plan.height, 4);
      const mask = await encodePng(canvas.mask, plan.width, plan.height, 4, 9);
      await writeJobFile(job.id, stepFile(face, "input"), image);
      await writeJobFile(job.id, stepFile(face, "mask"), mask);
      await repo.updateStep(job.id, face, { context: canvas.context, contextFraction: canvas.contextFraction });
      if (canvas.contextFraction > 0) edit = { image, mask };
      await log("info", `${face}: canvas ${plan.width}x${plan.height}, context [${canvas.context.join(", ")}] ${(canvas.contextFraction * 100).toFixed(1)}% -> ${provider.id} edit`);
    } else {
      await repo.updateStep(job.id, face, { context: [], contextFraction: 0 });
      await log("info", `${face}: ${plan.width}x${plan.height} -> ${provider.id} generate`);
    }

    const checker = job.params.verify && !!scene && provider.id !== "mock" ? textEngine("verify", job.provider) : null;
    const checks: ViewCheck[] = [];
    let correction: string | undefined;
    for (let attempt = 1; ; attempt++) {
      if (signal.aborted) throw new Canceled();
      const prompt = buildPrompt(job.prompt, plan, { isDone, light, scene, correction, look: lookDirective(job.params.look) });
      await repo.updateStep(job.id, face, { incAttempts: true, prompt });
      let res: ImageResult;
      for (let refused = 0; ; refused++) {
        try {
          res = await provider.generate({ plan, prompt, quality: job.quality, moderation: job.params.moderation, edit, signal });
          break;
        } catch (err) {
          if (signal.aborted || !isSafetyRefusal(err) || refused >= SAFETY_RETRIES) throw err;
          await log("warn", `${face}: the image service's safety filter refused this view; sending it again (try ${refused + 2} of ${SAFETY_RETRIES + 1})`);
        }
      }
      const decoded = await decodeRgb(res.image, plan.width, plan.height);
      if (decoded.resized) await log("warn", `${face}: provider returned ${decoded.srcW}x${decoded.srcH}, resampled to ${plan.width}x${plan.height}`);
      const inTok = res.usage?.inputTokens ?? null;
      const outTok = res.usage?.outputTokens ?? null;
      if (inTok || outTok) await repo.addJobTokens(job.id, inTok ?? 0, outTok ?? 0);
      await log("info", `${face}: painted (attempt ${attempt}) in ${ms(t0)}${outTok ? ` (tokens in ${inTok} / out ${outTok})` : ""}`);

      if (checker) {
        try {
          const check = await verifyView({
            scene: scene!, plan, rgb: decoded.rgb, attempt, engine: checker, signal,
            light: light ? { azimuth: light.azimuth, elevation: light.elevation, kind: light.kind ?? "sun" } : null,
          });
          checks.push(check);
          await repo.updateStep(job.id, face, { checks });
          await repo.addLlmTokens(job.id, check.usage.inputTokens, check.usage.outputTokens);
          const summary = `expected ${check.expectedVisible.length}/${check.expectedVisible.length + check.expectedMissing.length}${check.expectedMissing.length ? ` (missing: ${check.expectedMissing.join(", ")})` : ""}, light discs ${check.lightDiscs} (${check.lightExpected})`;
          if (check.violations.length && attempt < MAX_VIEW_ATTEMPTS) {
            await writeJobFile(job.id, stepFile(face, "rejected"), await encodePng(decoded.rgb, plan.width, plan.height, 3));
            await log("warn", `${face}: check failed: ${check.violations.join("; ")}; ${summary}; regenerating`);
            correction = check.violations.join("; ");
            continue;
          }
          await log(check.violations.length ? "warn" : "info", `${face}: check ${check.violations.length ? `still failing after ${attempt} attempts, accepted: ${check.violations.join("; ")}` : "passed"}; ${summary}`);
        } catch (err) {
          if (signal.aborted) throw new Canceled();
          await log("warn", `${face}: check skipped: ${describeApiError(err).message}`);
        }
      }

      await writeJobFile(job.id, stepFile(face, "output"), await encodePng(decoded.rgb, plan.width, plan.height, 3));
      await repo.updateStep(job.id, face, {
        status: "done", finished: true, revisedPrompt: res.revisedPrompt ?? null, inputTokens: inTok, outputTokens: outTok,
      });
      await log("info", `${face}: done in ${ms(t0)}`);
      return { plan, rgb: decoded.rgb };
    }
  } catch (err) {
    const canceled = err instanceof Canceled || signal.aborted;
    const msg = canceled ? "canceled" : (err as Error).message;
    await repo.updateStep(job.id, face, { status: "failed", finished: true, error: msg });
    if (!canceled) await log("error", `${face}: ${msg}`);
    throw canceled ? new Canceled() : err;
  }
}

/**
 * The pictures shown while a job is still painting. `liveWidth` set: also write live.jpg, the
 * composite so far at the final panorama's size, so what you look around in mid-run is as sharp
 * as the finished skybox (preview.jpg stays small, for thumbnails).
 */
async function writePreview(id: string, s: Sphere, liveWidth?: number) {
  if (liveWidth) {
    const live = await renderEquirect(s, liveWidth);
    await writeJobFile(id, "live.jpg", await encodeJpeg(live.rgb, live.width, live.height, 88));
    const small = await sharp(live.rgb, { raw: { width: live.width, height: live.height, channels: 3 } }).resize(PREVIEW_WIDTH, PREVIEW_WIDTH / 2).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
    await writeJobFile(id, "preview.jpg", small);
  } else {
    const eq = await renderEquirect(s, PREVIEW_WIDTH);
    await writeJobFile(id, "preview.jpg", await encodeJpeg(eq.rgb, eq.width, eq.height, 85));
  }
  const net = await renderCubeNet(s, NET_CELL);
  await writeJobFile(id, "net.jpg", await encodeJpeg(net.rgb, net.width, net.height, 85));
  await repo.bumpRev(id);
}
