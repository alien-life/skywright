"use client";

import { elementOwner } from "@/lib/scene/checklist";
import type { JobDetail, SceneElement } from "@/lib/types";
import { Strip, stripX, stripY } from "./SunPicker";

type Status = { label: string; tone: string };

/** Box-checking state of one planned element, from its owning view's step and verifier results. */
function elementStatus(job: JobDetail, e: SceneElement): Status {
  const step = job.steps.find((s) => s.face === elementOwner(e));
  if (!step || step.status !== "done") return { label: step?.status === "running" ? "painting" : "pending", tone: "text-mute" };
  const last = step.checks?.at(-1);
  if (!last) return { label: "painted", tone: "text-ink" };
  if (last.expectedVisible.includes(e.id)) return { label: "✓ seen", tone: "text-ink" };
  if (last.expectedMissing.includes(e.id)) return { label: "missing", tone: "text-alert" };
  return { label: "painted", tone: "text-ink" };
}

/** Views whose checks reported this element where it must not be (a duplicate). */
function flaggedIn(job: JobDetail, e: SceneElement): string[] {
  return job.steps.filter((s) => s.checks?.some((c) => c.forbiddenVisible.includes(e.id))).map((s) => s.face);
}

export function ScenePlanPanel({ job }: { job: JobDetail }) {
  const scene = job.scene;
  if (!scene) return null;
  const light = scene.light;
  return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex flex-col gap-2">
          <Strip>
            {light.kind !== "none" && (
              <circle cx={stripX(light.azimuth)} cy={stripY(light.elevation)} r={5} fill="none" stroke="#ffffff" strokeWidth={0.8} />
            )}
            {scene.elements.map((e, i) => (
              <g key={e.id}>
                <circle cx={stripX(e.azimuth)} cy={stripY(e.elevation)} r={6} fill="#ffffff" />
                <text x={stripX(e.azimuth)} y={stripY(e.elevation) + 3} textAnchor="middle" fontSize={7.5} className="fill-paper font-mono font-bold">{i + 1}</text>
              </g>
            ))}
          </Strip>
          <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-0.5 text-xs leading-snug">
            {(
              [
                ["summary", scene.summary],
                ["style", scene.style],
                ["camera", scene.camera],
                ["light", light.kind === "none" ? `none · ${light.description}` : `${light.kind} @ ${light.azimuth}° / ${light.elevation}° · ${light.description}`],
                ["sky", scene.sky],
                ["ground", scene.ground],
                ["ambient", scene.ambient.join("; ") || "–"],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-mono text-xs text-mute">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full font-mono text-xs">
            <thead className="text-left text-mute">
              <tr>
                <th className="py-1 pr-2 font-normal">#</th>
                <th className="py-1 pr-2 font-normal">element</th>
                <th className="py-1 pr-2 text-right font-normal">az°</th>
                <th className="py-1 pr-2 text-right font-normal">el°</th>
                <th className="py-1 pr-2 text-right font-normal">ext°</th>
                <th className="py-1 pr-2 font-normal">view</th>
                <th className="py-1 font-normal">status</th>
              </tr>
            </thead>
            <tbody>
              {scene.elements.map((e, i) => {
                const st = elementStatus(job, e);
                const flagged = flaggedIn(job, e);
                return (
                  <tr key={e.id} className="border-t border-rule align-top" title={e.description}>
                    <td className="py-1 pr-2 text-ink">{i + 1}</td>
                    <td className="py-1 pr-2 font-sans text-xs text-ink">{e.name}</td>
                    <td className="py-1 pr-2 text-right text-mute">{e.azimuth}</td>
                    <td className="py-1 pr-2 text-right text-mute">{e.elevation}</td>
                    <td className="py-1 pr-2 text-right text-mute">{e.extent}</td>
                    <td className="py-1 pr-2 text-mute">{elementOwner(e)}</td>
                    <td className="py-1">
                      <span className={st.tone}>{st.label}</span>
                      {flagged.length > 0 && <span className="ml-1.5 text-alert" title="a check saw this where it must not be">dup? {flagged.join(",")}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
  );
}
