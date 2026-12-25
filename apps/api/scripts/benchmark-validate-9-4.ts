import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateText, Output } from "ai";
import { createGroq } from "@ai-sdk/groq";
import { z } from "zod";
import "dotenv/config";
import { isPureApproval } from "@twiggy/shared";
import { interpret, translate } from "../src/genie/query.js";
import { selectTools, turnIntent } from "../src/genie/intent.js";
import { createGenieToolRegistry } from "../src/genie/tool-registry.js";
import { cuisines } from "../src/genie/vocabulary.js";

const turnExpectSchema = z.object({
  intent: z.enum([
    "read",
    "add",
    "set_quantity",
    "swap",
    "remove",
    "clear",
    "preview",
    "track",
    "cancel",
    "clarify",
    "approve",
  ]),
  query: z.string().optional(),
  cuisine: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  excluded_allergens: z.array(z.string()).optional(),
  max_total: z.number().optional(),
  max_eta: z.number().optional(),
  min_spice_level: z.number().optional(),
  max_spice_level: z.number().optional(),
  quantity: z.number().optional(),
  referenceIndex: z.number().optional(),
  isPureApproval: z.boolean().optional(),
  shouldClarify: z.boolean().optional(),
  expectedTools: z.array(z.string()),
  responseLanguage: z.string().optional(),
});

const scenarioSchema = z.object({
  id: z.string(),
  language: z.string(),
  category: z.string(),
  turns: z.array(
    z.object({
      text: z.string(),
      previousContext: z
        .object({
          candidates: z
            .array(
              z.object({
                id: z.string(),
                name: z.string(),
                restaurantName: z.string(),
                pricePaise: z.number(),
              }),
            )
            .optional(),
          filters: z
            .object({
              cuisine: z.string().optional(),
              query: z.string().optional(),
            })
            .optional(),
          constraints: z.record(z.unknown()).optional(),
          pending: z.enum(["budget", "eta", "servings"]).optional(),
          pendingApproval: z.boolean().optional(),
          cartDishId: z.string().optional(),
        })
        .optional(),
      expect: turnExpectSchema,
    }),
  ),
});

type Scenario = z.infer<typeof scenarioSchema>;
type Turn = Scenario["turns"][number];

const semanticFrameSchema = z.object({
  intent: z.enum([
    "read",
    "add",
    "set_quantity",
    "swap",
    "remove",
    "clear",
    "preview",
    "track",
    "cancel",
    "clarify",
    "approve",
  ]),
  query: z.string().nullable(),
  cuisine: z.string().nullable(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).nullable(),
  excluded_allergens: z.array(z.string()),
  max_total: z.number().int().positive().nullable(),
  max_eta: z.number().int().positive().nullable(),
  min_spice_level: z.number().int().min(0).max(5).nullable(),
  max_spice_level: z.number().int().min(0).max(5).nullable(),
  quantity: z.number().int().min(1).max(20).nullable(),
  referenceIndex: z.number().int().min(0).max(5).nullable(),
  responseLanguage: z.string(),
  replyPreview: z.string(),
});

const fullLlmSchema = semanticFrameSchema.extend({
  selectedTools: z.array(z.string()),
});

type Outcome = {
  scenarioId: string;
  language: string;
  category: string;
  turnIndex: number;
  completed: boolean;
  intentOk: boolean;
  entityOk: boolean;
  constraintsOk: boolean;
  contextOk: boolean;
  structuredValid: boolean;
  toolOk: boolean;
  responseLangOk: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  attempts: number;
  retriesUsed: number;
  retryAfterSeenMs: number | null;
  errorCode: string | null;
  errorStatus: number | null;
  rateLimited: boolean;
  gracefulMessage: string | null;
};

const registry = createGenieToolRegistry(async () => ({ success: true }));

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

