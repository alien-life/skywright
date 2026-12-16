"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyProvider } from "@/lib/keys";
import type { KeyStatus } from "@/lib/types";
import { api, type Keys } from "./api";
import { Alert, Button, caps, fieldCls, Icon, Spinner, TextButton } from "./ui";

const PROVIDERS: { id: KeyProvider; name: string; unlocks: string; getKey: string }[] = [
  { id: "openai", name: "OpenAI", unlocks: "GPT Image models, and the scene planning used with every model", getKey: "https://platform.openai.com/api-keys" },
  { id: "google", name: "Google", unlocks: "Nano Banana", getKey: "https://aistudio.google.com/apikey" },
];

function describe(s: KeyStatus): string {
  if (s.source === "saved") return `Key saved, ending in ${s.ending}`;
  if (s.source === "env") return `Using the key from .env, ending in ${s.ending}`;
  return "No key yet";
}

function KeyRow({ provider, status, onSaved }: { provider: (typeof PROVIDERS)[number]; status: KeyStatus; onSaved: (keys: Keys) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const save = async (key: string | null, force = false) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await api.saveKey(provider.id, key, force);
      setValue("");
      setNote(!key ? "Saved key removed." : res.verified ? `${provider.name} accepted this key.` : force ? "Saved without checking. The first skybox will show whether it works." : `Saved, but it couldn't be confirmed: ${res.warning ?? "no answer from the provider"}.`);
      onSaved(res.keys);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="border-t border-rule py-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) save(value.trim());
      }}
    >
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-xl font-bold">{provider.name}</h3>
        <a href={provider.getKey} target="_blank" rel="noreferrer" className="text-sm underline decoration-1 underline-offset-4 hover:decoration-2">
          Get a key
        </a>
      </div>
      <p className="mt-1 text-sm text-mute">For {provider.unlocks}.</p>
      <p className="mt-3 flex items-center gap-2 text-sm">
        <span className={`size-2 shrink-0 ${status.problem ? "bg-alert" : status.source ? "bg-ink" : "border border-ink"}`} />
        {describe(status)}
        {status.source === "saved" && !busy && (
          <TextButton className="ml-1 text-mute" onClick={() => save(null)}>
            Remove
          </TextButton>
        )}
      </p>
      {status.problem && (
        <Alert className="mt-3">
          {provider.name} is refusing this key: &ldquo;{status.problem}&rdquo; Paste a working one below.
        </Alert>
      )}
      <div className="mt-4 flex gap-2">
        <label className="sr-only" htmlFor={`key-${provider.id}`}>
          {provider.name} API key
        </label>
        <input
          id={`key-${provider.id}`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={status.source ? "Paste a new key to replace it" : "Paste your key"}
          className={`${fieldCls} h-12 font-mono`}
        />
        <Button type="submit" tone="primary" disabled={!value.trim() || busy} className="w-28">
          {busy ? <Spinner /> : "Save"}
        </Button>
      </div>
      {error && (
        <Alert className="mt-3">
          {provider.name} said this key isn&apos;t valid, so it wasn&apos;t saved: &ldquo;{error}&rdquo;{" "}
          {value.trim() && (
            <TextButton className="font-semibold" onClick={() => save(value.trim(), true)}>
              Save it anyway
            </TextButton>
          )}
        </Alert>
      )}
      {note && (
        <p className="mt-3 flex items-center gap-2 text-sm">
          <Icon.check />
          {note}
        </p>
      )}
    </form>
  );
}

/** Where API keys are entered. A key is checked with its provider before it is saved. */
export function KeysDialog({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [keys, setKeys] = useState<Keys | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      api.keys().then((r) => setKeys(r.keys)).catch((e) => setError((e as Error).message));
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="keys-title"
      className="m-auto w-[min(36rem,calc(100vw-2rem))] glass-strong border border-rule p-0 text-ink backdrop:bg-black/55"
    >
      <div className="px-6 pt-6 sm:px-8 sm:pt-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className={`${caps} text-mute`}>Settings</p>
            <h2 id="keys-title" className="mt-1 text-3xl font-bold tracking-tight">
              API keys
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-2 grid size-10 place-items-center hover:bg-wash">
            <Icon.close />
          </button>
        </div>
        <p className="mt-3 pb-6 text-sm leading-relaxed text-mute">
          Skyboxes are painted by image models you pay for directly. A key is checked when you save it, kept on this server, and never shown again.
        </p>
        {error && <Alert className="mb-6">Couldn&apos;t load the current keys. {error}</Alert>}
        {keys && PROVIDERS.map((p) => <KeyRow key={p.id} provider={p} status={keys[p.id]} onSaved={(k) => { setKeys(k); onChanged(); }} />)}
      </div>
    </dialog>
  );
}
