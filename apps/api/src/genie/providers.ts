import { createGroq } from "@ai-sdk/groq";
import { generateText, Output } from "ai";
import { z } from "zod";
import { semanticFrameSchema, type SemanticFrame } from "./multilingual.js";

export type ProviderName = "gemini" | "sarvam" | "groq";

export interface SemanticExtractInput {
  systemPrompt: string;
  userPrompt: string;
  abortSignal: AbortSignal;
  onRequest?: () => void;
}

export interface SemanticExtractResult {
  provider: ProviderName;
  modelId: string;
  frame: SemanticFrame;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Provider-independent semantic extraction contract.
 * Designed so future phases can add optional `supportsToolLoop` / streaming adapters
 * without changing Genie orchestration or MCP contracts.
 */
export interface SemanticProvider {
  readonly name: ProviderName;
  readonly modelId: string;
  readonly supportsToolLoop: boolean;
  isConfigured(): boolean;
  extract(input: SemanticExtractInput): Promise<SemanticExtractResult>;
}

export class ProviderCallError extends Error {
  constructor(
    readonly provider: ProviderName,
    readonly statusCode: number | undefined,
    readonly retryable: boolean,
    readonly retryAfterMs: number | null,
    readonly category: "rate_limit" | "auth" | "timeout" | "network" | "malformed" | "server",
  ) {
    super(`Provider ${provider} failed (${category}${statusCode ? ` HTTP ${statusCode}` : ""})`);
  }
}

export function parseRetryAfter(headers: Headers | Record<string, string> | undefined): number | null {
  if (!headers) return null;
  const raw =
    headers instanceof Headers
      ? headers.get("retry-after")
      : (headers["retry-after"] ?? headers["Retry-After"]);
  if (!raw) return null;
  const sec = Number(raw);
  if (!Number.isFinite(sec) || sec < 0) return null;
  return Math.round(sec * 1000);
}

export function classifyHttpStatus(
  provider: ProviderName,
  status: number,
  retryAfterMs: number | null,
): ProviderCallError {
  if (status === 429) {
    return new ProviderCallError(provider, status, true, retryAfterMs, "rate_limit");
  }
  if (status === 401 || status === 403) {
    // Invalid credentials must NEVER be retried on the same provider.
    return new ProviderCallError(provider, status, false, null, "auth");
  }
  if (status >= 500) {
    return new ProviderCallError(provider, status, true, retryAfterMs, "server");
  }
  return new ProviderCallError(provider, status, false, null, "malformed");
}

export function classifyUnknownError(provider: ProviderName, err: unknown): ProviderCallError {
  if (err instanceof ProviderCallError) return err;
  if (err instanceof SyntaxError || err instanceof z.ZodError) {
    return new ProviderCallError(provider, undefined, false, null, "malformed");
  }
  if (err instanceof Error && ["AbortError", "TimeoutError"].includes(err.name)) {
    return new ProviderCallError(provider, undefined, true, null, "timeout");
  }
  const parsed = z
    .object({
      statusCode: z.number().optional(),
      responseHeaders: z.record(z.string()).optional(),
    })
    .safeParse(err);
  if (parsed.success && parsed.data.statusCode !== undefined) {
    return classifyHttpStatus(
      provider,
      parsed.data.statusCode,
      parseRetryAfter(parsed.data.responseHeaders),
    );
  }
  return new ProviderCallError(provider, undefined, true, null, "network");
}

const sarvamJsonSchema = {
  name: "semantic_frame",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "intent",
      "query",
      "cuisine",
      "diet",
      "excluded_allergens",
      "max_total",
      "max_eta",
      "min_spice_level",
      "max_spice_level",
      "quantity",
      "referenceIndex",
      "clarificationQuestion",
    ],
    properties: {
      intent: {
        type: "string",
        enum: ["read", "add", "set_quantity", "swap", "remove", "clear", "preview", "track", "cancel", "clarify"],
      },
      query: { type: ["string", "null"] },
      cuisine: { type: ["string", "null"] },
      diet: { type: ["string", "null"], enum: ["veg", "jain", "eggetarian", "nonveg", null] },
      excluded_allergens: { type: "array", items: { type: "string" } },
      max_total: { type: ["integer", "null"] },
      max_eta: { type: ["integer", "null"] },
      min_spice_level: { type: ["integer", "null"] },
      max_spice_level: { type: ["integer", "null"] },
      quantity: { type: ["integer", "null"] },
      referenceIndex: { type: ["integer", "null"] },
      clarificationQuestion: { type: ["string", "null"] },
    },
  },
};

