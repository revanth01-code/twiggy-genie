import { setTimeout as delay } from "node:timers/promises";
import { createGroq } from "@ai-sdk/groq";
import { generateText, tool, type ToolSet } from "ai";
import { z } from "zod";
import {
  ProviderCallError,
  classifyHttpStatus,
  classifyUnknownError,
  computeBackoffMs,
  defaultProviderLimiter,
  parseRetryAfter,
  safeProviderLog,
  type ProviderName,
} from "./providers.js";

/**
 * State-mutating MCP tools. Once any of these has been dispatched in a turn,
 * provider failover and replay are strictly prohibited to prevent duplicate side effects.
 */
export const MUTATING_TOOLS = new Set([
  "add_to_cart",
  "update_cart",
  "set_order_constraints",
  "cancel_order",
  "preview_order",
  "reorder_items",
  "update_my_preferences",
  "reset_my_preferences",
]);

export type NeutralToolCall = {
  id: string;
  name: string;
  rawArgs: unknown;
  thoughtSignature?: string;
};

export type NeutralMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: NeutralToolCall[] }
  | {
      role: "tool";
      toolCallId: string;
      name: string;
      result: Record<string, unknown>;
    };

export interface ToolSpec {
  // Permit stricter model-facing parameters while retaining validated defaults.
  providerSchema?: z.ZodTypeAny;
  terminal?: boolean;
  // Only local, read-only result selectors may ask for a corrected answer.
  validateSelection?: (args: Record<string, unknown>) => boolean;
  invalidSelection?: (canRetry: boolean) => Record<string, unknown>;
  enabled?: () => boolean;
  name: string;
  description: string;
  inputSchema: z.ZodTypeAny;
  execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

export type Attempt = {
  step: number;
  attempt: number;
  queueMs: number;
  providerMs: number;
  retryMs: number;
  bytes?: number;
  status?: number;
  category?: string;
};

export interface ToolLoopStepInput {
  onBytes?: (bytes: number) => void;
  instructions: string;
  messages: readonly NeutralMessage[];
  tools: readonly ToolSpec[];
  toolChoice: "auto" | "required";
  maxOutputTokens: number;
  abortSignal: AbortSignal;
  onRequest?: () => void;
}

export interface ToolLoopStepResult {
  totalTokens?: number;
  thoughtTokens?: number;
  cachedTokens?: number;
  missingUsage?: boolean;
  text: string;
  toolCalls: NeutralToolCall[];
  inputTokens: number;
  outputTokens: number;
  finishReason: string;
}

export interface ConversationToolProvider {
  readonly name: ProviderName;
  readonly modelId: string;
  readonly supportsToolCalling: boolean;
  isConfigured(): boolean;
  step(input: ToolLoopStepInput): Promise<ToolLoopStepResult>;
}

export class ToolLoopError extends Error {
  constructor(
    readonly code:
      "INVALID_TOOL_ARGUMENTS" | "GENIE_TIMEOUT" | "GENIE_TOOL_LIMIT",
    readonly mutationDispatched: boolean,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface RunToolLoopInput {
  // Simplified path only. A discarded malformed step has no tool side effects.
  recoverMalformed?: boolean;
  validateReply?: (text: string) => boolean;
  onStep?: (result: ToolLoopStepResult) => void;
  onAttempt?: (attempt: Attempt) => void;
  providers: readonly ConversationToolProvider[];
  instructions: string;
  messages: readonly NeutralMessage[];
  tools: readonly ToolSpec[];
  toolChoice: "auto" | "required";
  maxSteps: number;
  maxToolCalls: number;
  maxOutputTokens: number;
  abortSignal: AbortSignal;
  onRequest?: () => void;
  onTextDelta?: (delta: string) => void;
  onMutationDispatched?: (toolName: string) => void;
}

export interface RunToolLoopResult {
  text: string;
  mutated: boolean;
  mutationDispatched: boolean;
  lastMutatingTool: string | undefined;
  steps: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  provider: ProviderName;
  modelId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Converts an AI SDK ToolSet (created by `createGenieToolRegistry` + `selectTools`)
 * into provider-neutral `ToolSpec[]` preserving original Zod `inputSchema`s.
 */
export function toolSetToSpecs(tools: ToolSet): ToolSpec[] {
  return Object.entries(tools).map(([name, entry]) => {
    const rec = entry as unknown as {
      description?: string;
      inputSchema?: z.ZodTypeAny;
      execute?: (
        args: Record<string, unknown>,
        opts?: unknown,
      ) => Promise<Record<string, unknown>>;
    };
    if (!rec.inputSchema || !rec.execute) {
      throw new Error(`Tool ${name} is missing inputSchema or execute`);
    }
    return {
      name,
      description: rec.description ?? name,
      inputSchema: rec.inputSchema,
      execute: (args) => rec.execute!(args, {}),
    };
  });
}

type JsonSchemaNode = Record<string, unknown>;

/**
 * Minimal Zod-to-JSON-Schema converter tailored for Genie's tool schemas.
 * Flattens `ZodDiscriminatedUnion` (used by `update_cart`) into an object schema
 * compatible with both Gemini `functionDeclarations` and OpenAI-style `tools`.
 * Authoritative validation ALWAYS runs locally via `inputSchema.safeParse()`.
 */
export function zodToToolJsonSchema(
  schema: z.ZodTypeAny,
  forGemini: boolean,
): JsonSchemaNode {
  const t = (kind: string) =>
    forGemini ? kind.toUpperCase() : kind.toLowerCase();
  const def = schema._def as {
    typeName?: string;
    innerType?: z.ZodTypeAny;
    shape?: () => Record<string, z.ZodTypeAny>;
    options?: z.ZodTypeAny[];
    discriminator?: string;
    values?: string[];
    value?: unknown;
    type?: z.ZodTypeAny;
    checks?: Array<{ kind?: string }>;
  };

  switch (def.typeName) {
    case "ZodOptional":
    case "ZodDefault":
      return zodToToolJsonSchema(def.innerType!, forGemini);
    case "ZodString":
      return { type: t("string") };
    case "ZodNumber": {
      const isInt = Boolean(def.checks?.some((c) => c.kind === "int"));
      return { type: t(isInt ? "integer" : "number") };
    }
    case "ZodBoolean":
      return { type: t("boolean") };
    case "ZodEnum":
      return { type: t("string"), enum: def.values ?? [] };
    case "ZodLiteral":
      return { type: t("string"), enum: [String(def.value)] };
    case "ZodArray":
      return {
        type: t("array"),
        items: zodToToolJsonSchema(def.type!, forGemini),
      };
    case "ZodObject": {
      const shape = def.shape ? def.shape() : {};
      const properties: Record<string, JsonSchemaNode> = {};
      const required: string[] = [];
      for (const [key, field] of Object.entries(shape)) {
        properties[key] = zodToToolJsonSchema(field, forGemini);
        const fieldDef = field._def as { typeName?: string };
        if (
          fieldDef.typeName !== "ZodOptional" &&
          fieldDef.typeName !== "ZodDefault"
        ) {
          required.push(key);
        }
      }
      return {
        type: t("object"),
        properties,
        ...(required.length ? { required } : {}),
        ...(forGemini ? {} : { additionalProperties: false }),
      };
    }
    case "ZodDiscriminatedUnion": {
      const mergedProps: Record<string, JsonSchemaNode> = {};
      const opValues: string[] = [];
      const discriminator = def.discriminator ?? "operation";
      for (const option of def.options ?? []) {
        const optSchema = zodToToolJsonSchema(option, forGemini);
        const props = (optSchema.properties ?? {}) as Record<
          string,
          JsonSchemaNode
        >;
        for (const [k, v] of Object.entries(props)) {
          if (k === discriminator && Array.isArray(v.enum)) {
            opValues.push(...v.enum.map(String));
          } else {
            mergedProps[k] = v;
          }
        }
      }
      if (opValues.length) {
        mergedProps[discriminator] = { type: t("string"), enum: opValues };
      }
      return {
        type: t("object"),
        properties: mergedProps,
        required: [discriminator],
      };
    }
    default:
      return { type: t("string") };
  }
}

export function createGeminiToolLoopProvider(
  apiKey: string | undefined,
  modelId: string,
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): ConversationToolProvider {
  const schemas = new WeakMap<z.ZodTypeAny, JsonSchemaNode>();
  return {
    name: "gemini",
    modelId,
    supportsToolCalling: true,
    isConfigured: () => Boolean(apiKey),
    async step(input) {
      if (!apiKey)
        throw new ProviderCallError("gemini", 401, false, null, "auth");
      input.onRequest?.();

      const contents: Array<{
        role: string;
        parts: Array<Record<string, unknown>>;
      }> = [];
      for (const msg of input.messages) {
        if (msg.role === "user") {
          contents.push({ role: "user", parts: [{ text: msg.content }] });
        } else if (msg.role === "assistant") {
          const parts: Array<Record<string, unknown>> = [];
          if (msg.content) parts.push({ text: msg.content });
          for (const tc of msg.toolCalls ?? []) {
            parts.push({
              functionCall: {
                name: tc.name,
                args: isRecord(tc.rawArgs) ? tc.rawArgs : {},
              },
              ...(tc.thoughtSignature
                ? { thoughtSignature: tc.thoughtSignature }
                : {}),
            });
          }
          if (parts.length) contents.push({ role: "model", parts });
        } else if (msg.role === "tool") {
          const part = {
            functionResponse: {
              name: msg.name,
              response: msg.result,
            },
          };
          const prev = contents[contents.length - 1];
          if (
            prev &&
            prev.role === "user" &&
            prev.parts.some((p) => "functionResponse" in p)
          ) {
            prev.parts.push(part);
          } else {
            contents.push({ role: "user", parts: [part] });
          }
        }
      }

      const functionDeclarations = input.tools.map((t) => {
        const schema = t.providerSchema ?? t.inputSchema;
        const parameters =
          schemas.get(schema) ?? zodToToolJsonSchema(schema, true);
        schemas.set(schema, parameters);
        return { name: t.name, description: t.description, parameters };
      });

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      let res: Response;
      try {
        const body = JSON.stringify({
          systemInstruction: { parts: [{ text: input.instructions }] },
          contents,
          ...(functionDeclarations.length
            ? {
                tools: [{ functionDeclarations }],
                toolConfig: {
                  functionCallingConfig: {
                    mode: input.toolChoice === "required" ? "ANY" : "AUTO",
                  },
                },
              }
            : {}),
          generationConfig: {
            temperature: 0,
            maxOutputTokens: input.maxOutputTokens,
          },
        });
        input.onBytes?.(Buffer.byteLength(body));
        res = await fetchFn(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body,
          signal: input.abortSignal,
        });
      } catch (err) {
        throw classifyUnknownError("gemini", err);
      }

      if (!res.ok) {
        throw classifyHttpStatus(
          "gemini",
          res.status,
          parseRetryAfter(res.headers),
        );
      }

      let rawBody: unknown;
      try {
        rawBody = await res.json();
      } catch {
        throw new ProviderCallError(
          "gemini",
          res.status,
          false,
          null,
          "malformed",
        );
      }

      const parsed = z
        .object({
          candidates: z
            .array(
              z.object({
                finishReason: z.string().optional(),
                content: z
                  .object({
                    parts: z
                      .array(
                        z.object({
                          text: z.string().optional(),
                          thoughtSignature: z.string().optional(),
                          functionCall: z
                            .object({
                              name: z.string(),
                              args: z.unknown().optional(),
                            })
                            .optional(),
                        }),
                      )
                      .optional(),
                  })
                  .optional(),
              }),
            )
            .optional(),
          usageMetadata: z
            .object({
              promptTokenCount: z.number().optional(),
              candidatesTokenCount: z.number().optional(),
              totalTokenCount: z.number().optional(),
              thoughtsTokenCount: z.number().optional(),
              cachedContentTokenCount: z.number().optional(),
            })
            .optional(),
        })
        .safeParse(rawBody);

      if (!parsed.success || !parsed.data.candidates?.length) {
        throw new ProviderCallError(
          "gemini",
          res.status,
          false,
          null,
          "malformed",
        );
      }

      const candidate = parsed.data.candidates[0]!;
      const parts = candidate.content?.parts ?? [];
      const textParts: string[] = [];
      const toolCalls: NeutralToolCall[] = [];
      let callIdx = 0;

      for (const part of parts) {
        if (typeof part.text === "string" && part.text.length > 0) {
          textParts.push(part.text);
        }
        if (part.functionCall) {
          toolCalls.push({
            id: `gemini-call-${++callIdx}`,
            name: part.functionCall.name,
            rawArgs: part.functionCall.args ?? {},
            ...(part.thoughtSignature
              ? { thoughtSignature: part.thoughtSignature }
              : {}),
          });
        }
      }

      return {
        text: textParts.join(""),
        toolCalls,
        inputTokens: parsed.data.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: parsed.data.usageMetadata?.candidatesTokenCount ?? 0,
        totalTokens: parsed.data.usageMetadata?.totalTokenCount,
        thoughtTokens: parsed.data.usageMetadata?.thoughtsTokenCount,
        cachedTokens: parsed.data.usageMetadata?.cachedContentTokenCount,
        missingUsage:
          parsed.data.usageMetadata?.promptTokenCount == null ||
          parsed.data.usageMetadata.candidatesTokenCount == null,
        finishReason: candidate.finishReason ?? "STOP",
      };
    },
  };
}

export function createSarvamToolLoopProvider(
  apiKey: string | undefined,
  modelId: string,
  enabled: boolean,
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): ConversationToolProvider {
  return {
    name: "sarvam",
    modelId,
    supportsToolCalling: enabled,
    isConfigured: () => Boolean(apiKey) && enabled,
    async step(input) {
      if (!apiKey)
        throw new ProviderCallError("sarvam", 401, false, null, "auth");
      if (!enabled)
        throw new ProviderCallError(
          "sarvam",
          undefined,
          false,
          null,
          "malformed",
        );
      input.onRequest?.();

      const messages: Array<Record<string, unknown>> = [
        { role: "system", content: input.instructions },
      ];
      for (const msg of input.messages) {
        if (msg.role === "user") {
          messages.push({ role: "user", content: msg.content });
        } else if (msg.role === "assistant") {
          messages.push({
            role: "assistant",
            content: msg.content || null,
            ...(msg.toolCalls?.length
              ? {
                  tool_calls: msg.toolCalls.map((tc) => ({
                    id: tc.id,
                    type: "function",
                    function: {
                      name: tc.name,
                      arguments: JSON.stringify(
                        isRecord(tc.rawArgs) ? tc.rawArgs : {},
                      ),
                    },
                  })),
                }
              : {}),
          });
        } else if (msg.role === "tool") {
          messages.push({
            role: "tool",
            tool_call_id: msg.toolCallId,
            content: JSON.stringify(msg.result),
          });
        }
      }

      const toolsPayload = input.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: zodToToolJsonSchema(t.inputSchema, false),
        },
      }));

