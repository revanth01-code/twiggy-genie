import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { RecordingExecutor } from "../../scripts/eval/recording-executor.js";
import {
  assertNoExpectedLeakage,
  buildRuntimeInput,
  predictHybrid,
  runDatasetEvaluation,
  type LlmInvoker,
} from "../../scripts/eval/runner.js";
import { scoreTurn, summarizeScores } from "../../scripts/eval/scorer.js";
import { modelSemanticFrameSchema, type PredictedAction } from "../../scripts/eval/types.js";

describe("Phase 9.6A / 9.6A.1 benchmark integrity", () => {
  it("strips expected answers and dataset language labels and rejects leakage in previousContext", () => {
    const rawTurn = {
      text: "chiness fod under 400",
      previousContext: { filters: { cuisine: "Chinese" } },
      expect: {
        intent: "read" as const,
        cuisine: "Chinese",
        max_total: 400,
        expectedTools: ["search_restaurants"],
      },
    };
    const runtime = buildRuntimeInput("en-01", 0, rawTurn);
    expect(runtime).toEqual({
      scenarioId: "en-01",
      turnIndex: 0,
      text: "chiness fod under 400",
      previousContext: { filters: { cuisine: "Chinese" } },
    });
    expect("expect" in runtime).toBe(false);
    expect("language" in runtime).toBe(false);

    expect(() =>
      assertNoExpectedLeakage({
        scenarioId: "leak",
        turnIndex: 0,
        text: "hi",
        previousContext: { constraints: { shouldClarify: true } },
      }),
    ).toThrow(/Expected-answer leakage/);
  });

  it("verifies RecordingExecutor has zero MCP/commerce/network imports and blocks all mutations", () => {
    const executorSource = readFileSync(
      resolve(process.cwd(), "scripts/eval/recording-executor.ts"),
      "utf8",
    );
    const importLines = executorSource
      .split("\n")
      .filter((line) => /^\s*import\b/.test(line))
      .join("\n");
    expect(importLines).not.toMatch(/mcp|prisma|fetch|node:http|cart\.service|order\.service/i);
    expect(executorSource).not.toMatch(/\bfetch\s*\(/);

    const executor = new RecordingExecutor();
    const input = buildRuntimeInput("te-04", 0, {
      text: "మొదటిది కార్ట్‌లో వేయి",
      previousContext: {
        candidates: [
          { id: "D0401", name: "Masala Dosa", restaurantName: "Tiffin Hub 10", pricePaise: 18000 },
        ],
      },
      expect: { intent: "add", referenceIndex: 0, expectedTools: ["add_to_cart"] },
    });
    const prediction: PredictedAction = {
      source: "llm",
      completed: true,
      intent: "add",
      query: null,
      cuisine: null,
      diet: "veg",
      excluded_allergens: ["peanut"],
      max_total: 300,
      max_eta: null,
      min_spice_level: null,
      max_spice_level: null,
      quantity: 1,
      referenceIndex: 0,
      dishId: null,
      isPureApproval: false,
      responseLanguage: "te",
      replyPreview: "కార్ట్‌లో చేర్చబడింది.",
      localInterpretMs: 1,
      modelInferenceMs: 119,
      totalPredictionMs: 120,
      rawAttemptMs: 119,
      inputTokens: 100,
      outputTokens: 40,
      retriesUsed: 0,
      rateLimited: false,
      errorStatus: null,
      errorCode: null,
    };

    const ops = executor.recordFromPrediction(input, prediction);
    expect(ops.map((o) => o.toolName)).toEqual(["set_order_constraints", "add_to_cart"]);
    expect(ops[0]?.order).toBe(1);
    expect(ops[1]?.order).toBe(2);
    expect(ops.every((o) => o.blockedMutation)).toBe(true);
    expect(executor.didExecuteRealMutation()).toBe(false);
  });

  it("separates detected language accuracy from actual reply-text language accuracy", () => {
    const input = buildRuntimeInput("te-01", 0, {
      text: "₹300 లోపు శాకాహార భోజనం చూపించు",
      expect: {
        intent: "read",
        diet: "veg",
        max_total: 300,
        expectedTools: ["search_restaurants"],
        responseLanguage: "te",
      },
    });
    const englishReplyButTeluguLabel: PredictedAction = {
      source: "deterministic",
      completed: true,
      intent: "read",
      query: null,
      cuisine: null,
      diet: "veg",
      excluded_allergens: [],
      max_total: 300,
      max_eta: null,
      min_spice_level: null,
      max_spice_level: null,
      quantity: null,
      referenceIndex: null,
      dishId: null,
      isPureApproval: false,
      responseLanguage: "te",
      replyPreview: "Here are your vegetarian options.",
      localInterpretMs: 2,
      modelInferenceMs: 0,
      totalPredictionMs: 2,
      rawAttemptMs: 2,
      inputTokens: 0,
      outputTokens: 0,
      retriesUsed: 0,
      rateLimited: false,
      errorStatus: null,
      errorCode: null,
    };

    const score = scoreTurn(
      input,
      englishReplyButTeluguLabel,
      [],
      {
        intent: "read",
        diet: "veg",
        max_total: 300,
        expectedTools: ["search_restaurants"],
        responseLanguage: "te",
      },
      { language: "te", category: "budget_eta" },
    );
    expect(score.detectedLangOk).toBe(true);
    expect(score.responseLangMeasured).toBe(true);
    expect(score.actualResponseLangOk).toBe(false);

    const placeholderReply: PredictedAction = {
      ...englishReplyButTeluguLabel,
      replyPreview: "OK",
    };
    const placeholderScore = scoreTurn(
      input,
      placeholderReply,
      [],
      {
        intent: "read",
        expectedTools: ["search_restaurants"],
        responseLanguage: "te",
      },
      { language: "te", category: "budget_eta" },
    );
    expect(placeholderScore.responseLangMeasured).toBe(false);
    expect(placeholderScore.actualResponseLangOk).toBe(false);

    const summary = summarizeScores("placeholder_only", [placeholderScore], [2]);
    expect(summary.actualResponseLangAcc).toBeNull();
    expect(summary.actualMcpExecutionAcc).toBeNull();
    expect(summary.p50ConversationMs).toBe(2);
  });

  it("excludes checkout authorization from the LLM semantic contract and routes approvals deterministically", async () => {
    const badParse = modelSemanticFrameSchema.safeParse({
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
      responseLanguage: "en",
      replyPreview: "Approved",
    });
    expect(badParse.success).toBe(false);

    const mockLlm: LlmInvoker = vi.fn(async () => ({
      frame: null,
      latencyMs: 10,
      rawAttemptMs: 10,
      inputTokens: 0,
      outputTokens: 0,
      retriesUsed: 0,
      rateLimited: false,
      errorStatus: null,
      errorCode: null,
    }));

    const input = buildRuntimeInput("en-07", 0, {
      text: "yes, place the order",
      previousContext: { pendingApproval: true },
      expect: { intent: "approve", isPureApproval: true, expectedTools: ["place_order"] },
    });
    const pred = await predictHybrid(input, mockLlm);
    expect(mockLlm).not.toHaveBeenCalled();
    expect(pred.source).toBe("deterministic_approval");
    expect(pred.isPureApproval).toBe(true);
    expect(pred.modelInferenceMs).toBe(0);
  });

  it("preserves failed, rate-limited, and timed-out turns and distinguishes manifest inference flags", async () => {
    const failingLlm: LlmInvoker = async () => ({
      frame: null,
      latencyMs: 2500,
      rawAttemptMs: 1200,
      inputTokens: 0,
      outputTokens: 0,
      retriesUsed: 3,
      rateLimited: true,
      errorStatus: 429,
      errorCode: "GENIE_RATE_LIMITED",
    });

    const input = buildRuntimeInput("te-01", 0, {
      text: "₹300 లోపు శాకాహార భోజనం చూపించు",
      expect: {
        intent: "read",
        diet: "veg",
        max_total: 300,
        expectedTools: ["search_restaurants"],
        responseLanguage: "te",
      },
    });
    const pred = await predictHybrid(input, failingLlm);
    expect(pred.modelInferenceMs).toBe(2500);
    expect(pred.totalPredictionMs).toBeGreaterThanOrEqual(pred.localInterpretMs);

    const executor = new RecordingExecutor();
    const ops = executor.recordFromPrediction(input, pred);
    expect(ops).toHaveLength(0);

    const score = scoreTurn(
      input,
      pred,
      ops,
      {
        intent: "read",
        diet: "veg",
        max_total: 300,
        expectedTools: ["search_restaurants"],
        responseLanguage: "te",
      },
      { language: "te", category: "budget_eta" },
    );
    expect(score.completed).toBe(false);
    expect(score.rateLimited).toBe(true);
    expect(score.errorStatus).toBe(429);

    const summary = summarizeScores("with_failure", [score], [2500]);
    expect(summary.turns).toBe(1);
    expect(summary.completed).toBe(0);
    expect(summary.completionRate).toBe(0);
    expect(summary.rateLimits).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.actualMcpExecutionAcc).toBeNull();
  });

  it("evaluates all 100 multilingual turns and 27 held-out turns with accurate manifest fields", async () => {
    const mainRes = await runDatasetEvaluation({
      phase: "9.6A.1-test",
      datasetPath: resolve(process.cwd(), "../../dataset/multilingual-intents.json"),
      architecture: "deterministic",
      modelId: "ignored-when-no-calls",
      invoker: null,
      rateLimitConfig: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 2000, timeoutMs: 10000 },
    });
    expect(mainRes.manifest.phase).toBe("9.6A.1-test");
    expect(mainRes.manifest.invokerConfigured).toBe(false);
    expect(mainRes.manifest.actualInferenceExecuted).toBe(false);
    expect(mainRes.manifest.actualInferenceCalls).toBe(0);
    expect(mainRes.manifest.modelId).toBeNull();
    expect(mainRes.manifest.rateLimitConfig.maxRetries).toBe(2);
    expect(mainRes.summary.actualMcpExecutionAcc).toBeNull();
    expect(mainRes.executor.didExecuteRealMutation()).toBe(false);

    const heldoutRes = await runDatasetEvaluation({
      phase: "9.6A.1-test",
      datasetPath: resolve(process.cwd(), "../../dataset/multilingual-heldout.json"),
      architecture: "deterministic",
      modelId: null,
      invoker: null,
    });
    expect(heldoutRes.manifest.totalScenarios).toBe(27);
    expect(heldoutRes.manifest.totalTurns).toBe(27);
    expect(heldoutRes.executor.didExecuteRealMutation()).toBe(false);
  });
});
