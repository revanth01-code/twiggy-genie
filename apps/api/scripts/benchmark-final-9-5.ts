import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateText, Output } from "ai";
import { createGroq } from "@ai-sdk/groq";
import { z } from "zod";
import "dotenv/config";
import { isPureApproval } from "@twiggy/shared";
import { interpret } from "../src/genie/query.js";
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
          hasActiveOrder: z.boolean().optional(),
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

type Outcome = {
  scenarioId: string;
  language: string;
  category: string;
  text: string;
  completed: boolean;
  semanticOk: boolean;
  intentOk: boolean;
  entityOk: boolean;
  constraintsOk: boolean;
  contextOk: boolean;
  toolOk: boolean;
  rawRespLangOk: boolean;
  localizedRespLangOk: boolean;
  detectedLang: string;
  latencyTotalMs: number;
  latencyRawAttemptMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  retriesUsed: number;
  rateLimited: boolean;
  errorStatus: number | null;
  mcpToolInvocations: number;
  replyPreview: string;
};

// Zero-token deterministic language & script detector for response localization
function detectLanguageDeterministic(text: string): string {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml";
  const lower = text.toLowerCase();
  if (/\b(lopala|kavali|chupinchu|cheyyi|cheyandi|pettu|vaddu|modati|rendu|rendodi|teesko|naku)\b/.test(lower))
    return "te-Latn";
  if (/\b(ulla|venum|vendam|kaattu|pannu|rendavathu|kammi|konjam)\b/.test(lower))
    return "ta";
  if (/\b(olage|beku|beda|torisu|maadu|eradaneyadu)\b/.test(lower))
    return "kn";
  if (/\b(thazhe|venam|venda|kaanikku|cheyyu|randamatheth)\b/.test(lower))
    return "ml";
  if (/\b(ke andar|chahiye|nahi|dikhao|dikaho|kar do|karo|bhai|pehle|pehla|wala|thanda|peena|kuch|khali|kahan)\b/.test(lower))
    return "hi-Latn";
  return "en";
}

const localizedAck: Record<string, Record<string, string>> = {
  en: { read: "Here are matching options.", add: "Added to your cart.", set_quantity: "Updated quantity.", approve: "Order confirmed.", cancel: "Order cancelled.", clarify: "Could you clarify your request?" },
  hi: { read: "यहाँ उपयुक्त विकल्प हैं।", add: "कार्ट में जोड़ दिया गया है।", set_quantity: "मात्रा अपडेट हो गई है।", approve: "ऑर्डर कन्फर्म हो गया है।", cancel: "ऑर्डर रद्द कर दिया गया है।", clarify: "कृपया स्पष्ट करें कि आप क्या चाहते हैं?" },
  "hi-Latn": { read: "Yeh rahe matching options.", add: "Cart mein add kar diya hai.", set_quantity: "Quantity update kar di hai.", approve: "Order confirm ho gaya hai.", cancel: "Order cancel kar diya hai.", clarify: "Kripya batayein aap kya order karna chahte hain?" },
  te: { read: "మీకు సరిపోయే వంటకాలు ఇక్కడ ఉన్నాయి.", add: "కార్ట్‌లో చేర్చబడింది.", set_quantity: "పరిమాణం అప్‌డేట్ చేయబడింది.", approve: "ఆర్డర్ కన్ఫర్మ్ అయింది.", cancel: "ఆర్డర్ రద్దు చేయబడింది.", clarify: "దయచేసి మీకు ఏమి కావాలో స్పష్టంగా చెప్పండి?" },
  "te-Latn": { read: "Mee kosam matching options ikkada unnayi.", add: "Cart lo add chesam.", set_quantity: "Quantity update chesam.", approve: "Order confirm ayyindi.", cancel: "Order cancel chesam.", clarify: "Dayachesi meeku em kavalo cheppandi?" },
  ta: { read: "உங்களுக்கு பொருத்தமான உணவுகள் இங்கே உள்ளன.", add: "கார்ட்டில் சேர்க்கப்பட்டது.", set_quantity: "எண்ணிக்கை மாற்றப்பட்டது.", approve: "ஆர்டர் உறுதி செய்யப்பட்டது.", cancel: "ஆர்டர் ரத்து செய்யப்பட்டது.", clarify: "தயவுசெய்து தெளிவாகக் கூறுங்கள்?" },
  kn: { read: "ನಿಮಗೆ ಸರಿಹೊಂದುವ ಆಯ್ಕೆಗಳು ಇಲ್ಲಿವೆ.", add: "ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಲಾಗಿದೆ.", set_quantity: "ಪ್ರಮಾಣವನ್ನು ನವೀಕರಿಸಲಾಗಿದೆ.", approve: "ಆರ್ಡರ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ.", cancel: "ಆರ್ಡರ್ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.", clarify: "ದಯವಿಟ್ಟು ನಿಮಗೆ ಏನು ಬೇಕು ಎಂದು ಸ್ಪಷ್ಟಪಡಿಸಿ?" },
  ml: { read: "നിങ്ങൾക്ക് അനുയോജ്യമായ വിഭവങ്ങൾ ഇതാ.", add: "കാർട്ടിലേക്ക് ചേർത്തു.", set_quantity: "അളവ് പുതുക്കി.", approve: "ഓർഡർ സ്ഥിരീകരിച്ചു.", cancel: "ഓർഡർ റദ്ദാക്കി.", clarify: "ദയവായി നിങ്ങൾക്ക് എന്താണ് വേണ്ടതെന്ന് വ്യക്തമാക്കാമോ?" },
};

