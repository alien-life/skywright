"use client";

import { useState, type ReactNode } from "react";

/* ---------- type ---------- */

/** Small capitals for labels and controls. */
export const caps = "text-[11px] font-semibold uppercase tracking-[0.14em]";

/* ---------- buttons ---------- */

const TONES = {
  /** The one next step. At most one per screen. */
  primary: "bg-ink text-paper border border-ink hover:bg-transparent hover:text-ink",
  secondary: "border border-ink/70 text-ink hover:bg-ink hover:text-paper",
  quiet: "border border-rule text-ink hover:border-ink",
  danger: "border border-transparent text-alert hover:border-alert",
} as const;

const SIZES = { md: "h-12 px-6 text-xs", sm: "h-9 px-3.5 text-[11px]" } as const;

export function Button({
  children,
  tone = "secondary",
  size = "md",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES; size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center gap-2 font-semibold uppercase tracking-[0.12em] transition-colors disabled:pointer-events-none disabled:opacity-30 ${TONES[tone]} ${SIZES[size]} ${className}`}
    >
      {children}
    </button>
  );
}

/** A text link that reads as one: underlined, no box. */
export function TextButton({ children, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={`underline decoration-1 underline-offset-4 transition-colors hover:decoration-2 ${className}`}>
      {children}
    </button>
  );
}

/** Copies a piece of text and says so for a moment, so there is no doubt it worked. */
export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return (
    <button type="button" onClick={copy} className={`inline-flex items-center gap-1.5 underline decoration-1 underline-offset-4 hover:decoration-2 ${className}`}>
      {state === "copied" ? <Icon.check /> : <Icon.copy />}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : label}</span>
    </button>
  );
}

/** A small set of mutually exclusive choices, all visible at once. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  inverse = false,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  /** floating directly on the sky rather than inside a panel: brings its own glass */
  inverse?: boolean;
}) {
  const on = "bg-ink text-paper";
  const off = "text-ink hover:bg-wash";
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex ${inverse ? "glass border border-rule" : "border border-rule"}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`h-10 px-4 text-sm transition-colors ${value === o.value ? on : off}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const fieldCls = "h-10 w-full rounded-none border border-rule bg-wash px-3 text-sm text-ink outline-none transition-colors placeholder:text-faint hover:border-ink/60 focus:border-ink";

/** A select with square corners. The native arrow goes with `appearance: none`, so it draws its own. */
export function Select({ className = "", children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`relative block ${className}`}>
      <select {...rest} className={`${fieldCls} appearance-none pr-9`}>
        {children}
      </select>
      <Icon.chevron className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rotate-90" />
    </span>
  );
}

/** Something went wrong, said once, with what to do next inside it. */
export function Alert({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div role="alert" className={`flex items-start gap-2.5 border-l-4 border-alert bg-wash px-4 py-3 text-sm leading-relaxed ${className}`}>
      <Icon.alert className="mt-1 text-alert" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ---------- icons (16px, stroke) ---------- */

function Svg({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden className={`shrink-0 ${className}`}>
      {children}
    </svg>
  );
}

type IconProps = { className?: string };
export const Icon = {
  back: (p: IconProps) => <Svg {...p}><path d="M9.5 3.5 5 8l4.5 4.5" /></Svg>,
  plus: (p: IconProps) => <Svg {...p}><path d="M8 3v10M3 8h10" /></Svg>,
  minus: (p: IconProps) => <Svg {...p}><path d="M3 8h10" /></Svg>,
  close: (p: IconProps) => <Svg {...p}><path d="m3.5 3.5 9 9M12.5 3.5l-9 9" /></Svg>,
  download: (p: IconProps) => <Svg {...p}><path d="M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10" /></Svg>,
  check: (p: IconProps) => <Svg {...p}><path d="m3.5 8.5 3 3 6-7" /></Svg>,
  chevron: (p: IconProps) => <Svg {...p}><path d="m6 3.5 4.5 4.5L6 12.5" /></Svg>,
  expand: (p: IconProps) => <Svg {...p}><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" /></Svg>,
  copy: (p: IconProps) => <Svg {...p}><path d="M5.5 5.5h8v8h-8zM2.5 10.5v-8h8" /></Svg>,
  alert: (p: IconProps) => <Svg {...p}><path d="M8 2.5 14 13H2zM8 6.5v3M8 11.25v.01" /></Svg>,
};

export function Spinner({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

/** The mark: a crescent moon and three stars. Same drawing as the site icon (app/icon.svg); here the stars twinkle, each out of step with the others. */
export function Logo() {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" fill="currentColor" aria-hidden className="shrink-0 overflow-visible">
      <mask id="logo-bite">
        <rect width="32" height="32" fill="#fff" />
        <circle cx="18.6" cy="13.4" r="8.2" fill="#000" />
      </mask>
      <circle cx="13.8" cy="17.6" r="9.6" mask="url(#logo-bite)" />
      <path className="twinkle" d="M23.5 4.2 24.75 7.75 28.3 9 24.75 10.25 23.5 13.8 22.25 10.25 18.7 9 22.25 7.75Z" />
      <path className="twinkle" style={{ animationDelay: "-1.1s" }} d="M27.2 16.6 27.9 18.5 29.8 19.2 27.9 19.9 27.2 21.8 26.5 19.9 24.6 19.2 26.5 18.5Z" />
      <path className="twinkle" style={{ animationDelay: "-2s" }} d="M19 2.2 19.5 3.5 20.8 4 19.5 4.5 19 5.8 18.5 4.5 17.2 4 18.5 3.5Z" />
    </svg>
  );
}

/* ---------- time ---------- */

export function duration(from: string | null, to: string | null, now = Date.now()): string {
  if (!from) return "–";
  const ms = (to ? Date.parse(to) : now) - Date.parse(from);
  if (ms < 0) return "–";
  if (ms < 60_000) return `${Math.max(0, Math.round(ms / 1000))}s`;
  return `${Math.floor(ms / 60_000)}m ${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}s`;
}

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