      let res: Response;
      try {
        res = await fetchFn("https://api.sarvam.ai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "api-subscription-key": apiKey,
          },
          body: JSON.stringify({
            model: modelId,
            messages,
            ...(toolsPayload.length
              ? {
                  tools: toolsPayload,
                  tool_choice: input.toolChoice,
                }
              : {}),
            temperature: 0,
            max_tokens: input.maxOutputTokens,
          }),
          signal: input.abortSignal,
        });
      } catch (err) {
        throw classifyUnknownError("sarvam", err);
      }

      if (!res.ok) {
        throw classifyHttpStatus(
          "sarvam",
          res.status,
          parseRetryAfter(res.headers),
        );
      }

      let rawBody: unknown;
      try {
        rawBody = await res.json();
      } catch {
        throw new ProviderCallError(
          "sarvam",
          res.status,
          false,
          null,
          "malformed",
        );
      }

      const parsed = z
        .object({
          choices: z
            .array(
              z.object({
                finish_reason: z.string().nullable().optional(),
                message: z.object({
                  content: z.string().nullable().optional(),
                  tool_calls: z
                    .array(
                      z.object({
                        id: z.string().optional(),
                        function: z.object({
                          name: z.string(),
                          arguments: z.string(),
                        }),
                      }),
                    )
                    .optional(),
                }),
              }),
            )
            .optional(),
          usage: z
            .object({
              prompt_tokens: z.number().optional(),
              completion_tokens: z.number().optional(),
            })
            .optional(),
        })
        .safeParse(rawBody);

      if (!parsed.success || !parsed.data.choices?.length) {
        throw new ProviderCallError(
          "sarvam",
          res.status,
          false,
          null,
          "malformed",
        );
      }

      const choice = parsed.data.choices[0]!;
      const toolCalls: NeutralToolCall[] = [];
      for (const [idx, tc] of (choice.message.tool_calls ?? []).entries()) {
        let rawArgs: unknown;
        try {
          rawArgs = tc.function.arguments.trim()
            ? JSON.parse(tc.function.arguments)
            : {};
        } catch {
          throw new ProviderCallError(
            "sarvam",
            res.status,
            false,
            null,
            "malformed",
          );
        }
        toolCalls.push({
          id: tc.id ?? `sarvam-call-${idx + 1}`,
          name: tc.function.name,
          rawArgs,
        });
      }

      return {
        text: choice.message.content ?? "",
        toolCalls,
        inputTokens: parsed.data.usage?.prompt_tokens ?? 0,
        outputTokens: parsed.data.usage?.completion_tokens ?? 0,
        finishReason: choice.finish_reason ?? "stop",
      };
    },
  };
}

