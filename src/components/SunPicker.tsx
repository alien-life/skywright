"use client";

import type { SunSpec } from "@/lib/types";

export const STRIP_W = 288, STRIP_H = 72;
const EL_MIN = -15, EL_MAX = 90;
export const stripX = (az: number) => ((az + 180) / 360) * STRIP_W;
export const stripY = (el: number) => ((EL_MAX - Math.max(EL_MIN, el)) / (EL_MAX - EL_MIN)) * STRIP_H;

const LABELS: [text: string, az: number, anchor: "start" | "middle" | "end"][] = [
  ["Behind", -176, "start"], ["Left", -90, "middle"], ["Front", 0, "middle"], ["Right", 90, "middle"], ["Behind", 176, "end"],
];

/** The whole panorama as a strip: behind, left, front, right, behind, with the horizon drawn in. Labels sit at the top, clear of anything placed near the horizon. */
export function Strip({ children, className = "", ...rest }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox={`0 0 ${STRIP_W} ${STRIP_H}`} className={`w-full border border-rule ${className}`} {...rest}>
      <rect width={STRIP_W} height={stripY(0)} fill="#ffffff" fillOpacity={0.05} />
      <rect y={stripY(0)} width={STRIP_W} height={STRIP_H - stripY(0)} fill="#ffffff" fillOpacity={0.14} />
      {[-135, -45, 45, 135].map((a) => <line key={a} x1={stripX(a)} x2={stripX(a)} y1={0} y2={STRIP_H} stroke="#ffffff" strokeOpacity={0.22} strokeWidth={0.5} />)}
      <line x1={0} x2={STRIP_W} y1={stripY(0)} y2={stripY(0)} stroke="#ffffff" strokeOpacity={0.8} strokeWidth={0.6} />
      {LABELS.map(([text, az, anchor]) => (
        <text key={`${text}${az}`} x={stripX(az)} y={7} textAnchor={anchor} fontSize={4.2} letterSpacing={0.5} fontWeight={600} className="fill-mute uppercase">{text}</text>
      ))}
      {children}
    </svg>
  );
}

function describe({ azimuth, elevation }: SunSpec): string {
  const a = Math.abs(azimuth);
  const side = a < 8 ? "straight ahead" : a > 172 ? "directly behind you" : `${Math.round(a)}° to the ${azimuth > 0 ? "right" : "left"}`;
  const height = elevation < 0 ? "just below the horizon" : elevation < 12 ? "low on the horizon" : elevation > 60 ? "high overhead" : `${Math.round(elevation)}° up`;
  return `${side}, ${height}`;
}

/** Put the sun where you want it by clicking or dragging on the panorama strip. */
export function SunField({ sun, onChange }: { sun: SunSpec; onChange: (sun: SunSpec) => void }) {
  const set = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const az = Math.round(((e.clientX - r.left) / r.width) * 360 - 180);
    const el = Math.round(EL_MAX - ((e.clientY - r.top) / r.height) * (EL_MAX - EL_MIN));
    onChange({ azimuth: Math.max(-180, Math.min(180, az)), elevation: Math.max(EL_MIN, Math.min(EL_MAX, el)) });
  };
  const nudge = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
    if (!d) return;
    e.preventDefault();
    onChange({ azimuth: Math.max(-180, Math.min(180, sun.azimuth + d[0])), elevation: Math.max(EL_MIN, Math.min(EL_MAX, sun.elevation + d[1])) });
  };
  return (
    <div className="flex flex-col gap-3">
      <Strip
        role="slider"
        tabIndex={0}
        aria-label="Sun position"
        aria-valuemin={-180}
        aria-valuemax={180}
        aria-valuenow={sun.azimuth}
        aria-valuetext={describe(sun)}
        className="cursor-crosshair touch-none"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
        onPointerMove={(e) => e.buttons & 1 && set(e)}
        onKeyDown={nudge}
      >
        <circle cx={stripX(sun.azimuth)} cy={stripY(sun.elevation)} r={8} fill="none" stroke="#ffffff" strokeWidth={0.5} />
        <circle cx={stripX(sun.azimuth)} cy={stripY(sun.elevation)} r={4} fill="#ffffff" />
      </Strip>
      <p className="text-sm text-mute">
        Click or drag to place the sun. <span className="text-ink">Now: {describe(sun)}.</span>
      </p>
    </div>
  );
}