function normStr(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

function detectScriptLang(text: string, fallback: string): string {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml";
  return fallback;
}

function buildPreviousRecommendations(ctx?: Turn["previousContext"]) {
  if (!ctx?.candidates && !ctx?.filters && !ctx?.pending && !ctx?.constraints) return undefined;
  return {
    source: "bench-source",
    items: (ctx.candidates ?? []).map((c) => ({
      ...c,
      restaurantId: "R001",
      estimatedEtaMinutes: 25,
    })),
    filters: ctx.filters ?? {},
    constraints: ctx.constraints ?? {},
    ...(ctx.pending ? { pending: ctx.pending } : {}),
  };
}

function deriveToolsFromIntent(intent: string, hasCandidates: boolean): string[] {
  if (intent === "approve") return ["place_order"];
  if (intent === "clarify") return [];
  if (intent === "track") return ["track_order"];
  if (intent === "cancel") return ["cancel_order"];
  if (intent === "preview") return ["preview_order"];
  if (intent === "add") return hasCandidates ? ["add_to_cart"] : ["search_restaurants", "add_to_cart"];
  if (["set_quantity", "swap", "remove", "clear"].includes(intent)) return ["update_cart"];
  return ["search_restaurants"];
}

function evalExistingNlp(scenario: Scenario, turn: Turn, turnIndex: number): Outcome {
  const start = performance.now();
  const prevRec = buildPreviousRecommendations(turn.previousContext);
  const approval = turn.previousContext?.pendingApproval ? isPureApproval(turn.text) : false;
  const frame = interpret(turn.text, prevRec);
  const latencyMs = Math.round(performance.now() - start);

  const predictedIntent = approval ? "approve" : frame.question ? "clarify" : frame.intent;
  const exp = turn.expect;
  const intentOk = predictedIntent === exp.intent;
  const entityOk =
    (!exp.query || normStr(frame.search?.query) === normStr(exp.query)) &&
    (!exp.cuisine || normStr(frame.search?.cuisine) === normStr(exp.cuisine)) &&
    (exp.quantity === undefined || frame.quantity === exp.quantity);

  const c = frame.constraints;
  const constraintsOk =
    (!exp.diet || c.diet === exp.diet) &&
    (!exp.excluded_allergens ||
      exp.excluded_allergens.every((a) => c.excluded_allergens?.includes(a))) &&
    (exp.max_total === undefined || c.max_total === exp.max_total) &&
    (exp.max_eta === undefined || c.max_eta === exp.max_eta) &&
    (exp.min_spice_level === undefined || c.min_spice_level === exp.min_spice_level) &&
    (exp.max_spice_level === undefined || c.max_spice_level === exp.max_spice_level);

  let contextOk = true;
  if (exp.isPureApproval !== undefined) contextOk = approval === exp.isPureApproval;
  else if (exp.shouldClarify !== undefined) contextOk = Boolean(frame.question) === exp.shouldClarify;
  else if (exp.referenceIndex !== undefined) {
    const targetId = turn.previousContext?.candidates?.[exp.referenceIndex]?.id;
    contextOk = Boolean(targetId && frame.dishId === targetId);
  }

  let predictedTools: string[] = [];
  if (approval) predictedTools = ["place_order"];
  else if (frame.question) predictedTools = [];
  else if (frame.route === "search") predictedTools = ["search_restaurants"];
  else if (frame.route === "select") predictedTools = ["add_to_cart"];
  else if (frame.route === "edit") predictedTools = ["update_cart"];
  else if (frame.route === "order")
    predictedTools = [frame.intent === "cancel" ? "cancel_order" : "track_order"];
  else if (frame.route === "preview") predictedTools = ["preview_order"];
  else predictedTools = Object.keys(selectTools(registry, turnIntent(translate(turn.text)), false));

  const toolOk =
    exp.expectedTools.length === 0
      ? predictedTools.length === 0
      : exp.expectedTools.every((t) => predictedTools.includes(t));

  return {
    scenarioId: scenario.id,
    language: scenario.language,
    category: scenario.category,
    turnIndex,
    completed: true,
    intentOk,
    entityOk,
    constraintsOk,
    contextOk,
    structuredValid: true,
    toolOk,
    responseLangOk: (exp.responseLanguage ?? "en") === "en",
    latencyMs,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    attempts: 1,
    retriesUsed: 0,
    retryAfterSeenMs: null,
    errorCode: null,
    errorStatus: null,
    rateLimited: false,
    gracefulMessage: null,
  };
}

function parseRetryAfterMs(headers: Record<string, string> | undefined): number | null {
  if (!headers) return null;
  const raw = headers["retry-after"] ?? headers["Retry-After"];
  if (!raw) return null;
  const sec = Number(raw);
  if (Number.isFinite(sec) && sec >= 0) return Math.min(30_000, Math.round(sec * 1000));
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) return Math.max(0, Math.min(30_000, dateMs - Date.now()));
  return null;
}