export function createGroqToolLoopProvider(
  apiKey: string | undefined,
  modelId: string,
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): ConversationToolProvider {
  return {
    name: "groq",
    modelId,
    supportsToolCalling: true,
    isConfigured: () => Boolean(apiKey),
    async step(input) {
      if (!apiKey)
        throw new ProviderCallError("groq", 401, false, null, "auth");

      const groq = createGroq({
        apiKey,
        fetch: async (url, options) => {
          input.onRequest?.();
          return fetchFn(url, options);
        },
      });

      // Build AI SDK tools WITHOUT `execute` so `generateText` executes a single step
      // and delegates validation, allowlist checks, and execution to `runConversationToolLoop`.
      const aiTools: ToolSet = Object.fromEntries(
        input.tools.map((t) => [
          t.name,
          tool({
            description: t.description,
            inputSchema: t.inputSchema,
          }),
        ]),
      );

      const aiMessages = input.messages.map((msg) => {
        if (msg.role === "user") {
          return { role: "user" as const, content: msg.content };
        }
        if (msg.role === "assistant") {
          if (msg.toolCalls?.length) {
            return {
              role: "assistant" as const,
              content: [
                ...(msg.content
                  ? [{ type: "text" as const, text: msg.content }]
                  : []),
                ...msg.toolCalls.map((tc) => ({
                  type: "tool-call" as const,
                  toolCallId: tc.id,
                  toolName: tc.name,
                  input: isRecord(tc.rawArgs) ? tc.rawArgs : {},
                })),
              ],
            };
          }
          return { role: "assistant" as const, content: msg.content };
        }
        return {
          role: "tool" as const,
          content: [
            {
              type: "tool-result" as const,
              toolCallId: msg.toolCallId,
              toolName: msg.name,
              output: {
                type: "json" as const,
                value: msg.result as Record<string, never>,
              },
            },
          ],
        };
      });

      try {
        const res = await generateText({
          model: groq(modelId),
          system: input.instructions,
          messages: aiMessages,
          tools: aiTools,
          toolChoice: input.tools.length ? input.toolChoice : undefined,
          maxRetries: 0,
          maxOutputTokens: input.maxOutputTokens,
          abortSignal: input.abortSignal,
        });

        return {
          text: res.text,
          toolCalls: (res.toolCalls ?? []).map((tc) => ({
            id: tc.toolCallId,
            name: tc.toolName,
            rawArgs: tc.input,
          })),
          inputTokens: res.usage.inputTokens ?? 0,
          outputTokens: res.usage.outputTokens ?? 0,
          finishReason: res.finishReason,
        };
      } catch (err) {
        throw classifyUnknownError("groq", err);
      }
    },
  };
}

