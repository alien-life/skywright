import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config";

/**
 * Per-job artifacts on the data volume:
 *   <job>/steps/<face>.input.png | .mask.png | .output.png | .rejected.png (failed check)
 *   <job>/preview.jpg, net.jpg            (rewritten after every stage)
 *   <job>/live.jpg                        (the composite so far at full size; removed when the job completes)
 *   <job>/equirect.png, equirect.jpg      (final)
 *   <job>/faces/<face>.png                (final composite cube faces)
 */
const FILE_RE = /^(steps\/(front|right|back|left|up|down)\.(input|mask|output|rejected)\.png|preview\.jpg|live\.jpg|net\.jpg|equirect\.(png|jpg)|faces\/(front|right|back|left|up|down)\.png)$/;
const UUID_RE = /^[0-9a-f-]{36}$/;

export function jobDir(jobId: string): string {
  if (!UUID_RE.test(jobId)) throw new Error("bad job id");
  return path.resolve(config().dataDir, "jobs", jobId);
}

export function isServableFile(rel: string): boolean {
  return FILE_RE.test(rel);
}

export function jobFile(jobId: string, rel: string): string {
  if (!isServableFile(rel)) throw new Error(`bad file path: ${rel}`);
  return path.join(jobDir(jobId), rel);
}

export async function writeJobFile(jobId: string, rel: string, data: Buffer): Promise<void> {
  const p = jobFile(jobId, rel);
  await mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, p);
}

export async function deleteJobFile(jobId: string, rel: string): Promise<void> {
  await rm(jobFile(jobId, rel), { force: true });
}

export function readJobFile(jobId: string, rel: string): Promise<Buffer> {
  return readFile(jobFile(jobId, rel));
}

export async function jobFileExists(jobId: string, rel: string): Promise<boolean> {
  try {
    return (await stat(jobFile(jobId, rel))).isFile();
  } catch {
    return false;
  }
}

export async function deleteJobDir(jobId: string): Promise<void> {
  await rm(jobDir(jobId), { recursive: true, force: true });
}