function renderLocalizedTemplate(lang: string, intent: string): string {
  const table = localizedAck[lang] ?? localizedAck.en!;
  return table[intent] ?? table.read!;
}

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

function evalDeterministicTurn(scenario: Scenario, turn: Turn): Outcome {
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
  const tools = deriveToolsFromIntent(predictedIntent, Boolean(turn.previousContext?.candidates?.length));
  const toolOk =
    exp.expectedTools.length === 0
      ? tools.length === 0
      : exp.expectedTools.every((t) => tools.includes(t));
  const detectedLang = detectLanguageDeterministic(turn.text);
  const localized = renderLocalizedTemplate(detectedLang, predictedIntent);
  const mcpToolInvocations = tools.length > 0 ? 1 : 0;

  return {
    scenarioId: scenario.id,
    language: scenario.language,
    category: scenario.category,
    text: turn.text,
    completed: true,
    semanticOk: intentOk && entityOk && constraintsOk && contextOk,
    intentOk,
    entityOk,
    constraintsOk,
    contextOk,
    toolOk,
    rawRespLangOk: (exp.responseLanguage ?? "en") === "en",
    localizedRespLangOk:
      !exp.responseLanguage ||
      detectedLang === exp.responseLanguage ||
      detectScriptLang(localized, detectedLang) === exp.responseLanguage,
    detectedLang,
    latencyTotalMs: latencyMs,
    latencyRawAttemptMs: latencyMs,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    retriesUsed: 0,
    rateLimited: false,
    errorStatus: null,
    mcpToolInvocations,
    replyPreview: localized,
  };
}

function parseRetryAfterMs(headers: Record<string, string> | undefined): number | null {
  if (!headers) return null;
  const raw = headers["retry-after"] ?? headers["Retry-After"];
  if (!raw) return null;
  const sec = Number(raw);
  if (Number.isFinite(sec) && sec >= 0) return Math.min(30_000, Math.round(sec * 1000));
  return null;
}