/**
 * Executes a multi-step tool-calling conversation turn across configured providers
 * with deterministic validation, allowlist enforcement, and strict mutation safety:
 * once any state-mutating tool has been dispatched, provider failover and replay
 * are strictly prohibited.
 */
export async function runConversationToolLoop(
  input: RunToolLoopInput,
): Promise<RunToolLoopResult> {
  const configured = input.providers.filter(
    (p) => p.isConfigured() && p.supportsToolCalling,
  );
  if (!configured.length) {
    throw new ProviderCallError("gemini", 401, false, null, "auth");
  }

  const toolMap = new Map(input.tools.map((t) => [t.name, t]));
  let lastError: ProviderCallError | undefined;

  for (const provider of configured) {
    const loopMessages: NeutralMessage[] = [...input.messages];
    let mutationDispatched = false;
    let lastMutatingTool: string | undefined;
    let steps = 0;
    let toolCalls = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let finalText = "";
    let failedBeforeMutation = false;
    let correctedSelection = false;
    let repair: string | undefined;
    let repaired = false;

    while (steps < input.maxSteps) {
      if (input.abortSignal.aborted) {
        throw new ToolLoopError("GENIE_TIMEOUT", mutationDispatched);
      }

      const offered = input.tools.filter((t) => !t.enabled || t.enabled());
      const maxAttempts = mutationDispatched ? 1 : 2;
      let stepResult: ToolLoopStepResult | undefined;
      let stepError: ProviderCallError | undefined;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const started = Date.now();
        const metric: Attempt = {
          step: steps + 1,
          attempt,
          queueMs: 0,
          providerMs: 0,
          retryMs: 0,
        };
        let release: (() => void) | undefined;
        try {
          release = await defaultProviderLimiter.acquire(
            provider.name,
            input.abortSignal,
          );
          metric.queueMs = Date.now() - started;
          stepResult = await provider.step({
            onBytes: (n) => {
              metric.bytes = n;
            },
            instructions: repair
              ? input.instructions + " " + repair
              : input.instructions,
            messages: loopMessages,
            tools: offered,
            toolChoice: offered.some((t) => t.terminal)
              ? "required"
              : steps === 0
                ? input.toolChoice
                : "auto",
            maxOutputTokens: input.maxOutputTokens,
            abortSignal: input.abortSignal,
            onRequest: input.onRequest,
          });
          metric.providerMs = Date.now() - started - metric.queueMs;
          input.onStep?.(stepResult);
          safeProviderLog("tool_provider_success", {
            provider: provider.name,
            modelId: provider.modelId,
            elapsedMs: Date.now() - started,
          });
          stepError = undefined;
          break;
        } catch (rawErr) {
          metric.providerMs = Date.now() - started - metric.queueMs;
          if (input.abortSignal.aborted) {
            throw new ToolLoopError("GENIE_TIMEOUT", mutationDispatched);
          }
          const err = classifyUnknownError(provider.name, rawErr);
          metric.category = err.category;
          metric.status = err.statusCode;
          stepError = err;
          lastError = err;
          safeProviderLog("tool_provider_failover", {
            provider: provider.name,
            modelId: provider.modelId,
            elapsedMs: Date.now() - started,
            category: err.category,
            ...(err.statusCode !== undefined
              ? { statusCode: err.statusCode }
              : {}),
          });
          if (mutationDispatched || !err.retryable || attempt >= maxAttempts)
            break;
          if (err.retryAfterMs !== null && err.retryAfterMs > 15_000) break;
          const waitMs = computeBackoffMs(attempt - 1, err.retryAfterMs);
          release?.();
          release = undefined;
          const waiting = Date.now();
          try {
            await delay(waitMs, undefined, { signal: input.abortSignal });
          } finally {
            metric.retryMs = Date.now() - waiting;
          }
        } finally {
          release?.();
          input.onAttempt?.(metric);
        }
      }

      if (stepError || !stepResult) {
        if (mutationDispatched) {
          // NEVER fail over or replay after a state-mutating tool has been dispatched.
          throw Object.assign(
            stepError ??
              new ProviderCallError(
                provider.name,
                undefined,
                false,
                null,
                "server",
              ),
            {
              mutationDispatched: true,
              lastMutatingTool,
            },
          );
        }
        failedBeforeMutation = true;
        break;
      }

      steps++;
      inputTokens += stepResult.inputTokens;
      outputTokens += stepResult.outputTokens;

      if (input.recoverMalformed && !mutationDispatched) {
        // Validate the entire batch before executing any sibling. Never replay
        // a write, or send Gemini a partial set of functionResponse parts.
        const batch = stepResult.toolCalls;
        if (batch.some((tc) => !offered.some((t) => t.name === tc.name)))
          throw new ToolLoopError("INVALID_TOOL_ARGUMENTS", false);
        const malformed = batch.some((tc) => {
          const spec = toolMap.get(tc.name);
          if (!spec) return true;
          if (
            batch.length > 1 &&
            (spec.terminal || MUTATING_TOOLS.has(tc.name))
          )
            return true;
          return (
            !spec.terminal && !spec.inputSchema.safeParse(tc.rawArgs).success
          );
        });
        const incomplete =
          batch.length === 0 &&
          (offered.some((t) => t.terminal) ||
            !stepResult.text.trim() ||
            input.validateReply?.(stepResult.text) === false);
        if (
          malformed ||
          incomplete ||
          stepResult.finishReason === "MALFORMED_FUNCTION_CALL"
        ) {
          if (repaired || correctedSelection || steps >= input.maxSteps)
            throw new ToolLoopError("INVALID_TOOL_ARGUMENTS", false);
          repaired = true;
          repair =
            "The last output could not be verified. Send one valid call from the available schemas, or clarify if information is missing. Leave catalogue facts to verified cards.";
          continue;
        }
        repair = undefined;
      }

      if (stepResult.toolCalls.length === 0) {
        if (offered.some((t) => t.terminal))
          throw new ToolLoopError(
            "INVALID_TOOL_ARGUMENTS",
            mutationDispatched,
            "Missing verified selection",
          );
        if (stepResult.text && !mutationDispatched) {
          finalText = stepResult.text;
          input.onTextDelta?.(stepResult.text);
        }
        return {
          text: finalText,
          mutated: mutationDispatched,
          mutationDispatched,
          lastMutatingTool,
          steps,
          toolCalls,
          inputTokens,
          outputTokens,
          provider: provider.name,
          modelId: provider.modelId,
        };
      }

      loopMessages.push({
        role: "assistant",
        content: stepResult.text,
        toolCalls: stepResult.toolCalls,
      });

      let terminal = false;
      for (const tc of stepResult.toolCalls) {
        if (toolCalls >= input.maxToolCalls) break;

        // Enforce allowlist independently of model output (never allow invented/disallowed tools).
        const spec = toolMap.get(tc.name);
        if (
          !spec ||
          !offered.includes(spec) ||
          (spec.terminal && stepResult.toolCalls.length !== 1)
        ) {
          throw new ToolLoopError(
            "INVALID_TOOL_ARGUMENTS",
            mutationDispatched,
            `Tool ${tc.name} is not allowed`,
          );
        }

        // Validate every tool argument against the original Zod schema before execution.
        const validated = spec.inputSchema.safeParse(tc.rawArgs);
        if (
          !validated.success ||
          (spec.validateSelection && !spec.validateSelection(validated.data))
        ) {
          if (
            !spec.terminal ||
            !spec.invalidSelection ||
            mutationDispatched ||
            MUTATING_TOOLS.has(tc.name)
          )
            throw new ToolLoopError(
              "INVALID_TOOL_ARGUMENTS",
              mutationDispatched,
            );
          toolCalls++;
          const retry =
            !correctedSelection &&
            !repaired &&
            steps < input.maxSteps &&
            toolCalls < input.maxToolCalls;
          correctedSelection = true;
          loopMessages.push({
            role: "tool",
            toolCallId: tc.id,
            name: tc.name,
            result: spec.invalidSelection(retry),
          });
          terminal = !retry;
          break;
        }

        const isMutating = MUTATING_TOOLS.has(tc.name);
        if (isMutating) {
          mutationDispatched = true;
          lastMutatingTool = tc.name;
          input.onMutationDispatched?.(tc.name);
        }

        const result = await spec.execute(
          validated.data as Record<string, unknown>,
        );
        toolCalls++;
        loopMessages.push({
          role: "tool",
          toolCallId: tc.id,
          name: tc.name,
          result,
        });

        terminal = Boolean(spec.terminal);
        if (terminal || mutationDispatched || toolCalls >= input.maxToolCalls)
          break;
      }

      if (terminal || mutationDispatched || toolCalls >= input.maxToolCalls) {
        return {
          text: finalText,
          mutated: mutationDispatched,
          mutationDispatched,
          lastMutatingTool,
          steps,
          toolCalls,
          inputTokens,
          outputTokens,
          provider: provider.name,
          modelId: provider.modelId,
        };
      }
    }

    if (!failedBeforeMutation) {
      return {
        text: finalText,
        mutated: mutationDispatched,
        mutationDispatched,
        lastMutatingTool,
        steps,
        toolCalls,
        inputTokens,
        outputTokens,
        provider: provider.name,
        modelId: provider.modelId,
      };
    }
  }

  throw (
    lastError ??
    new ProviderCallError("gemini", undefined, false, null, "server")
  );
}