const geminiSchema = {
  type: "OBJECT",
  properties: {
    intent: {
      type: "STRING",
      enum: ["read", "add", "set_quantity", "swap", "remove", "clear", "preview", "track", "cancel", "clarify"],
    },
    query: { type: "STRING", nullable: true },
    cuisine: { type: "STRING", nullable: true },
    diet: { type: "STRING", enum: ["veg", "jain", "eggetarian", "nonveg"], nullable: true },
    excluded_allergens: { type: "ARRAY", items: { type: "STRING" } },
    max_total: { type: "INTEGER", nullable: true },
    max_eta: { type: "INTEGER", nullable: true },
    min_spice_level: { type: "INTEGER", nullable: true },
    max_spice_level: { type: "INTEGER", nullable: true },
    quantity: { type: "INTEGER", nullable: true },
    referenceIndex: { type: "INTEGER", nullable: true },
    clarificationQuestion: { type: "STRING", nullable: true },
  },
  required: [
    "intent",
    "query",
    "cuisine",
    "diet",
    "excluded_allergens",
    "max_total",
    "max_eta",
    "min_spice_level",
    "max_spice_level",
    "quantity",
    "referenceIndex",
    "clarificationQuestion",
  ],
};

export function createGeminiSemanticProvider(
  apiKey: string | undefined,
  modelId: string,
): SemanticProvider {
  return {
    name: "gemini",
    modelId,
    supportsToolLoop: false,
    isConfigured: () => Boolean(apiKey),
    async extract(input) {
      if (!apiKey) throw new ProviderCallError("gemini", 401, false, null, "auth");
      input.onRequest?.();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      try {
        const res = await globalThis.fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: input.systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: input.userPrompt }] }],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 1024,
              responseMimeType: "application/json",
              responseSchema: geminiSchema,
            },
          }),
          signal: input.abortSignal,
        });
        if (!res.ok) {
          throw classifyHttpStatus("gemini", res.status, parseRetryAfter(res.headers));
        }
        const body = z
          .object({
            candidates: z
              .array(z.object({ content: z.object({ parts: z.array(z.object({ text: z.string() })).min(1) }) }))
              .min(1),
            usageMetadata: z
              .object({
                promptTokenCount: z.number().optional(),
                candidatesTokenCount: z.number().optional(),
              })
              .optional(),
          })
          .parse(await res.json());
        const frame = semanticFrameSchema.parse(JSON.parse(body.candidates[0]!.content.parts[0]!.text));
        return {
          provider: "gemini",
          modelId,
          frame,
          inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
        };
      } catch (err) {
        throw classifyUnknownError("gemini", err);
      }
    },
  };
}

export function createSarvamSemanticProvider(
  apiKey: string | undefined,
  modelId: string,
): SemanticProvider {
  return {
    name: "sarvam",
    modelId,
    supportsToolLoop: false,
    isConfigured: () => Boolean(apiKey),
    async extract(input) {
      if (!apiKey) throw new ProviderCallError("sarvam", 401, false, null, "auth");
      input.onRequest?.();
      try {
        const res = await globalThis.fetch("https://api.sarvam.ai/v2/chat/completions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "api-subscription-key": apiKey,
          },
          body: JSON.stringify({
            model: modelId,
            temperature: 0,
            max_tokens: 1024,
            messages: [
              { role: "system", content: input.systemPrompt },
              { role: "user", content: input.userPrompt },
            ],
            response_format: { type: "json_schema", json_schema: sarvamJsonSchema },
          }),
          signal: input.abortSignal,
        });
        if (!res.ok) {
          throw classifyHttpStatus("sarvam", res.status, parseRetryAfter(res.headers));
        }
        const body = z
          .object({
            choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
            usage: z
              .object({
                prompt_tokens: z.number().optional(),
                completion_tokens: z.number().optional(),
              })
              .optional(),
          })
          .parse(await res.json());
        const frame = semanticFrameSchema.parse(JSON.parse(body.choices[0]!.message.content));
        return {
          provider: "sarvam",
          modelId,
          frame,
          inputTokens: body.usage?.prompt_tokens ?? 0,
          outputTokens: body.usage?.completion_tokens ?? 0,
        };
      } catch (err) {
        throw classifyUnknownError("sarvam", err);
      }
    },
  };
}

export function createGroqSemanticProvider(
  apiKey: string | undefined,
  modelId: string,
): SemanticProvider {
  return {
    name: "groq",
    modelId,
    supportsToolLoop: true,
    isConfigured: () => Boolean(apiKey),
    async extract(input) {
      if (!apiKey) throw new ProviderCallError("groq", 401, false, null, "auth");
      const groq = createGroq({
        apiKey,
        fetch: async (url, init) => {
          input.onRequest?.();
          return globalThis.fetch(url, init);
        },
      });
      try {
        const res = await generateText({
          model: groq(modelId),
          output: Output.object({ schema: semanticFrameSchema }),
          providerOptions: {
            groq: { structuredOutputs: true, strictJsonSchema: true },
          },
          system: input.systemPrompt,
          prompt: input.userPrompt,
          maxRetries: 0,
          maxOutputTokens: 1024,
          temperature: 0,
          abortSignal: input.abortSignal,
        });
        return {
          provider: "groq",
          modelId,
          frame: semanticFrameSchema.parse(res.output),
          inputTokens: res.usage.inputTokens ?? 0,
          outputTokens: res.usage.outputTokens ?? 0,
        };
      } catch (err) {
        throw classifyUnknownError("groq", err);
      }
    },
  };
}

