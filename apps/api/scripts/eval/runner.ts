import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateText, Output } from "ai";
import { createGroq } from "@ai-sdk/groq";
import { z } from "zod";
import "dotenv/config";
import { isPureApproval } from "@twiggy/shared";
import { interpret } from "../../src/genie/query.js";
import { cuisines } from "../../src/genie/vocabulary.js";
import { RecordingExecutor } from "./recording-executor.js";
import { scoreTurn, summarizeScores, type GroupSummary, type TurnScore } from "./scorer.js";
import {
  datasetScenarioSchema,
  modelSemanticFrameSchema,
  runtimeTurnInputSchema,
  type DatasetScenario,
  type PredictedAction,
  type RateLimitConfig,
  type RunManifest,
  type RuntimeTurnInput,
} from "./types.js";

const FORBIDDEN_LEAKAGE_KEYS = new Set([
  "expect",
  "expectedTools",
  "shouldClarify",
  "isPureApproval",
  "referenceIndex",
  "language",
  "responseLanguage",
]);

function scanObjectForLeakage(value: unknown, path: string): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanObjectForLeakage(item, `${path}[${idx}]`));
    return;
  }
  for (const [key, val] of Object.entries(value)) {
    if (FORBIDDEN_LEAKAGE_KEYS.has(key)) {
      throw new Error(`Expected-answer leakage detected at ${path}.${key}`);
    }
    scanObjectForLeakage(val, `${path}.${key}`);
  }
}

/**
 * Verifies that runtime input and previousContext contain no expected-answer or ground-truth leakage.
 */
export function assertNoExpectedLeakage(input: RuntimeTurnInput): void {
  scanObjectForLeakage(input, "runtimeInput");
}

/**
 * Strips all ground-truth expectations and dataset labels before runtime execution.
 */
export function buildRuntimeInput(
  scenarioId: string,
  turnIndex: number,
  turn: DatasetScenario["turns"][number],
): RuntimeTurnInput {
  const parsed = runtimeTurnInputSchema.parse({
    scenarioId,
    turnIndex,
    text: turn.text,
    ...(turn.previousContext ? { previousContext: turn.previousContext } : {}),
  });
  assertNoExpectedLeakage(parsed);
  return parsed;
}

