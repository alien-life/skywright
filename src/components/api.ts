import type { AppInfo, CreateJobInput, JobDetail, JobSummary } from "@/lib/types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  return body as T;
}

export const api = {
  info: () => call<AppInfo>("/api/info"),
  jobs: () => call<JobSummary[]>("/api/jobs"),
  job: (id: string) => call<JobDetail>(`/api/jobs/${id}`),
  create: (input: CreateJobInput) => call<{ id: string }>("/api/jobs", { method: "POST", body: JSON.stringify(input) }),
  resume: (id: string) => call<{ ok: true }>(`/api/jobs/${id}/resume`, { method: "POST" }),
  cancel: (id: string) => call<{ ok: true }>(`/api/jobs/${id}/cancel`, { method: "POST" }),
  remove: (id: string) => call<{ ok: true }>(`/api/jobs/${id}`, { method: "DELETE" }),
};

export const fileUrl = (id: string, rel: string, v?: string | number | null) =>
  `/api/jobs/${id}/files/${rel}${v != null ? `?v=${encodeURIComponent(String(v))}` : ""}`;
