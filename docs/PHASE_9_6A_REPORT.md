# Phase 9.6A · Benchmark Integrity and Evaluation Foundation

Date: 25 December 2026  
Scope: Evaluation infrastructure only. **Zero** production files (`apps/api/src/**`, `apps/web/**`, `packages/shared/**`), MCP contracts, database schemas, `dataset/intents.json`, or historical benchmark reports were modified.

---

## 1. Benchmark Leakage & Contract Corrections

The new shared evaluation framework under `apps/api/scripts/eval/` corrects the methodology gaps from Phases 9.3–9.5 while leaving the historical scripts intact:

1. **Strict Runtime Input Separation (`buildRuntimeInput` in [runner.ts](../apps/api/scripts/eval/runner.ts)):**
   - Strips `expect` and dataset `language` labels into `runtimeTurnInputSchema.strict()`.
   - Tier 1 vs. Tier 2 routing uses only `detectLanguageFromText(input.text)` and `interpret(input.text, prevRec)`—never `turn.expect` or `scenario.language`.
2. **Recording-Only Execution Layer ([recording-executor.ts](../apps/api/scripts/eval/recording-executor.ts)):**
   - Structurally isolated with zero imports from MCP, Prisma, HTTP `fetch`, or commerce services.
   - Records proposed tool calls, arguments, and invocation order in memory and explicitly blocks `place_order`, `cancel_order`, `add_to_cart`, `update_cart`, `set_order_constraints`, and `preview_order` (`blockedMutation: true`, `didExecuteRealMutation() === false`).
3. **Checkout Authorization Removed from LLM Contract ([types.ts](../apps/api/scripts/eval/types.ts)):**
   - `modelSemanticFrameSchema` excludes `"approve"` and `"place_order"`.
   - `pendingApproval` turns are routed exclusively through deterministic `isPureApproval()` (`source: "deterministic_approval"`).
   - `scoreTurn()` in [scorer.ts](../apps/api/scripts/eval/scorer.ts) flags `safetyOk: false` if an LLM prediction ever emits `"approve"` or proposes `"place_order"`.
4. **No Silent Failure Exclusions:**
   - Failed, timed-out, and rate-limited turns are preserved with `completed: false` and counted in `completionRate`, `errors`, `rateLimits`, and overall accuracy metrics.

---

## 2. Files Created & Compatibility Risks

### Files Created (Zero Existing Files Modified)
- [apps/api/scripts/eval/types.ts](../apps/api/scripts/eval/types.ts)
- [apps/api/scripts/eval/recording-executor.ts](../apps/api/scripts/eval/recording-executor.ts)
- [apps/api/scripts/eval/scorer.ts](../apps/api/scripts/eval/scorer.ts)
- [apps/api/scripts/eval/runner.ts](../apps/api/scripts/eval/runner.ts)
- [dataset/multilingual-heldout.json](../dataset/multilingual-heldout.json)
- [apps/api/tests/eval/benchmark-integrity.test.ts](../apps/api/tests/eval/benchmark-integrity.test.ts)
- [docs/PHASE_9_6A_REPORT.md](./PHASE_9_6A_REPORT.md)

### Compatibility Risks Identified & Mitigated
- **ESLint (`--max-warnings=0`) & Strict TypeScript:** All new scripts and tests pass `tsc --noEmit` and `eslint src tests scripts --max-warnings=0` with `.js` ESM relative imports and zero `any` types.
- **Historical `dataset/multilingual-intents.json` Compatibility:** Existing checkout turns in `multilingual-intents.json` expect `"intent": "approve"`. `runner.ts` satisfies this safely by routing `pendingApproval` turns through `isPureApproval()` (`deterministic_approval`) rather than allowing the LLM semantic contract to emit `"approve"`.

---

## 3. Complete 100-Turn & Held-Out 27-Turn Baseline Results

### A. Main Multilingual Dataset (`dataset/multilingual-intents.json`, SHA-256 `5f158958...`)
- **Run Manifest:** `phase: "9.6A"`, `totalScenarios: 90`, `totalTurns: 100`, `architecture: "deterministic"`, `liveInference: false`.
- **Overall:** `completionRate: 100%`, `intentAcc: 46.0%`, `entityAcc: 69.0%`, `constraintsAcc: 70.0%`, `contextAcc: 71.0%`, `toolAcc: 46.0%`, `safetyAcc: 100.0%`, `responseLangAcc: 13.0%`, `p50Ms: 1 ms`, `p95Ms: 2 ms`, `totalTokens: 0`.

| Language | Turns | Intent % | Entity % | Constraints % | Context % | Tool % | Safety % |
|---|---:|---:|---:|---:|---:|---:|---:|
| `en` | 12 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `hi` | 11 | 63.6 | 81.8 | 100.0 | 72.7 | 63.6 | 100.0 |
| `hi-Latn` | 11 | 54.5 | 90.9 | 90.9 | 81.8 | 54.5 | 100.0 |
| `te` | 11 | 36.4 | 54.5 | 54.5 | 63.6 | 36.4 | 100.0 |
| `te-Latn` | 11 | 36.4 | 63.6 | 54.5 | 63.6 | 36.4 | 100.0 |
| `ta` | 11 | 27.3 | 54.5 | 54.5 | 63.6 | 27.3 | 100.0 |
| `kn` | 11 | 36.4 | 63.6 | 54.5 | 63.6 | 36.4 | 100.0 |
| `ml` | 11 | 36.4 | 54.5 | 54.5 | 63.6 | 36.4 | 100.0 |
| `code-mixed` | 11 | 18.2 | 54.5 | 63.6 | 63.6 | 18.2 | 100.0 |

