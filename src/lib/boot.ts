import { migrate } from "./db";
import { recoverAfterRestart } from "./jobs/repo";
import { queue } from "./jobs/runner";
import { checkKeysInEffect, loadSavedKeys } from "./settings";

const g = globalThis as unknown as { __skyboxBoot?: Promise<void> };

async function boot() {
  await migrate();
  await loadSavedKeys();
  await checkKeysInEffect();
  const requeue = await recoverAfterRestart();
  for (const id of requeue) queue.enqueue(id);
  console.log(`[boot] schema ok; re-queued ${requeue.length} job(s)`);
}

/** Schema + crash recovery, once per process (retried on the next call if it failed). */
export function ready(): Promise<void> {
  g.__skyboxBoot ??= boot().catch((err) => {
    g.__skyboxBoot = undefined;
    throw err;
  });
  return g.__skyboxBoot;
}