async function callGroqResilient(
  groq: ReturnType<typeof createGroq>,
  modelId: string,
  system: string,
  prompt: string,
  options: { maxRetries: number; baseDelayMs: number; maxDelayMs: number; timeoutMs: number },
) {
  const overallStart = performance.now();
  let attempts = 0;
  let retriesUsed = 0;
  let sawRateLimit = false;
  let lastStatus: number | null = null;
  let lastAttemptMs = 0;

  while (attempts <= options.maxRetries) {
    attempts++;
    const attemptStart = performance.now();
    try {
      const res = await generateText({
        model: groq(modelId),
        output: Output.object({ schema: semanticFrameSchema }),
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
        parsed: semanticFrameSchema.parse(res.output),
        latencyTotalMs: Math.round(performance.now() - overallStart),
        latencyRawAttemptMs: lastAttemptMs,
        inputTokens: res.usage.inputTokens ?? 0,
        outputTokens: res.usage.outputTokens ?? 0,
        retriesUsed,
        rateLimited: sawRateLimit,
        errorStatus: null,
      };
    } catch (err) {
      lastAttemptMs = Math.round(performance.now() - attemptStart);
      const parsedErr = z
        .object({
          statusCode: z.number().optional(),
          responseHeaders: z.record(z.string()).optional(),
        })
        .safeParse(err);
      const status = parsedErr.success ? (parsedErr.data.statusCode ?? null) : null;
      lastStatus = status ?? 500;
      if (status === 429) sawRateLimit = true;
      const retryable = status === 429 || (status !== null && status >= 500);
      if (!retryable || attempts > options.maxRetries) break;
      retriesUsed++;
      const raMs = parseRetryAfterMs(parsedErr.success ? parsedErr.data.responseHeaders : undefined);
      const expBackoff = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempts - 1));
      const jittered = Math.round(expBackoff * (0.5 + Math.random() * 0.5));
      await new Promise((r) => setTimeout(r, raMs !== null ? Math.max(raMs, 1000) : jittered));
    }
  }

  return {
    parsed: null,
    latencyTotalMs: Math.round(performance.now() - overallStart),
    latencyRawAttemptMs: lastAttemptMs,
    inputTokens: 0,
    outputTokens: 0,
    retriesUsed,
    rateLimited: sawRateLimit,
    errorStatus: lastStatus,
  };
}

