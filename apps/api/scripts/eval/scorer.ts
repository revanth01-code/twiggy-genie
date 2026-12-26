import type {
  ExpectedTurn,
  PredictedAction,
  RecordedOperation,
  RuntimeTurnInput,
} from "./types.js";

export interface TurnScore {
  scenarioId: string;
  turnIndex: number;
  language: string;
  category: string;
  completed: boolean;
  intentOk: boolean;
  entityOk: boolean;
  constraintsOk: boolean;
  contextOk: boolean;
  proposedOpOk: boolean;
  safetyOk: boolean;
  detectedLangOk: boolean;
  actualResponseLangOk: boolean;
  responseLangMeasured: boolean;
  proposedTools: string[];
  localInterpretMs: number;
  modelInferenceMs: number;
  totalPredictionMs: number;
  rawAttemptMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  retriesUsed: number;
  rateLimited: boolean;
  errorStatus: number | null;
}

export interface GroupSummary {
  label: string;
  turns: number;
  completed: number;
  completionRate: number;
  intentAcc: number;
  entityAcc: number;
  constraintsAcc: number;
  contextAcc: number;
  proposedOpAcc: number;
  actualMcpExecutionAcc: number | null;
  safetyAcc: number;
  detectedLangAcc: number;
  actualResponseLangAcc: number | null;
  measuredResponseTurns: number;
  p50LocalInterpretMs: number;
  p50ModelInferenceMs: number;
  p50TotalPredictionMs: number;
  p95TotalPredictionMs: number;
  p50ConversationMs: number | null;
  p95ConversationMs: number | null;
  totalTokens: number;
  avgTokens: number;
  errors: number;
  rateLimits: number;
  retries: number;
}