export function safeProviderLog(
  event:
    | "semantic_provider_success"
    | "semantic_provider_failover"
    | "tool_provider_success"
    | "tool_provider_failover",
  details: {
    provider: ProviderName;
    modelId: string;
    elapsedMs: number;
    category?: string;
    statusCode?: number;
  },
) {
  // Structured log without API keys, authorization headers, or user PII/messages.
  console.info(JSON.stringify({ event, ...details }));
}

/**
 * Bounded per-provider concurrency limiter so bursty traffic does not exhaust
 * upstream RPM/TPM quotas. Abort-aware so timed-out requests never leak slots.
 */
export class ProviderConcurrencyLimiter {
  private readonly active = new Map<ProviderName, number>();
  private readonly queues = new Map<ProviderName, Array<() => void>>();

  constructor(private readonly maxConcurrentPerProvider = 3) {}

  async acquire(provider: ProviderName, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw new ProviderCallError(provider, undefined, true, null, "timeout");
    }
    const current = this.active.get(provider) ?? 0;
    if (current < this.maxConcurrentPerProvider) {
      this.active.set(provider, current + 1);
      return () => this.release(provider);
    }
    await new Promise<void>((resolve, reject) => {
      const q = this.queues.get(provider) ?? [];
      const onAbort = () => {
        const idx = q.indexOf(wake);
        if (idx >= 0) q.splice(idx, 1);
        reject(new ProviderCallError(provider, undefined, true, null, "timeout"));
      };
      const wake = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      q.push(wake);
      this.queues.set(provider, q);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    this.active.set(provider, (this.active.get(provider) ?? 0) + 1);
    return () => this.release(provider);
  }

  private release(provider: ProviderName) {
    const nextCount = Math.max(0, (this.active.get(provider) ?? 1) - 1);
    this.active.set(provider, nextCount);
    const q = this.queues.get(provider);
    const wake = q?.shift();
    if (wake) wake();
  }
}

export const defaultProviderLimiter = new ProviderConcurrencyLimiter(3);

/**
 * Bounded exponential backoff with jitter, respecting Retry-After when present.
 */
export function computeBackoffMs(
  attemptIndex: number,
  retryAfterMs: number | null,
  baseDelayMs = 1000,
  maxDelayMs = 15_000,
): number {
  if (retryAfterMs !== null) {
    return Math.max(500, Math.min(maxDelayMs, retryAfterMs));
  }
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** attemptIndex);
  return Math.max(250, Math.round(exp * (0.5 + Math.random() * 0.5)));
}

export async function runSemanticFailover(
  providers: readonly SemanticProvider[],
  input: SemanticExtractInput,
  limiter: ProviderConcurrencyLimiter = defaultProviderLimiter,
): Promise<SemanticExtractResult> {
  const configured = providers.filter((p) => p.isConfigured());
  if (!configured.length) {
    throw new ProviderCallError("gemini", 401, false, null, "auth");
  }

  let lastError: ProviderCallError | undefined;
  for (const provider of configured) {
    const maxAttempts = 2; // At most 1 short retry on transient 429/5xx, then fail over.
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const started = Date.now();
      let release: (() => void) | undefined;
      try {
        release = await limiter.acquire(provider.name, input.abortSignal);
        const result = await provider.extract(input);
        safeProviderLog("semantic_provider_success", {
          provider: provider.name,
          modelId: provider.modelId,
          elapsedMs: Date.now() - started,
        });
        return result;
      } catch (rawErr) {
        const err = classifyUnknownError(provider.name, rawErr);
        lastError = err;
        safeProviderLog("semantic_provider_failover", {
          provider: provider.name,
          modelId: provider.modelId,
          elapsedMs: Date.now() - started,
          category: err.category,
          ...(err.statusCode !== undefined ? { statusCode: err.statusCode } : {}),
        });
        if (!err.retryable || attempt >= maxAttempts) break;
        if (err.retryAfterMs !== null && err.retryAfterMs > 15_000) break;
        const waitMs = computeBackoffMs(attempt - 1, err.retryAfterMs);
        await new Promise((r) => setTimeout(r, waitMs));
      } finally {
        release?.();
      }
    }
  }

  throw lastError ?? new ProviderCallError("gemini", 500, false, null, "server");
}
