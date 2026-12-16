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
  /** Visual style preset (see looks.ts); "auto" leaves the style to the prompt. */
  look: string;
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
  /** Shown in the rotating backdrop of the home page. */
  featured: boolean;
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
  /** Set once this skybox's faces have been uploaded to Roblox: the Sky model can be downloaded. */
  onRoblox: boolean;
  startedAt: string | null;
  steps: StepDTO[];
  events: EventDTO[];
}

/** What the browser may know about an API key: never the key itself. */
export interface KeyStatus {
  /** saved = entered in the UI, env = from the environment, null = none */
  source: "saved" | "env" | null;
  /** last four characters, to tell keys apart */
  ending: string | null;
  /** set when the provider is known to refuse this key (what it said) */
  problem: string | null;
}

/** Whether the app can upload to the user's Roblox account, and to whom. Never the key. */
export interface RobloxStatus {
  connected: boolean;
  ending: string | null;
  creator: { type: "user" | "group"; id: string } | null;
  /** Why this key can't upload images, as far as Roblox will say; null when nothing is known to be wrong. */
  problem: string | null;
}

/** One entry of the model picker. */
export interface ImageModelInfo {
  id: string;
  provider: ProviderId;
  label: string;
  blurb: string;
  /** Quality levels the model acts on; empty = it has no such setting. */
  qualities: Quality[];
  available: boolean;
  /** Why it can't run right now. */
  note?: string;
}

export interface AppInfo {
  models: ImageModelInfo[];
  defaultModel: string;
  /** Providers whose key on file is known to be refused; the UI points at the keys screen. */
  keyProblems: ("openai" | "google")[];
  /** Scene planning and per-view checks can run (they use OpenAI text models, whichever model paints). */
  planning: boolean;
  /** The text model that plans and checks, or null when no key can run one. */
  plannerModel: string | null;
  looks: { id: string; label: string }[];
  facePxOptions: number[];
  outWidthOptions: number[];
  defaults: JobParams & { mode: PipelineMode; quality: Quality };
}

export interface CreateJobInput {
  prompt: string;
  mode: PipelineMode;
  provider: ProviderId;
  model: string;
  quality: Quality;
  params: JobParams;
}

/** What the create endpoint accepts: name a model (preferred) or just a provider; everything but the prompt is optional. */
export type CreateJobRequest = { prompt: string; model?: string; provider?: ProviderId; mode?: PipelineMode; quality?: Quality; params?: Partial<JobParams> };