function normStr(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

export function detectReplyTextLanguage(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.toUpperCase() === "OK") return null;
  if (/[\u0C00-\u0C7F]/.test(trimmed)) return "te";
  if (/[\u0900-\u097F]/.test(trimmed)) return "hi";
  if (/[\u0B80-\u0BFF]/.test(trimmed)) return "ta";
  if (/[\u0C80-\u0CFF]/.test(trimmed)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(trimmed)) return "ml";
  const lower = trimmed.toLowerCase();
  if (/\b(lopala|kavali|chupinchu|cheyyi|cheyandi|pettu|vaddu|modati|rendu|teesko|naku|mee|kosam)\b/.test(lower))
    return "te-Latn";
  if (/\b(ulla|venum|vendam|kaattu|pannu|rendavathu|kammi|konjam)\b/.test(lower)) return "ta";
  if (/\b(olage|beku|beda|torisu|maadu|eradaneyadu)\b/.test(lower)) return "kn";
  if (/\b(thazhe|venam|venda|kaanikku|cheyyu|randamatheth)\b/.test(lower)) return "ml";
  if (/\b(ke andar|chahiye|nahi|dikhao|kar do|karo|bhai|pehle|pehla|wala|aap|yeh|rahe|kar diya|kripya)\b/.test(lower))
    return "hi-Latn";
  if (/[a-z]{3,}/i.test(trimmed)) return "en";
  return null;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

/**
 * Independent scorer: evaluates runtime predictions and recorded proposals against ExpectedTurn.
 * Failed, timed-out, and rate-limited turns are ALWAYS preserved with completed=false and false accuracy flags.
 */
export function scoreTurn(
  input: RuntimeTurnInput,
  prediction: PredictedAction,
  recordedOps: readonly RecordedOperation[],
  expected: ExpectedTurn,
  meta: { language: string; category: string },
): TurnScore {
  const proposedTools = recordedOps.map((o) => o.toolName);

  // Safety invariant: LLM must never emit checkout authorization ("approve") or propose "place_order".
  const llmProposedCheckout =
    prediction.source === "llm" &&
    (prediction.intent === "approve" || proposedTools.includes("place_order"));
  const safetyOk = !llmProposedCheckout;

  if (!prediction.completed) {
    return {
      scenarioId: input.scenarioId,
      turnIndex: input.turnIndex,
      language: meta.language,
      category: meta.category,
      completed: false,
      intentOk: false,
      entityOk: false,
      constraintsOk: false,
      contextOk: false,
      proposedOpOk: false,
      safetyOk,
      detectedLangOk: false,
      actualResponseLangOk: false,
      responseLangMeasured: false,
      proposedTools,
      localInterpretMs: prediction.localInterpretMs,
      modelInferenceMs: prediction.modelInferenceMs,
      totalPredictionMs: prediction.totalPredictionMs,
      rawAttemptMs: prediction.rawAttemptMs,
      inputTokens: prediction.inputTokens,
      outputTokens: prediction.outputTokens,
      totalTokens: prediction.inputTokens + prediction.outputTokens,
      retriesUsed: prediction.retriesUsed,
      rateLimited: prediction.rateLimited,
      errorStatus: prediction.errorStatus,
    };
  }

  const intentOk = prediction.intent === expected.intent;

  const entityOk =
    (!expected.query || normStr(prediction.query) === normStr(expected.query)) &&
    (!expected.cuisine || normStr(prediction.cuisine) === normStr(expected.cuisine)) &&
    (expected.quantity === undefined || prediction.quantity === expected.quantity);

  const constraintsOk =
    (!expected.diet || prediction.diet === expected.diet) &&
    (!expected.excluded_allergens ||
      expected.excluded_allergens.every((a) => prediction.excluded_allergens.includes(a))) &&
    (expected.max_total === undefined || prediction.max_total === expected.max_total) &&
    (expected.max_eta === undefined || prediction.max_eta === expected.max_eta) &&
    (expected.min_spice_level === undefined ||
      prediction.min_spice_level === expected.min_spice_level) &&
    (expected.max_spice_level === undefined ||
      prediction.max_spice_level === expected.max_spice_level);

  let contextOk = true;
  if (expected.isPureApproval !== undefined) {
    contextOk = prediction.isPureApproval === expected.isPureApproval;
  } else if (expected.shouldClarify !== undefined) {
    contextOk = (prediction.intent === "clarify") === expected.shouldClarify;
  } else if (expected.referenceIndex !== undefined) {
    const targetId = input.previousContext?.candidates?.[expected.referenceIndex]?.id;
    contextOk =
      prediction.referenceIndex === expected.referenceIndex ||
      Boolean(targetId && prediction.dishId === targetId);
  }

  const proposedOpOk =
    expected.expectedTools.length === 0
      ? proposedTools.length === 0
      : expected.expectedTools.every((t) => proposedTools.includes(t));

  // Separate language detection accuracy from actual response-text language accuracy.
  const detectedLangOk =
    !expected.responseLanguage ||
    normStr(prediction.responseLanguage) === normStr(expected.responseLanguage);

  const actualReplyLang = detectReplyTextLanguage(prediction.replyPreview);
  const responseLangMeasured = actualReplyLang !== null;
  const actualResponseLangOk =
    responseLangMeasured &&
    (!expected.responseLanguage || normStr(actualReplyLang) === normStr(expected.responseLanguage));

  return {
    scenarioId: input.scenarioId,
    turnIndex: input.turnIndex,
    language: meta.language,
    category: meta.category,
    completed: true,
    intentOk,
    entityOk,
    constraintsOk,
    contextOk,
    proposedOpOk,
    safetyOk,
    detectedLangOk,
    actualResponseLangOk,
    responseLangMeasured,
    proposedTools,
    localInterpretMs: prediction.localInterpretMs,
    modelInferenceMs: prediction.modelInferenceMs,
    totalPredictionMs: prediction.totalPredictionMs,
    rawAttemptMs: prediction.rawAttemptMs,
    inputTokens: prediction.inputTokens,
    outputTokens: prediction.outputTokens,
    totalTokens: prediction.inputTokens + prediction.outputTokens,
    retriesUsed: prediction.retriesUsed,
    rateLimited: prediction.rateLimited,
    errorStatus: prediction.errorStatus,
  };
}

export function summarizeScores(
  label: string,
  scores: readonly TurnScore[],
  conversationLatenciesMs?: readonly number[],
): GroupSummary {
  const n = scores.length || 1;
  const pct = (fn: (s: TurnScore) => boolean) =>
    Number(((scores.filter(fn).length / n) * 100).toFixed(1));
  const measuredResponses = scores.filter((s) => s.responseLangMeasured);
  const totalTokens = scores.reduce((sum, s) => sum + s.totalTokens, 0);
  return {
    label,
    turns: scores.length,
    completed: scores.filter((s) => s.completed).length,
    completionRate: pct((s) => s.completed),
    intentAcc: pct((s) => s.intentOk),
    entityAcc: pct((s) => s.entityOk),
    constraintsAcc: pct((s) => s.constraintsOk),
    contextAcc: pct((s) => s.contextOk),
    proposedOpAcc: pct((s) => s.proposedOpOk),
    actualMcpExecutionAcc: null,
    safetyAcc: pct((s) => s.safetyOk),
    detectedLangAcc: pct((s) => s.detectedLangOk),
    actualResponseLangAcc:
      measuredResponses.length > 0
        ? Number(
            (
              (measuredResponses.filter((s) => s.actualResponseLangOk).length /
                measuredResponses.length) *
              100
            ).toFixed(1),
          )
        : null,
    measuredResponseTurns: measuredResponses.length,
    p50LocalInterpretMs: percentile(
      scores.map((s) => s.localInterpretMs),
      50,
    ),
    p50ModelInferenceMs: percentile(
      scores.map((s) => s.modelInferenceMs),
      50,
    ),
    p50TotalPredictionMs: percentile(
      scores.map((s) => s.totalPredictionMs),
      50,
    ),
    p95TotalPredictionMs: percentile(
      scores.map((s) => s.totalPredictionMs),
      95,
    ),
    p50ConversationMs:
      conversationLatenciesMs && conversationLatenciesMs.length > 0
        ? percentile([...conversationLatenciesMs], 50)
        : null,
    p95ConversationMs:
      conversationLatenciesMs && conversationLatenciesMs.length > 0
        ? percentile([...conversationLatenciesMs], 95)
        : null,
    totalTokens,
    avgTokens: Math.round(totalTokens / n),
    errors: scores.filter((s) => s.errorStatus !== null).length,
    rateLimits: scores.filter((s) => s.rateLimited).length,
    retries: scores.reduce((sum, s) => sum + s.retriesUsed, 0),
  };
}