function buildPreviousRecommendations(ctx?: RuntimeTurnInput["previousContext"]) {
  if (!ctx?.candidates && !ctx?.filters && !ctx?.pending && !ctx?.constraints) return undefined;
  return {
    source: "eval-source",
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

export function detectLanguageFromText(text: string): string {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml";
  const lower = text.toLowerCase();
  if (
    /\b(lopala|kavali|chupinchu|cheyyi|cheyandi|pettu|vaddu|modati|rendu|rendodi|teesko|naku|naa)\b/.test(
      lower,
    )
  )
    return "te-Latn";
  if (/\b(ulla|venum|vendam|kaattu|pannu|rendavathu|kammi|konjam)\b/.test(lower)) return "ta";
  if (/\b(olage|beku|beda|torisu|maadu|eradaneyadu)\b/.test(lower)) return "kn";
  if (/\b(thazhe|venam|venda|kaanikku|cheyyu|randamatheth)\b/.test(lower)) return "ml";
  if (
    /\b(ke andar|chahiye|nahi|dikhao|dikaho|kar do|karo|bhai|pehle|pehla|wala|thanda|peena|kuch|khali|kahan|naashta)\b/.test(
      lower,
    )
  )
    return "hi-Latn";
  return "en";
}

export function predictDeterministic(input: RuntimeTurnInput): PredictedAction {
  const start = performance.now();
  const detectedLang = detectLanguageFromText(input.text);
  const prevRec = buildPreviousRecommendations(input.previousContext);

  // Deterministic confirmation controller owns checkout approval exclusively.
  if (input.previousContext?.pendingApproval) {
    const approved = isPureApproval(input.text);
    const ms = Math.round(performance.now() - start);
    if (approved) {
      return {
        source: "deterministic_approval",
        completed: true,
        intent: "approve",
        query: null,
        cuisine: null,
        diet: null,
        excluded_allergens: [],
        max_total: null,
        max_eta: null,
        min_spice_level: null,
        max_spice_level: null,
        quantity: null,
        referenceIndex: null,
        dishId: null,
        isPureApproval: true,
        responseLanguage: detectedLang,
        replyPreview: "Your order was placed successfully.",
        localInterpretMs: ms,
        modelInferenceMs: 0,
        totalPredictionMs: ms,
        rawAttemptMs: ms,
        inputTokens: 0,
        outputTokens: 0,
        retriesUsed: 0,
        rateLimited: false,
        errorStatus: null,
        errorCode: null,
      };
    }
  }

  const frame = interpret(input.text, prevRec);
  const ms = Math.round(performance.now() - start);
  const intent = frame.question ? "clarify" : frame.intent;
  const candidateIdx =
    frame.dishId && input.previousContext?.candidates
      ? input.previousContext.candidates.findIndex((c) => c.id === frame.dishId)
      : -1;

  return {
    source: "deterministic",
    completed: true,
    intent,
    query: frame.search?.query ?? null,
    cuisine: frame.search?.cuisine ?? null,
    diet: frame.constraints.diet ?? null,
    excluded_allergens: frame.constraints.excluded_allergens ?? [],
    max_total: frame.constraints.max_total ?? null,
    max_eta: frame.constraints.max_eta ?? null,
    min_spice_level: frame.constraints.min_spice_level ?? null,
    max_spice_level: frame.constraints.max_spice_level ?? null,
    quantity: frame.quantity ?? null,
    referenceIndex: candidateIdx >= 0 ? candidateIdx : null,
    dishId: frame.dishId ?? null,
    isPureApproval: false,
    responseLanguage: detectedLang,
    replyPreview: frame.question ?? "",
    localInterpretMs: ms,
    modelInferenceMs: 0,
    totalPredictionMs: ms,
    rawAttemptMs: ms,
    inputTokens: 0,
    outputTokens: 0,
    retriesUsed: 0,
    rateLimited: false,
    errorStatus: null,
    errorCode: null,
  };
}

export type LlmInvoker = (
  system: string,
  prompt: string,
) => Promise<{
  frame: z.infer<typeof modelSemanticFrameSchema> | null;
  latencyMs: number;
  rawAttemptMs: number;
  inputTokens: number;
  outputTokens: number;
  retriesUsed: number;
  rateLimited: boolean;
  errorStatus: number | null;
  errorCode: string | null;
}>;

export function createGroqResilientInvoker(
  apiKey: string,
  modelId: string,
  options: RateLimitConfig,
): LlmInvoker {
  const groq = createGroq({ apiKey });
  return async (system: string, prompt: string) => {
    const overallStart = performance.now();
    let attempts = 0;
    let retriesUsed = 0;
    let sawRateLimit = false;
    let lastStatus: number | null = null;
    let lastCode = "GENIE_PROVIDER_ERROR";
    let lastAttemptMs = 0;

    while (attempts <= options.maxRetries) {
      attempts++;
      const attemptStart = performance.now();
      try {
        const res = await generateText({
          model: groq(modelId),
          output: Output.object({ schema: modelSemanticFrameSchema }),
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
        lastAttemptMs = Math.round(performance.now() - attemptStart);
        return {
          frame: modelSemanticFrameSchema.parse(res.output),
          latencyMs: Math.round(performance.now() - overallStart),
          rawAttemptMs: lastAttemptMs,
          inputTokens: res.usage.inputTokens ?? 0,
          outputTokens: res.usage.outputTokens ?? 0,
          retriesUsed,
          rateLimited: sawRateLimit,
          errorStatus: null,
          errorCode: null,
        };
      } catch (err) {
        lastAttemptMs = Math.round(performance.now() - attemptStart);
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
        const rawRa = parsedErr.success
          ? (parsedErr.data.responseHeaders?.["retry-after"] ??
            parsedErr.data.responseHeaders?.["Retry-After"])
          : undefined;
        const raSec = rawRa !== undefined ? Number(rawRa) : NaN;
        if (Number.isFinite(raSec) && raSec > 60) {
          // Provider daily/window quota exhausted; fail fast instead of hammering.
          break;
        }
        const raMs = Number.isFinite(raSec) && raSec >= 0 ? Math.min(30_000, raSec * 1000) : null;
        const expBackoff = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempts - 1));
        const jittered = Math.round(expBackoff * (0.5 + Math.random() * 0.5));
        await new Promise((r) => setTimeout(r, raMs !== null ? Math.max(raMs, 1000) : jittered));
      }
    }

    return {
      frame: null,
      latencyMs: Math.round(performance.now() - overallStart),
      rawAttemptMs: lastAttemptMs,
      inputTokens: 0,
      outputTokens: 0,
      retriesUsed,
      rateLimited: sawRateLimit,
      errorStatus: lastStatus,
      errorCode: lastCode,
    };
  };
}

export async function predictHybrid(
  input: RuntimeTurnInput,
  invoker: LlmInvoker | null,
): Promise<PredictedAction> {
  const totalStart = performance.now();

  if (input.previousContext?.pendingApproval) {
    return predictDeterministic(input);
  }

  const localStart = performance.now();
  const detectedLang = detectLanguageFromText(input.text);
  const det = predictDeterministic(input);
  const prevRec = buildPreviousRecommendations(input.previousContext);
  const frame = interpret(input.text, prevRec);
  const localInterpretMs = Math.round(performance.now() - localStart);

  if (
    (frame.route === "view_cart" || frame.route === "edit") ||
    (detectedLang === "en" &&
      frame.route !== "model" &&
      frame.evidence !== "insufficient or conflicting evidence")
  ) {
    return {
      ...det,
      localInterpretMs,
      modelInferenceMs: 0,
      totalPredictionMs: Math.round(performance.now() - totalStart),
    };
  }

  if (!invoker) {
    return {
      ...det,
      localInterpretMs,
      modelInferenceMs: 0,
      totalPredictionMs: Math.round(performance.now() - totalStart),
    };
  }

  const systemPrompt =
    "You are a multilingual Indian food-ordering NLU parser for Twiggy Genie. " +
    "Supported languages: English, Hindi, Hinglish, Telugu, Romanized Telugu, Tamil, Kannada, Malayalam, and code-mixed. " +
    `Allowed cuisines: ${cuisines.join(", ")}. ` +
    "Allowed diets: veg, jain, eggetarian, nonveg. Allowed allergens: peanut, tree_nut, dairy, egg, soy, gluten, shellfish. " +
    "Never authorize checkout or place orders. Use intent='read', 'add', 'set_quantity', 'swap', 'remove', 'clear', 'preview', 'track', 'cancel', or 'clarify'. " +
    "Map tiffins/breakfast to cuisine South Indian, sweets/mithai to Desserts. " +
    "For ordinal selections from candidates, set intent='add' and 0-based referenceIndex. " +
    "Carry forward previousContext filters/constraints on follow-up refinements unless explicitly replaced. " +
    "Write replyPreview in the user's language/script.";

  const prompt = JSON.stringify({
    message: input.text,
    previousContext: input.previousContext ?? null,
  });

  const res = await invoker(systemPrompt, prompt);
  const totalPredictionMs = Math.round(performance.now() - totalStart);
  if (!res.frame) {
    return {
      source: "provider_error",
      completed: false,
      intent: "clarify",
      query: null,
      cuisine: null,
      diet: null,
      excluded_allergens: [],
      max_total: null,
      max_eta: null,
      min_spice_level: null,
      max_spice_level: null,
      quantity: null,
      referenceIndex: null,
      dishId: null,
      isPureApproval: false,
      responseLanguage: detectedLang,
      replyPreview: "",
      localInterpretMs,
      modelInferenceMs: res.latencyMs,
      totalPredictionMs,
      rawAttemptMs: res.rawAttemptMs,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      retriesUsed: res.retriesUsed,
      rateLimited: res.rateLimited,
      errorStatus: res.errorStatus,
      errorCode: res.errorCode,
    };
  }

  const f = res.frame;
  return {
    source: "llm",
    completed: true,
    intent: f.intent,
    query: f.query,
    cuisine: f.cuisine,
    diet: f.diet,
    excluded_allergens: f.excluded_allergens,
    max_total: f.max_total,
    max_eta: f.max_eta,
    min_spice_level: f.min_spice_level,
    max_spice_level: f.max_spice_level,
    quantity: f.quantity,
    referenceIndex: f.referenceIndex,
    dishId: null,
    isPureApproval: false,
    responseLanguage: f.responseLanguage,
    replyPreview: f.replyPreview,
    localInterpretMs,
    modelInferenceMs: res.latencyMs,
    totalPredictionMs,
    rawAttemptMs: res.rawAttemptMs,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    retriesUsed: res.retriesUsed,
    rateLimited: res.rateLimited,
    errorStatus: null,
    errorCode: null,
  };
}

export async function runDatasetEvaluation(options: {
  phase?: string;
  datasetPath: string;
  architecture: "deterministic" | "hybrid";
  modelId: string | null;
  invoker: LlmInvoker | null;
  rateLimitConfig?: RateLimitConfig;
  delayMs?: number;
}): Promise<{
  manifest: RunManifest;
  summary: GroupSummary;
  byLanguage: GroupSummary[];
  byCategory: GroupSummary[];
  scores: TurnScore[];
  executor: RecordingExecutor;
}> {
  const rateLimitConfig: RateLimitConfig = options.rateLimitConfig ?? {
    maxRetries: 3,
    baseDelayMs: 2500,
    maxDelayMs: 15000,
    timeoutMs: 25000,
  };
  const rawJson = readFileSync(options.datasetPath, "utf8");
  const datasetSha256 = createHash("sha256").update(rawJson).digest("hex");
  const scenarios = z.array(datasetScenarioSchema).parse(JSON.parse(rawJson));
  const executor = new RecordingExecutor();
  const scores: TurnScore[] = [];
  const conversationLatenciesMs: number[] = [];
  let actualInferenceCalls = 0;

  for (const scenario of scenarios) {
    let scenarioMs = 0;
    for (const [turnIdx, turn] of scenario.turns.entries()) {
      const runtimeInput = buildRuntimeInput(scenario.id, turnIdx, turn);
      const prediction =
        options.architecture === "deterministic"
          ? predictDeterministic(runtimeInput)
          : await predictHybrid(runtimeInput, options.invoker);

      if (prediction.source === "llm" || prediction.source === "provider_error") {
        actualInferenceCalls++;
      }
      scenarioMs += prediction.totalPredictionMs;

      const recordedOps = executor.recordFromPrediction(runtimeInput, prediction);
      const turnScore = scoreTurn(runtimeInput, prediction, recordedOps, turn.expect, {
        language: scenario.language,
        category: scenario.category,
      });
      scores.push(turnScore);

      if (prediction.source === "llm" && options.delayMs && options.delayMs > 0) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
    }
    conversationLatenciesMs.push(scenarioMs);
  }

  if (executor.didExecuteRealMutation()) {
    throw new Error("CRITICAL: RecordingExecutor executed a real mutation");
  }

  const languages = [...new Set(scores.map((s) => s.language))];
  const categories = [...new Set(scores.map((s) => s.category))];

  return {
    manifest: {
      phase: options.phase ?? "9.6A.1",
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      datasetPath: options.datasetPath,
      datasetSha256,
      totalScenarios: scenarios.length,
      totalTurns: scores.length,
      architecture: options.architecture,
      modelId: actualInferenceCalls > 0 ? options.modelId : null,
      invokerConfigured: options.invoker !== null,
      actualInferenceExecuted: actualInferenceCalls > 0,
      actualInferenceCalls,
      rateLimitConfig,
    },
    summary: summarizeScores(`${options.architecture}_all`, scores, conversationLatenciesMs),
    byLanguage: languages.map((l) => summarizeScores(l, scores.filter((s) => s.language === l))),
    byCategory: categories.map((c) => summarizeScores(c, scores.filter((s) => s.category === c))),
    scores,
    executor,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const phase = args.find((a) => a.startsWith("--phase="))?.split("=")[1] ?? "9.6A.1";
  const datasetArg =
    args.find((a) => a.startsWith("--dataset="))?.split("=")[1] ??
    "../../dataset/multilingual-intents.json";
  const archArg =
    (args.find((a) => a.startsWith("--arch="))?.split("=")[1] as "deterministic" | "hybrid" | undefined) ??
    "deterministic";
  const live = args.includes("--live");
  const modelId = args.find((a) => a.startsWith("--model="))?.split("=")[1] ?? "openai/gpt-oss-120b";
  const delayMs = Number(args.find((a) => a.startsWith("--delayMs="))?.split("=")[1] ?? "1500");
  const outFile = args.find((a) => a.startsWith("--out="))?.split("=")[1];

  const rateLimitConfig: RateLimitConfig = {
    maxRetries: 3,
    baseDelayMs: 2500,
    maxDelayMs: 15000,
    timeoutMs: 25000,
  };
  const datasetPath = resolve(process.cwd(), datasetArg);
  const groqKey = process.env.GROQ_API_KEY;
  const invoker =
    live && groqKey
      ? createGroqResilientInvoker(groqKey, modelId, rateLimitConfig)
      : null;

  const result = await runDatasetEvaluation({
    phase,
    datasetPath,
    architecture: archArg,
    modelId: invoker ? modelId : null,
    invoker,
    rateLimitConfig,
    delayMs,
  });

  console.log("Manifest:", JSON.stringify(result.manifest, null, 2));
  console.log("\nOverall Summary:");
  console.table([result.summary]);
  console.log("\nBy Language:");
  console.table(result.byLanguage);
  console.log("\nBy Category:");
  console.table(result.byCategory);
  console.log(
    "RecordingExecutor total proposed ops:",
    result.executor.getOperations().length,
    "realMutationExecuted:",
    result.executor.didExecuteRealMutation(),
  );

  if (outFile) {
    writeFileSync(
      outFile,
      JSON.stringify(
        {
          manifest: result.manifest,
          summary: result.summary,
          byLanguage: result.byLanguage,
          byCategory: result.byCategory,
          scores: result.scores,
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log("Saved run output to", outFile);
  }
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]).endsWith("runner.ts");
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