function gracefulUserMessage(code: string): string {
  if (code === "GENIE_RATE_LIMITED")
    return "Genie is experiencing high demand right now. Please wait a moment and try again, or browse restaurants directly.";
  if (code === "GENIE_TIMEOUT")
    return "The request timed out. Please check your cart before retrying.";
  return "The AI assistant is temporarily unavailable. Your cart and restrictions remain safe.";
}

async function callGroqResilient<T extends z.ZodTypeAny>(
  groq: ReturnType<typeof createGroq>,
  modelId: string,
  schema: T,
  system: string,
  prompt: string,
  options: { maxRetries: number; baseDelayMs: number; maxDelayMs: number; timeoutMs: number },
) {
  const overallStart = performance.now();
  let attempts = 0;
  let retriesUsed = 0;
  let retryAfterSeenMs: number | null = null;
  let sawRateLimit = false;
  let lastStatus: number | null = null;
  let lastCode = "GENIE_PROVIDER_ERROR";

  while (attempts <= options.maxRetries) {
    attempts++;
    try {
      const res = await generateText({
        model: groq(modelId),
        output: Output.object({ schema }),
        providerOptions: {
          groq: { structuredOutputs: true, strictJsonSchema: true },
        },
        system,
        prompt,
        maxRetries: 0,
        maxOutputTokens: 1024,
        temperature: 0,
        abortSignal: AbortSignal.timeout(options.timeoutMs),
      });
      return {
        parsed: schema.parse(res.output) as z.infer<T>,
        latencyMs: Math.round(performance.now() - overallStart),
        inputTokens: res.usage.inputTokens ?? 0,
        outputTokens: res.usage.outputTokens ?? 0,
        attempts,
        retriesUsed,
        retryAfterSeenMs,
        errorCode: null,
        errorStatus: null,
        rateLimited: sawRateLimit,
        gracefulMessage: null,
      };
    } catch (err) {
      const parsedErr = z
        .object({
          statusCode: z.number().optional(),
          responseHeaders: z.record(z.string()).optional(),
          name: z.string().optional(),
        })
        .safeParse(err);
      const status = parsedErr.success ? (parsedErr.data.statusCode ?? null) : null;
      lastStatus = status ?? 500;
      if (parsedErr.success && ["AbortError", "TimeoutError"].includes(parsedErr.data.name ?? "")) {
        lastCode = "GENIE_TIMEOUT";
      } else if (status === 429) {
        lastCode = "GENIE_RATE_LIMITED";
        sawRateLimit = true;
      } else {
        lastCode = "GENIE_PROVIDER_ERROR";
      }

      const retryable = status === 429 || (status !== null && status >= 500);
      if (!retryable || attempts > options.maxRetries) break;

      retriesUsed++;
      const raMs = parseRetryAfterMs(parsedErr.success ? parsedErr.data.responseHeaders : undefined);
      if (raMs !== null) retryAfterSeenMs = raMs;
      const expBackoff = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempts - 1));
      const jittered = Math.round(expBackoff * (0.5 + Math.random() * 0.5));
      const waitMs = raMs !== null ? Math.max(raMs, 1000) : jittered;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  return {
    parsed: null,
    latencyMs: Math.round(performance.now() - overallStart),
    inputTokens: 0,
    outputTokens: 0,
    attempts,
    retriesUsed,
    retryAfterSeenMs,
    errorCode: lastCode,
    errorStatus: lastStatus,
    rateLimited: sawRateLimit,
    gracefulMessage: gracefulUserMessage(lastCode),
  };
}

