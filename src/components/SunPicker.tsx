"use client";

import type { LightMode, SunSpec } from "@/lib/types";
import { fieldCls } from "./ui";

export const STRIP_W = 288, STRIP_H = 72;
const EL_MIN = -15, EL_MAX = 90;
export const stripX = (az: number) => ((az + 180) / 360) * STRIP_W;
export const stripY = (el: number) => ((EL_MAX - Math.max(EL_MIN, el)) / (EL_MAX - EL_MIN)) * STRIP_H;

/** Mini equirect strip (B L F R B) with face divisions and a horizon line. */
export function Strip({ children, ...rest }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox={`0 0 ${STRIP_W} ${STRIP_H}`} className="w-full rounded border border-zinc-800 bg-zinc-950" {...rest}>
      <rect x={0} y={stripY(0)} width={STRIP_W} height={STRIP_H - stripY(0)} fill="#1c1917" />
      {[-135, -45, 45, 135].map((a) => <line key={a} x1={stripX(a)} x2={stripX(a)} y1={0} y2={STRIP_H} stroke="#3f3f46" strokeDasharray="2 3" />)}
      <line x1={0} x2={STRIP_W} y1={stripY(0)} y2={stripY(0)} stroke="#52525b" />
      {[["B", -157.5], ["L", -90], ["F", 0], ["R", 90], ["B", 157.5]].map(([l, a]) => (
        <text key={`${l}${a}`} x={stripX(a as number)} y={STRIP_H - 5} textAnchor="middle" className="fill-zinc-500 font-mono" fontSize={9}>{l}</text>
      ))}
      {children}
    </svg>
  );
}

const MODES: { id: LightMode; label: string }[] = [
  { id: "auto", label: "auto (planner)" },
  { id: "lock", label: "lock" },
  { id: "off", label: "off" },
];

/** Key-light control: let the planner place it, pin it by click/drag on the strip, or leave it to the prompt. */
export function LightPicker({ mode, sun, planner, onChange }: { mode: LightMode; sun: SunSpec; planner: boolean; onChange: (mode: LightMode, sun: SunSpec) => void }) {
  const set = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const az = Math.round(((e.clientX - r.left) / r.width) * 360 - 180);
    const el = Math.round(EL_MAX - ((e.clientY - r.top) / r.height) * (EL_MAX - EL_MIN));
    onChange("lock", { azimuth: Math.max(-180, Math.min(180, az)), elevation: Math.max(EL_MIN, Math.min(EL_MAX, el)) });
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-500">
        key light
        <div className="ml-auto flex gap-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={m.id === "auto" && !planner}
              onClick={() => onChange(m.id, sun)}
              className={`rounded px-1.5 py-0.5 disabled:opacity-30 ${mode === m.id ? "bg-zinc-700 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      {mode === "lock" && (
        <>
          <Strip className="w-full cursor-crosshair touch-none rounded border border-zinc-800 bg-zinc-950" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }} onPointerMove={(e) => e.buttons & 1 && set(e)}>
            <circle cx={stripX(sun.azimuth)} cy={stripY(sun.elevation)} r={5} fill="#fbbf24" stroke="#78350f" />
          </Strip>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
              az°
              <input type="number" min={-180} max={180} value={sun.azimuth} onChange={(e) => onChange("lock", { ...sun, azimuth: Number(e.target.value) })} className={fieldCls} />
            </label>
            <label className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
              el°
              <input type="number" min={EL_MIN} max={EL_MAX} value={sun.elevation} onChange={(e) => onChange("lock", { ...sun, elevation: Number(e.target.value) })} className={fieldCls} />
            </label>
          </div>
        </>
      )}
      <p className="text-[11px] leading-snug text-zinc-600">
        {mode === "auto" && "The scene planner picks one sun/moon (or none for neon/interiors) and every view's prompt places it relative to its own camera."}
        {mode === "lock" && "Every view's prompt places this light relative to its own camera, with matching shadows and sky gradient."}
        {mode === "off" && "Lighting is left to the prompt text (each view may invent its own)."}
      </p>
    </div>
  );
}
