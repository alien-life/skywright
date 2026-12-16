import { interact, modelOutput } from "../providers/google";
import { openaiClient } from "../providers/openai";
import type { TextEngine } from "../providers/catalog";

/**
 * One structured question to a text/vision model, on whichever provider the engine names.
 * Planning and checking go through here so they don't care which key is available.
 */
export interface Ask {
  /** standing instructions for the model */
  instructions?: string;
  text: string;
  /** optional JPEG for the model to look at, base64 without a data: prefix */
  jpeg?: string;
  schemaName: string;
  schema: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface Answer<T> {
  data: T;
  usage: { inputTokens: number; outputTokens: number };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Models asked for JSON occasionally wrap it in a code fence anyway. */
function parseJson<T>(text: string, who: string): T {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`${who}: answer was not JSON (${body.slice(0, 120) || "empty"})`);
  }
}

export async function askJson<T>(engine: TextEngine, ask: Ask): Promise<Answer<T>> {
  if (engine.provider === "openai") {
    const res = await openaiClient().responses.create(
      {
        model: engine.model,
        instructions: ask.instructions,
        reasoning: { effort: engine.effort as "low" | "medium" | "high" },
        input: ask.jpeg
          ? [{ role: "user", content: [{ type: "input_text", text: ask.text }, { type: "input_image", image_url: `data:image/jpeg;base64,${ask.jpeg}`, detail: "high" }] }]
          : ask.text,
        text: { format: { type: "json_schema", name: ask.schemaName, schema: ask.schema, strict: true } },
      },
      { signal: ask.signal },
    );
    return { data: parseJson<T>(res.output_text, "openai"), usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 } };
  }

  const res = await interact(
    {
      model: engine.model,
      ...(ask.instructions ? { system_instruction: ask.instructions } : {}),
      input: [{ type: "text", text: ask.text }, ...(ask.jpeg ? [{ type: "image", mime_type: "image/jpeg", data: ask.jpeg }] : [])],
      response_format: { type: "text", mime_type: "application/json", schema: ask.schema },
      generation_config: { thinking_level: engine.effort },
    },
    ask.signal,
  );
  const text = res.output_text ?? modelOutput(res).filter((c) => c.type === "text" && c.text).map((c) => c.text).join("");
  if (!text) throw new Error("google: the text model returned no text");
  // the reference doesn't name the usage fields; take the likely ones and count nothing otherwise
  const u = res.usage ?? {};
  return { data: parseJson<T>(text, "google"), usage: { inputTokens: num(u.total_input_tokens ?? u.input_tokens), outputTokens: num(u.total_output_tokens ?? u.output_tokens) } };
}