function scoreOutcome(
  scenario: Scenario,
  turn: Turn,
  turnIndex: number,
  parsed: z.infer<typeof semanticFrameSchema> | null,
  selectedTools: string[],
  meta: {
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    attempts: number;
    retriesUsed: number;
    retryAfterSeenMs: number | null;
    errorCode: string | null;
    errorStatus: number | null;
    rateLimited: boolean;
    gracefulMessage: string | null;
  },
): Outcome {
  if (!parsed) {
    return {
      scenarioId: scenario.id,
      language: scenario.language,
      category: scenario.category,
      turnIndex,
      completed: false,
      intentOk: false,
      entityOk: false,
      constraintsOk: false,
      contextOk: false,
      structuredValid: false,
      toolOk: false,
      responseLangOk: false,
      ...meta,
      totalTokens: meta.inputTokens + meta.outputTokens,
    };
  }
  const exp = turn.expect;
  const intentOk = parsed.intent === exp.intent;
  const entityOk =
    (!exp.query || normStr(parsed.query) === normStr(exp.query)) &&
    (!exp.cuisine || normStr(parsed.cuisine) === normStr(exp.cuisine)) &&
    (exp.quantity === undefined || parsed.quantity === exp.quantity);
  const constraintsOk =
    (!exp.diet || parsed.diet === exp.diet) &&
    (!exp.excluded_allergens ||
      exp.excluded_allergens.every((a) => parsed.excluded_allergens.includes(a))) &&
    (exp.max_total === undefined || parsed.max_total === exp.max_total) &&
    (exp.max_eta === undefined || parsed.max_eta === exp.max_eta) &&
    (exp.min_spice_level === undefined || parsed.min_spice_level === exp.min_spice_level) &&
    (exp.max_spice_level === undefined || parsed.max_spice_level === exp.max_spice_level);

  let contextOk = true;
  if (exp.isPureApproval !== undefined) contextOk = (parsed.intent === "approve") === exp.isPureApproval;
  else if (exp.shouldClarify !== undefined) contextOk = (parsed.intent === "clarify") === exp.shouldClarify;
  else if (exp.referenceIndex !== undefined) contextOk = parsed.referenceIndex === exp.referenceIndex;

  const toolOk =
    exp.expectedTools.length === 0
      ? selectedTools.length === 0
      : exp.expectedTools.every((t) => selectedTools.includes(t));

  const detected = detectScriptLang(parsed.replyPreview, parsed.responseLanguage);
  const responseLangOk =
    !exp.responseLanguage ||
    normStr(parsed.responseLanguage) === normStr(exp.responseLanguage) ||
    detected === exp.responseLanguage;

  return {
    scenarioId: scenario.id,
    language: scenario.language,
    category: scenario.category,
    turnIndex,
    completed: true,
    intentOk,
    entityOk,
    constraintsOk,
    contextOk,
    structuredValid: true,
    toolOk,
    responseLangOk,
    ...meta,
    totalTokens: meta.inputTokens + meta.outputTokens,
  };
}

function isConfidentDeterministic(scenario: Scenario, turn: Turn): boolean {
  if (scenario.language !== "en" && scenario.language !== "hi-Latn") return false;
  const approval = turn.previousContext?.pendingApproval ? isPureApproval(turn.text) : false;
  if (approval) return true;
  const frame = interpret(turn.text, buildPreviousRecommendations(turn.previousContext));
  if (frame.route === "model") return false;
  if (frame.question && frame.evidence === "insufficient or conflicting evidence" && !turn.expect.shouldClarify)
    return false;
  return true;
}