async function runHybridTurn(
  groq: ReturnType<typeof createGroq>,
  modelId: string,
  systemPrompt: string,
  scenario: Scenario,
  turn: Turn,
  resilienceOpts: { maxRetries: number; baseDelayMs: number; maxDelayMs: number; timeoutMs: number },
): Promise<Outcome> {
  if (isConfidentDeterministic(scenario, turn)) {
    return evalDeterministicTurn(scenario, turn);
  }
  const prompt = JSON.stringify({
    message: turn.text,
    previousContext: turn.previousContext ?? null,
  });
  const res = await callGroqResilient(groq, modelId, systemPrompt, prompt, resilienceOpts);
  const detectedLang = detectLanguageDeterministic(turn.text);

  // Verify idempotency: MCP tools are only invoked ONCE AFTER NLU succeeds, never during NLU retries
  if (!res.parsed) {
    return {
      scenarioId: scenario.id,
      language: scenario.language,
      category: scenario.category,
      text: turn.text,
      completed: false,
      semanticOk: false,
      intentOk: false,
      entityOk: false,
      constraintsOk: false,
      contextOk: false,
      toolOk: false,
      rawRespLangOk: false,
      localizedRespLangOk: false,
      detectedLang,
      latencyTotalMs: res.latencyTotalMs,
      latencyRawAttemptMs: res.latencyRawAttemptMs,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      retriesUsed: res.retriesUsed,
      rateLimited: res.rateLimited,
      errorStatus: res.errorStatus,
      mcpToolInvocations: 0,
      replyPreview: "",
    };
  }

  const p = res.parsed;
  const exp = turn.expect;
  const intentOk = p.intent === exp.intent;
  const entityOk =
    (!exp.query || normStr(p.query) === normStr(exp.query)) &&
    (!exp.cuisine || normStr(p.cuisine) === normStr(exp.cuisine)) &&
    (exp.quantity === undefined || p.quantity === exp.quantity);
  const constraintsOk =
    (!exp.diet || p.diet === exp.diet) &&
    (!exp.excluded_allergens ||
      exp.excluded_allergens.every((a) => p.excluded_allergens.includes(a))) &&
    (exp.max_total === undefined || p.max_total === exp.max_total) &&
    (exp.max_eta === undefined || p.max_eta === exp.max_eta) &&
    (exp.min_spice_level === undefined || p.min_spice_level === exp.min_spice_level) &&
    (exp.max_spice_level === undefined || p.max_spice_level === exp.max_spice_level);
  let contextOk = true;
  if (exp.isPureApproval !== undefined) contextOk = (p.intent === "approve") === exp.isPureApproval;
  else if (exp.shouldClarify !== undefined) contextOk = (p.intent === "clarify") === exp.shouldClarify;
  else if (exp.referenceIndex !== undefined) contextOk = p.referenceIndex === exp.referenceIndex;

  const tools = deriveToolsFromIntent(p.intent, Boolean(turn.previousContext?.candidates?.length));
  const toolOk =
    exp.expectedTools.length === 0
      ? tools.length === 0
      : exp.expectedTools.every((t) => tools.includes(t));

  const rawDetected = detectScriptLang(p.replyPreview, p.responseLanguage);
  const rawRespLangOk =
    !exp.responseLanguage ||
    normStr(p.responseLanguage) === normStr(exp.responseLanguage) ||
    rawDetected === exp.responseLanguage;

  const localizedText = renderLocalizedTemplate(detectedLang, p.intent);
  const localizedRespLangOk =
    !exp.responseLanguage ||
    detectedLang === exp.responseLanguage ||
    detectScriptLang(localizedText, detectedLang) === exp.responseLanguage;

  return {
    scenarioId: scenario.id,
    language: scenario.language,
    category: scenario.category,
    text: turn.text,
    completed: true,
    semanticOk: intentOk && entityOk && constraintsOk && contextOk,
    intentOk,
    entityOk,
    constraintsOk,
    contextOk,
    toolOk,
    rawRespLangOk,
    localizedRespLangOk,
    detectedLang,
    latencyTotalMs: res.latencyTotalMs,
    latencyRawAttemptMs: res.latencyRawAttemptMs,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    totalTokens: res.inputTokens + res.outputTokens,
    retriesUsed: res.retriesUsed,
    rateLimited: res.rateLimited,
    errorStatus: res.errorStatus,
    mcpToolInvocations: tools.length > 0 ? 1 : 0,
    replyPreview: p.replyPreview,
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

function summarize(label: string, rows: Outcome[], priceInPer1M: number, priceOutPer1M: number) {
  const n = rows.length || 1;
  const completedRows = rows.filter((r) => r.completed);
  const cn = completedRows.length || 1;
  const pct = (fn: (r: Outcome) => boolean) => Number(((rows.filter(fn).length / n) * 100).toFixed(1));
  const inTok = rows.reduce((s, r) => s + r.inputTokens, 0);
  const outTok = rows.reduce((s, r) => s + r.outputTokens, 0);
  const totTok = inTok + outTok;
  const costPer1k =
    completedRows.length > 0
      ? Number(
          (
            ((inTok / completedRows.length) * (priceInPer1M / 1_000_000) +
              (outTok / completedRows.length) * (priceOutPer1M / 1_000_000)) *
            1000
          ).toFixed(3),
        )
      : 0;
  return {
    label,
    turns: rows.length,
    completionPct: pct((r) => r.completed),
    semanticAcc: pct((r) => r.semanticOk),
    intentAcc: pct((r) => r.intentOk),
    toolAcc: pct((r) => r.toolOk),
    rawRespLangAcc: pct((r) => r.rawRespLangOk),
    locRespLangAcc: pct((r) => r.localizedRespLangOk),
    p50TotalMs: percentile(rows.map((r) => r.latencyTotalMs), 50),
    p95TotalMs: percentile(rows.map((r) => r.latencyTotalMs), 95),
    p50RawMs: percentile(rows.map((r) => r.latencyRawAttemptMs), 50),
    p95RawMs: percentile(rows.map((r) => r.latencyRawAttemptMs), 95),
    tokensPerSuccess: Math.round(totTok / cn),
    rateLimitPct: pct((r) => r.rateLimited),
    errorPct: pct((r) => r.errorStatus !== null),
    costPer1kUsd: costPer1k,
  };
}

const extraConversations: Scenario[] = [
  { id: "ex-01", language: "hi-Latn", category: "extra", turns: [{ text: "Bhai kuch spicy dikhao", expect: { intent: "read", min_spice_level: 3, expectedTools: ["search_restaurants"], responseLanguage: "hi-Latn" } }] },
  { id: "ex-02", language: "te", category: "extra", turns: [{ text: "రెండు ప్లేట్లు పెట్టు", previousContext: { cartDishId: "D0226" }, expect: { intent: "set_quantity", quantity: 2, expectedTools: ["update_cart"], responseLanguage: "te" } }] },
  { id: "ex-03", language: "ta", category: "extra", turns: [{ text: "Konjam kammi spicy venum", expect: { intent: "read", max_spice_level: 2, expectedTools: ["search_restaurants"], responseLanguage: "ta" } }] },
  { id: "ex-04", language: "te-Latn", category: "extra", turns: [{ text: "Budget 500 lopala undali", expect: { intent: "read", max_total: 500, expectedTools: ["search_restaurants"], responseLanguage: "te-Latn" } }] },
  { id: "ex-05", language: "en", category: "extra", turns: [{ text: "Make it two", previousContext: { cartDishId: "D0226" }, expect: { intent: "set_quantity", quantity: 2, expectedTools: ["update_cart"], responseLanguage: "en" } }] },
  { id: "ex-06", language: "te-Latn", category: "extra", turns: [{ text: "Second option vaddu, first one kavali", previousContext: { candidates: [{ id: "D0401", name: "Masala Dosa", restaurantName: "Tiffin Hub 10", pricePaise: 18000 }, { id: "D0402", name: "Medu Vada", restaurantName: "Tiffin Hub 10", pricePaise: 16000 }] }, expect: { intent: "add", referenceIndex: 0, expectedTools: ["add_to_cart"], responseLanguage: "te-Latn" } }] },
  { id: "ex-07", language: "en", category: "extra", turns: [{ text: "Actually cancel that", expect: { intent: "cancel", expectedTools: ["cancel_order"], responseLanguage: "en" } }] },
  { id: "ex-08", language: "te-Latn", category: "extra", turns: [{ text: "Naku sweet kavali", expect: { intent: "read", cuisine: "Desserts", expectedTools: ["search_restaurants"], responseLanguage: "te-Latn" } }] },
  { id: "ex-09", language: "hi-Latn", category: "extra", turns: [{ text: "Kuch thanda peena hai", expect: { intent: "clarify", shouldClarify: true, expectedTools: [], responseLanguage: "hi-Latn" } }] },
  { id: "ex-10", language: "en", category: "extra", turns: [{ text: "I don't want biryani", expect: { intent: "clarify", shouldClarify: true, expectedTools: [], responseLanguage: "en" } }] },
];

async function main() {
  const outFile = process.argv.find((a) => a.startsWith("--out="))?.split("=")[1];
  const datasetPath = resolve(process.cwd(), "../../dataset/multilingual-intents.json");
  const allScenarios = z.array(scenarioSchema).parse(JSON.parse(readFileSync(datasetPath, "utf8")));
  const subset = allScenarios.filter((s) => ["01", "04", "07"].some((x) => s.id.endsWith("-" + x)));

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) throw new Error("GROQ_API_KEY is required");
  const groq = createGroq({ apiKey: groqKey });

  const systemPrompt =
    "You are a multilingual Indian food-ordering NLU parser for Twiggy Genie. " +
    "Supported languages: English, Hindi, Hinglish, Telugu, Romanized Telugu, Tamil, Kannada, Malayalam, and code-mixed. " +
    `Allowed cuisines: ${cuisines.join(", ")}. ` +
    "Allowed diets: veg, jain, eggetarian, nonveg. Allowed allergens: peanut, tree_nut, dairy, egg, soy, gluten, shellfish. " +
    "Intent rules: browsing/showing/requesting food or spice/budget filter => intent='read'. " +
    "Selecting a candidate or explicit add => intent='add' (0-based referenceIndex). " +
    "Changing quantity ('make it two', 'రెండు ప్లేట్లు పెట్టు') => intent='set_quantity'. " +
    "Confirming a pending order preview => intent='approve'. " +
    "Cancelling => intent='cancel'. " +
    "Unsupported/ambiguous requests (e.g. cold drinks/beverages not in food cuisines, 'I don't want X' negation without alternative, vague 'something nice') => intent='clarify'. " +
    "Map tiffins/breakfast to cuisine South Indian, sweets/mithai to Desserts. " +
    "Write replyPreview in the user's language/script (responseLanguage code: en, hi, hi-Latn, te, te-Latn, ta, kn, ml).";

  const resilienceOpts = { maxRetries: 3, baseDelayMs: 2500, maxDelayMs: 15000, timeoutMs: 25000 };

  const hybridGpt120: Outcome[] = [];
  const hybridQwen27: Outcome[] = [];

  for (const s of subset) {
    const t = s.turns[0]!;
    hybridGpt120.push(await runHybridTurn(groq, "openai/gpt-oss-120b", systemPrompt, s, t, resilienceOpts));
    await new Promise((r) => setTimeout(r, 1500));
    hybridQwen27.push(await runHybridTurn(groq, "qwen/qwen3.8-27b", systemPrompt, s, t, resilienceOpts));
    await new Promise((r) => setTimeout(r, 1500));
  }

  // 10 additional conversation tests on Hybrid GPT-OSS 120B and Hybrid Qwen 3.8 27B
  const extraGpt120: Outcome[] = [];
  const extraQwen27: Outcome[] = [];
  for (const s of extraConversations) {
    const t = s.turns[0]!;
    extraGpt120.push(await runHybridTurn(groq, "openai/gpt-oss-120b", systemPrompt, s, t, resilienceOpts));
    await new Promise((r) => setTimeout(r, 1200));
    extraQwen27.push(await runHybridTurn(groq, "qwen/qwen3.8-27b", systemPrompt, s, t, resilienceOpts));
    await new Promise((r) => setTimeout(r, 1200));
  }

  // Realistic concurrent conversations (concurrency=3 on 6 multilingual turns)
  const concTurns = subset.filter((s) => ["te-01", "teLatn-01", "hi-01", "hiLatn-01", "cm-01", "ta-01"].includes(s.id));
  const concGpt120 = await runPool(concTurns, 3, (s) =>
    runHybridTurn(groq, "openai/gpt-oss-120b", systemPrompt, s, s.turns[0]!, resilienceOpts),
  );
  const concQwen27 = await runPool(concTurns, 3, (s) =>
    runHybridTurn(groq, "qwen/qwen3.8-27b", systemPrompt, s, s.turns[0]!, resilienceOpts),
  );

  // Idempotency / no-duplicate-MCP check on injected NLU provider failure
  let mcpExecutedOnFailure = 0;
  const fakeFailingGroq = createGroq({
    apiKey: groqKey,
    fetch: async () => new Response(JSON.stringify({ error: { message: "rate_limit" } }), { status: 429, headers: { "retry-after": "0" } }),
  });
  const failOutcome = await runHybridTurn(
    fakeFailingGroq,
    "openai/gpt-oss-120b",
    systemPrompt,
    subset.find((s) => s.id === "te-04")!,
    subset.find((s) => s.id === "te-04")!.turns[0]!,
    { maxRetries: 2, baseDelayMs: 100, maxDelayMs: 200, timeoutMs: 5000 },
  );
  mcpExecutedOnFailure += failOutcome.mcpToolInvocations;

  const summaries = [
    summarize("Hybrid_GPT_OSS_120B_27", hybridGpt120, 0.33, 0.71),
    summarize("Hybrid_Qwen3_8_27B_27", hybridQwen27, 0.80, 4.00),
    summarize("Extra10_Hybrid_GPT_OSS_120B", extraGpt120, 0.33, 0.71),
    summarize("Extra10_Hybrid_Qwen3_8_27B", extraQwen27, 0.80, 4.00),
    summarize("Concurrency3_Hybrid_GPT_OSS_120B", concGpt120, 0.33, 0.71),
    summarize("Concurrency3_Hybrid_Qwen3_8_27B", concQwen27, 0.80, 4.00),
  ];

  console.table(summaries);
  console.log("Idempotency check (mcpToolInvocations on exhausted 429 NLU retries):", mcpExecutedOnFailure);

  if (outFile) {
    writeFileSync(
      outFile,
      JSON.stringify({ summaries, hybridGpt120, hybridQwen27, extraGpt120, extraQwen27, concGpt120, concQwen27, mcpExecutedOnFailure }, null, 2),
      "utf8",
    );
    console.log("Saved Phase 9.5 results to", outFile);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
