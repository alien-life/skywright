import type { KeyProvider } from "@/lib/keys";
import type { AppInfo, CreateJobRequest, JobDetail, JobSummary, KeyStatus, RobloxStatus } from "@/lib/types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  return body as T;
}

export type Keys = Record<KeyProvider, KeyStatus>;

export const api = {
  info: () => call<AppInfo>("/api/info"),
  jobs: () => call<JobSummary[]>("/api/jobs"),
  job: (id: string) => call<JobDetail>(`/api/jobs/${id}`),
  create: (input: CreateJobRequest) => call<{ id: string }>("/api/jobs", { method: "POST", body: JSON.stringify(input) }),
  resume: (id: string) => call<{ ok: true }>(`/api/jobs/${id}/resume`, { method: "POST" }),
  cancel: (id: string) => call<{ ok: true }>(`/api/jobs/${id}/cancel`, { method: "POST" }),
  feature: (id: string, featured: boolean) => call<{ ok: true }>(`/api/jobs/${id}`, { method: "PATCH", body: JSON.stringify({ featured }) }),
  remove: (id: string) => call<{ ok: true }>(`/api/jobs/${id}`, { method: "DELETE" }),
  keys: () => call<{ keys: Keys; roblox: RobloxStatus }>("/api/settings"),
  /** Connect (or, with an empty key, disconnect) the Roblox account uploads go to. */
  saveRoblox: (key: string, creator: string) => call<{ roblox: RobloxStatus }>("/api/settings", { method: "PUT", body: JSON.stringify({ provider: "roblox", key, creator }) }),
  /** Upload a finished skybox's faces to Roblox. Answers once Roblox has accepted all six. */
  sendToRoblox: (id: string) => call<{ ok: true }>(`/api/jobs/${id}/roblox`, { method: "POST" }),
  /** Which bundled skies have already been uploaded to Roblox. */
  showcase: () => call<{ id: string; onRoblox: boolean }[]>("/api/showcase"),
  sendShowcaseToRoblox: (id: string) => call<{ ok: true }>(`/api/showcase/${id}/roblox`, { method: "POST" }),
  /** Save a key (the server checks it with the provider first, unless forced) or, with null, forget the saved one. */
  saveKey: (provider: KeyProvider, key: string | null, force = false) =>
    call<{ keys: Keys; verified: boolean; warning?: string }>("/api/settings", { method: "PUT", body: JSON.stringify({ provider, key, force }) }),
};

export const fileUrl = (id: string, rel: string, v?: string | number | null) =>
  `/api/jobs/${id}/files/${rel}${v != null ? `?v=${encodeURIComponent(String(v))}` : ""}`;

export type ExportTargetId = "roblox" | "cube" | "hdr" | "rbxmx" | "panorama";
export const exportUrl = (id: string, target: ExportTargetId) => `/api/jobs/${id}/export/${target}`;
export const showcaseExportUrl = (id: string, target: ExportTargetId) => `/api/showcase/${id}/export/${target}`;