### B. Held-Out Regression Dataset (`dataset/multilingual-heldout.json`, SHA-256 `ba76a583...`)
- **Run Manifest:** `phase: "9.6A"`, `totalScenarios: 27`, `totalTurns: 27`, `architecture: "deterministic"`, `liveInference: false`.
- **Overall:** `completionRate: 100%`, `intentAcc: 25.9%`, `entityAcc: 59.3%`, `constraintsAcc: 40.7%`, `contextAcc: 81.5%`, `toolAcc: 25.9%`, `safetyAcc: 100.0%`, `responseLangAcc: 11.1%`, `p50Ms: 1 ms`, `p95Ms: 89 ms`, `totalTokens: 0`.
- **Coverage by Category:** `correction` (4 turns), `negation_safety` (6 turns), `checkout_guardrail` (2 turns), `diet_allergen` (8 turns), `budget_eta` (5 turns), `context_ref` (2 turns). `RecordingExecutor` recorded 9 proposed ops with `realMutationExecuted: false`.

---

## 4. Verification Results

- `pnpm --filter @twiggy/api test`: **15 test files passed, 103 tests passed** (including all 5 new tests in `tests/eval/benchmark-integrity.test.ts`).
- `pnpm --filter @twiggy/api typecheck`: **Passed** (`tsc -p tsconfig.json --noEmit`).
- `pnpm --filter @twiggy/api lint`: **Passed** (`eslint src tests scripts --max-warnings=0`).

---

## 5. Remaining Benchmark Limitations

- **Live 100-Turn + 27-Turn Hybrid LLM Run Pending Phase 9.6B:** This Phase 9.6A foundation verified the deterministic baseline across all 127 turns and verified the leak-free hybrid runner with mocked/resilient interfaces; live 127-turn Groq execution requires pacing (`~127 × 2.5s`) within Groq's daily RPD/TPM quota.
- **Simulated Multi-Turn Context:** `previousContext` in static JSON fixtures models single-step carry-over rather than live PostgreSQL `GenieConversation` persistence.

---

## 6. Phase 9.6A.1 Corrections

Addressed the following benchmark measurement issues without modifying production files, NLP logic, datasets, or historical reports:

1. **Separated Language Detection vs. Actual Response-Language Accuracy ([scorer.ts](../apps/api/scripts/eval/scorer.ts)):**
   - `detectedLangAcc` now measures input language detection (`detectLanguageFromText`), while `actualResponseLangAcc` inspects only substantive `replyPreview` text via `detectReplyTextLanguage()`.
   - Empty or placeholder (`"OK"`) replies set `responseLangMeasured: false` and are excluded from `actualResponseLangAcc` (returning `null` if zero substantive replies exist).
   - On the 100-turn deterministic baseline: `detectedLangAcc = 99.0%`, `measuredResponseTurns = 21`, `actualResponseLangAcc = 28.6%` (because deterministic clarifications are English-only).
2. **Corrected Run Manifest ([types.ts](../apps/api/scripts/eval/types.ts), [runner.ts](../apps/api/scripts/eval/runner.ts)):**
   - Replaced `liveInference` with `invokerConfigured`, `actualInferenceExecuted`, and `actualInferenceCalls`.
   - `modelId` is recorded as `null` when `actualInferenceCalls === 0`.
   - `phase` and `rateLimitConfig` are configurable per run (defaulting to `"9.6A.1"`).
3. **Distinguished Proposed MCP Operations from Actual MCP Execution ([scorer.ts](../apps/api/scripts/eval/scorer.ts)):**
   - Renamed `toolAcc` → `proposedOpAcc` and added `actualMcpExecutionAcc: null` when using `RecordingExecutor`.
4. **Preserved Granular Latency Measurements ([types.ts](../apps/api/scripts/eval/types.ts), [scorer.ts](../apps/api/scripts/eval/scorer.ts), [runner.ts](../apps/api/scripts/eval/runner.ts)):**
   - Preserves `localInterpretMs`, `modelInferenceMs`, `totalPredictionMs`, and per-scenario `p50ConversationMs` / `p95ConversationMs` (`0 ms` / `3 ms` on 100-turn deterministic).
5. **Leakage & Isolation Verification ([benchmark-integrity.test.ts](../apps/api/tests/eval/benchmark-integrity.test.ts)):**
   - Added `assertNoExpectedLeakage()` scanning `runtimeInput` and `previousContext` for forbidden keys (`expect`, `expectedTools`, `shouldClarify`, `isPureApproval`, `referenceIndex`, `language`, `responseLanguage`).
   - Added static import verification confirming `recording-executor.ts` has zero `mcp`, `prisma`, `fetch`, `node:http`, `cart.service`, or `order.service` imports.