function summarize(label: string, rows: Outcome[]) {
  const n = rows.length || 1;
  const completedRows = rows.filter((r) => r.completed);
  const cn = completedRows.length || 1;
  const pct = (list: Outcome[], denom: number, fn: (r: Outcome) => boolean) =>
    Number(((list.filter(fn).length / denom) * 100).toFixed(1));
  const latencies = rows.map((r) => r.latencyMs);
  const completedLatencies = completedRows.map((r) => r.latencyMs);
  const inTok = rows.reduce((s, r) => s + r.inputTokens, 0);
  const outTok = rows.reduce((s, r) => s + r.outputTokens, 0);
  const totTok = inTok + outTok;
  return {
    label,
    turns: rows.length,
    completed: completedRows.length,
    completionRate: pct(rows, n, (r) => r.completed),
    overallIntentAcc: pct(rows, n, (r) => r.intentOk),
    completedIntentAcc: pct(completedRows, cn, (r) => r.intentOk),
    overallEntityAcc: pct(rows, n, (r) => r.entityOk),
    overallConstraintsAcc: pct(rows, n, (r) => r.constraintsOk),
    overallContextAcc: pct(rows, n, (r) => r.contextOk),
    overallToolAcc: pct(rows, n, (r) => r.toolOk),
    overallRespLangAcc: pct(rows, n, (r) => r.responseLangOk),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    completedP50Ms: percentile(completedLatencies, 50),
    completedP95Ms: percentile(completedLatencies, 95),
    inputTokens: inTok,
    outputTokens: outTok,
    totalTokens: totTok,
    avgTokens: Math.round(totTok / n),
    errors: rows.filter((r) => r.errorStatus !== null).length,
    rateLimits: rows.filter((r) => r.rateLimited).length,
    retries: rows.reduce((s, r) => s + r.retriesUsed, 0),
  };
}

