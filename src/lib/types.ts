/** Client-safe DTOs shared by the API routes and the UI. */
import type { SunSpec } from "./lighting";
import type { ScenePlan, SceneElement } from "./scene/plan";
import type { ViewCheck } from "./scene/verify";
import type { Bounds, FaceId } from "./sphere/geometry";
import type { PipelineMode } from "./sphere/plans";
import type { Moderation, ProviderId, Quality } from "./providers/types";

export type { Moderation, ProviderId, Quality, SunSpec, ScenePlan, SceneElement, ViewCheck };

/** auto = the scene planner places the key light; lock = params.sun; off = prompt-only lighting */
export type LightMode = "auto" | "lock" | "off";

export type JobStatus = "queued" | "running" | "completed" | "failed" | "canceled";
export type StepStatus = "pending" | "running" | "done" | "failed";

export interface JobParams {
  facePx: number;
  margin: number;
  blendBand: number;
  outWidth: number;
  moderation: Moderation;
  /** Locked key-light direction (used when light = "lock"). */
  sun: SunSpec | null;
  light: LightMode;
  /** Compose the scene in angular space with a text model before painting. */
  planner: boolean;
  /** Check every painted view against its checklist with a vision model; regenerate once on violations. */
  verify: boolean;
}

export interface JobSummary {
  id: string;
  prompt: string;
  mode: PipelineMode;
  provider: ProviderId;
  model: string;
  quality: Quality;
  status: JobStatus;
  createdAt: string;
  finishedAt: string | null;
  rev: number;
}

export interface StepDTO {
  face: FaceId;
  stage: number;
  order: number;
  status: StepStatus;
  attempts: number;
  width: number;
  height: number;
  bounds: Bounds;
  context: FaceId[] | null;
  contextFraction: number | null;
  prompt: string | null;
  revisedPrompt: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  checks: ViewCheck[] | null;
}

export interface EventDTO {
  id: number;
  ts: string;
  level: "info" | "warn" | "error";
  message: string;
}

export interface JobDetail extends JobSummary {
  params: JobParams;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  scene: ScenePlan | null;
  startedAt: string | null;
  steps: StepDTO[];
  events: EventDTO[];
}

export interface AppInfo {
  providers: { id: ProviderId; model: string; available: boolean; note?: string }[];
  plannerModel: string;
  verifyModel: string;
  defaultProvider: ProviderId;
  qualities: Quality[];
  facePxOptions: number[];
  outWidthOptions: number[];
  defaults: JobParams & { mode: PipelineMode; quality: Quality };
}

export interface CreateJobInput {
  prompt: string;
  mode: PipelineMode;
  provider: ProviderId;
  quality: Quality;
  params: JobParams;
}
