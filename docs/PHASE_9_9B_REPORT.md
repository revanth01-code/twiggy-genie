# Phase 9.9B — Multi-Provider Semantic Architecture Report

## 1. Summary

Phase 9.9B implements a provider-independent `SemanticProvider` abstraction and bounded failover chain for Twiggy Genie's Tier 2 semantic extraction while preserving Tier 1 deterministic NLP, existing MCP contracts, database schemas, and deterministic checkout/safety safeguards.

Default provider failover order (configurable via `SEMANTIC_PROVIDER_ORDER`):
1. **Primary:** `gemini-2.5-flash` (Google Gemini API via `x-goog-api-key` header)
2. **Secondary:** `sarvam-105b` (Sarvam Chat Completions API via `api-subscription-key` header)
3. **Optional Tertiary:** `openai/gpt-oss-120b` (Groq Chat Completions API via `Authorization: Bearer`)

## 2. Files Changed

| File | Purpose |
| --- | --- |
| `apps/api/src/config/env.ts` | Added `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-2.5-flash`), `SARVAM_API_KEY`, `SARVAM_MODEL` (`sarvam-105b`), `SEMANTIC_PROVIDER_ORDER` (`gemini,sarvam,groq`). |
| `apps/api/src/genie/providers.ts` | Created `SemanticProvider` interface, `ProviderCallError`, `createGeminiSemanticProvider`, `createSarvamSemanticProvider`, `createGroqSemanticProvider`, `safeProviderLog` (redacted structured logging), and `runSemanticFailover`. |
| `apps/api/src/genie/multilingual.ts` | Wired `extractSemanticFrame` to `runSemanticFailover` using environment-configured providers while keeping `semanticFrameSchema` and Tier 1 routing unchanged. |
| `apps/api/src/genie/genie.service.ts` | Updated Genie readiness check to accept any configured semantic provider (`geminiApiKey`, `sarvamApiKey`, or `groqApiKey`), mapped `ProviderCallError` in `safeError`, recorded `usedModel` in SSE `usage` events, and preserved the Groq `streamText` fallback guard. |
| `apps/api/tests/genie/multilingual.test.ts` | Added mocked unit and failover tests covering Gemini 429 -> Sarvam 200, Gemini 401 non-retry + Sarvam malformed JSON -> Groq 200, and structured log redaction. |
| `docs/PHASE_9_9B_REPORT.md` | This implementation and verification report. |

## 3. Architecture & Failure Handling

- **Tier 1 Deterministic Fast Path:** Unchanged. Deterministic turns execute locally with `0` LLM tokens and never invoke external providers.
- **Tier 2 Semantic Extraction:** Calls `extractSemanticFrame`, which validates every provider response against `semanticFrameSchema` (Zod) before accepting it.
- **Bounded Failover (`runSemanticFailover`):**
  - Handles HTTP `429`, `5xx`, network failures, timeouts, and malformed JSON outputs.
  - Respects `Retry-After` headers with bounded delay caps.
  - Immediately fails over on `401`/`403` invalid credentials without retrying the same provider.
  - Never retries side-effecting MCP operations (`add_to_cart`, `place_order`, etc.).
- **Security & Privacy:**
  - API keys are kept strictly in environment variables and sent in request headers (`x-goog-api-key`, `api-subscription-key`, `Authorization`).
  - `safeProviderLog` logs only event name, provider, `modelId`, status/code, and `elapsedMs` — never API keys, headers, or raw user messages.
- **Checkout & Catalogue Safety:**
  - `semanticFrameSchema` contains no checkout approval or `place_order` authorization capability.
  - All dish names, prices, ETAs, and availability come exclusively from verified MCP/commerce services.

## 4. Remaining Limitations

- **Complex Conversation `streamText` Fallback:** In `apps/api/src/genie/genie.service.ts`, the `route === "model"` multi-step tool-calling fallback (`streamText`) still depends on Groq (`GROQ_API_KEY`) and returns `GENIE_NOT_CONFIGURED` if `GROQ_API_KEY` is absent. The `SemanticProvider` abstraction isolates Tier 2 semantic extraction cleanly so `streamText`/tool-loop adapters for Gemini and Sarvam can be added in a future phase with dedicated integration tests.

## 5. Verification Results

| Check | Command | Result |
| --- | --- | --- |
| Workspace typecheck | `pnpm typecheck` | Passed |
| Workspace lint | `pnpm lint` | Passed |
| Workspace unit tests | `pnpm test` | **125 passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 114 across 16 test files; mocked provider & failover tests) |
| Production build | `pnpm deploy:build` | Passed |
| 40-intent replay | `REPLAY_PHASE9=true pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` | **35/35 affected passed** (`denominator: 40, failures: 0, violations: 0, empty: 15, calls: 35, tokens: 0, elapsed: 30343ms`) |
| Multilingual held-out (deterministic baseline) | `pnpm --filter @twiggy/api exec tsx scripts/eval/runner.ts --dataset=../../dataset/multilingual-heldout.json --arch=deterministic` | **27/27 completed**, `100%` safety accuracy, `100%` language detection accuracy, `25.9%` intent accuracy, `realMutationExecuted: false` |
| Live Gemini primary end-to-end check | Rebuilt `apps/api/dist/src/server.js` on port `4403` (`ENABLE_GENIE=true`) | **Passed (`LIVE_GEMINI_PRIMARY_OK`)**: 1 Tier 1 deterministic turn (`0` tokens) + 3 live `gemini-2.5-flash` turns (`653`, `638`, `587` tokens; `988ms`, `4432ms`, `4652ms` provider latency); no leaked keys or errors |