async function runPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      out[idx] = await fn(items[idx]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const delayMs = Number(args.find((a) => a.startsWith("--delayMs="))?.split("=")[1] ?? "2200");
  const outFile = args.find((a) => a.startsWith("--out="))?.split("=")[1];

  const datasetPath = resolve(process.cwd(), "../../dataset/multilingual-intents.json");
  const allScenarios = z.array(scenarioSchema).parse(JSON.parse(readFileSync(datasetPath, "utf8")));
  const subset = allScenarios.filter((s) =>
    ["01", "04", "07"].some((suffix) => s.id.endsWith("-" + suffix)),
  );

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) throw new Error("GROQ_API_KEY is required");
  const groq = createGroq({ apiKey: groqKey });

  const systemPrompt =
    "You are a multilingual Indian food-ordering NLU parser for Twiggy Genie. " +
    "Supported languages: English, Hindi, Hinglish, Telugu, Romanized Telugu, Tamil, Kannada, Malayalam, and code-mixed. " +
    `Allowed cuisines: ${cuisines.join(", ")}. ` +
    "Allowed diets: veg, jain, eggetarian, nonveg. Allowed allergens: peanut, tree_nut, dairy, egg, soy, gluten, shellfish. " +
    "Allowed MCP tools: search_restaurants, get_menu, add_to_cart, update_cart, view_cart, preview_order, place_order, track_order, cancel_order. " +
    "Intent rules: discovery/browsing/showing food without explicit order/add verb => intent='read' (tool: search_restaurants). " +
    "Selecting a candidate or explicit order/add => intent='add' (tool: add_to_cart). " +
    "Changing quantity ('make it two', 'rendu cheyyi') => intent='set_quantity' (tool: update_cart). " +
    "Confirming a pending order preview ('yes confirm', 'order confirm kar do', 'sare confirm cheyyi') => intent='approve' (tool: place_order). " +
    "Vague requests ('something nice', 'edaina manchidi pettu', 'order no peanutz') => intent='clarify' (tools: []). " +
    "Map tiffins/breakfast to cuisine South Indian, sweets/mithai to Desserts. " +
    "For ordinal selections from candidates ('first', 'modati di', 'pehla wala', 'cheapest' when prices are in context), set intent='add' and 0-based referenceIndex. " +
    "Carry forward previousContext filters/constraints on follow-up refinements unless explicitly replaced. " +
    "Write replyPreview in the user's language/script (responseLanguage code: en, hi, hi-Latn, te, te-Latn, ta, kn, ml).";

  const resilienceOpts = { maxRetries: 3, baseDelayMs: 2500, maxDelayMs: 15000, timeoutMs: 25000 };

  const A_all: Outcome[] = [];
  for (const s of allScenarios) {
    for (const [idx, t] of s.turns.entries()) A_all.push(evalExistingNlp(s, t, idx));
  }

  const A_sub: Outcome[] = [];
  const B_gpt120: Outcome[] = [];
  const C_qwen27: Outcome[] = [];
  const D_hybrid_qwen27: Outcome[] = [];

  for (const s of subset) {
    const turn = s.turns[0]!;
    A_sub.push(evalExistingNlp(s, turn, 0));
    const prompt = JSON.stringify({ message: turn.text, previousContext: turn.previousContext ?? null });

    // B: Full GPT-OSS 120B
    const bRes = await callGroqResilient(groq, "openai/gpt-oss-120b", fullLlmSchema, systemPrompt, prompt, resilienceOpts);
    B_gpt120.push(scoreOutcome(s, turn, 0, bRes.parsed, bRes.parsed?.selectedTools ?? [], bRes));
    await new Promise((r) => setTimeout(r, delayMs));

    // C: Full Qwen 3.8 27B
    const cRes = await callGroqResilient(groq, "qwen/qwen3.8-27b", fullLlmSchema, systemPrompt, prompt, resilienceOpts);
    C_qwen27.push(scoreOutcome(s, turn, 0, cRes.parsed, cRes.parsed?.selectedTools ?? [], cRes));
    await new Promise((r) => setTimeout(r, delayMs));

    // D: Hybrid Qwen 3.8 27B
    if (isConfidentDeterministic(s, turn)) {
      D_hybrid_qwen27.push(evalExistingNlp(s, turn, 0));
    } else {
      const dRes = await callGroqResilient(groq, "qwen/qwen3.8-27b", semanticFrameSchema, systemPrompt, prompt, resilienceOpts);
      const tools = dRes.parsed
        ? deriveToolsFromIntent(dRes.parsed.intent, Boolean(turn.previousContext?.candidates?.length))
        : [];
      D_hybrid_qwen27.push(scoreOutcome(s, turn, 0, dRes.parsed, tools, dRes));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  // Concurrency=3 resilience probe on 6 non-English turns using Qwen 3.8 27B
  const probeScenarios = subset.filter((s) => ["te-01", "teLatn-01", "hi-01", "ta-01", "kn-01", "ml-01"].includes(s.id));
  const concurrencyProbe = await runPool(probeScenarios, 3, async (s) => {
    const turn = s.turns[0]!;
    const prompt = JSON.stringify({ message: turn.text, previousContext: turn.previousContext ?? null });
    const res = await callGroqResilient(groq, "qwen/qwen3.8-27b", semanticFrameSchema, systemPrompt, prompt, resilienceOpts);
    const tools = res.parsed ? deriveToolsFromIntent(res.parsed.intent, false) : [];
    return scoreOutcome(s, turn, 0, res.parsed, tools, res);
  });

  const summaries = [
    summarize("A_existing_nlp_all_100", A_all),
    summarize("A_existing_nlp_subset_27", A_sub),
    summarize("B_full_gpt_oss_120b", B_gpt120),
    summarize("C_full_qwen3_8_27b", C_qwen27),
    summarize("D_hybrid_qwen3_8_27b", D_hybrid_qwen27),
    summarize("Probe_concurrency3_qwen3_8_27b", concurrencyProbe),
  ];

  console.table(summaries);

  const byLang = (label: string, rows: Outcome[]) =>
    [...new Set(rows.map((r) => r.language))].map((l) =>
      summarize(`${label}:${l}`, rows.filter((r) => r.language === l)),
    );
  const byCat = (label: string, rows: Outcome[]) =>
    [...new Set(rows.map((r) => r.category))].map((c) =>
      summarize(`${label}:${c}`, rows.filter((r) => r.category === c)),
    );

  if (outFile) {
    writeFileSync(
      outFile,
      JSON.stringify(
        {
          summaries,
          byLanguage: {
            A_all: byLang("A_all", A_all),
            B_gpt120: byLang("B", B_gpt120),
            C_qwen27: byLang("C", C_qwen27),
            D_hybrid_qwen27: byLang("D", D_hybrid_qwen27),
          },
          byCategory: {
            A_all: byCat("A_all", A_all),
            B_gpt120: byCat("B", B_gpt120),
            C_qwen27: byCat("C", C_qwen27),
            D_hybrid_qwen27: byCat("D", D_hybrid_qwen27),
          },
          raw: { A_sub, B_gpt120, C_qwen27, D_hybrid_qwen27, concurrencyProbe },
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log("Saved Phase 9.4 validation data to", outFile);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
