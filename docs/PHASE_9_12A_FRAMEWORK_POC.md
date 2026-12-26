# Phase 9.12A — Existing AI Framework Integration Proof of Concept

> **Scope & Guardrails:** Isolated framework PoC only. Production Genie (`apps/api/src/genie/`) was **not** modified or replaced, `place_order` was **not** exposed, no real orders were placed, MCP contracts and DB schemas were unchanged, `zod` was **not** upgraded, and no commits/pushes/deployments were made.

---

## 1. Executive Summary & Recommendation

**Status:** Isolated Mastra PoC built, typechecked, and smoke-tested; **full A/B/C comparative benchmark blocked by exhausted free-tier quotas** on both Gemini (`500 RPD` exhausted, retry ~13h 35m) and Groq `openai/gpt-oss-120b` (`100 RPD` and `8,000 TPM` exhausted).

**Preliminary Architecture Assessment:**
1. **Do NOT integrate Rasa CALM** — Python microservice + Kubernetes/Redis/Kafka + 1,000 conv/month free cap ($35k+/yr Enterprise) adds heavy operational overhead to a TypeScript/Fastify monorepo.
2. **Mastra (`@mastra/core`, `@mastra/memory`, `@mastra/observability`)** is viable on Node.js + TypeScript (`Apache-2.0`, compatible with `zod@3.25.76`), directly supports Groq (`@ai-sdk/groq`) and Gemini (`google/gemini-2.5-flash` via `GOOGLE_GENERATIVE_AI_API_KEY`), and provides built-in `SensitiveDataFilter` tracing.
3. **Key Empirical Trade-off:** Mastra's `Memory` + `workingMemory` adds extra system-prompt and tool-call token overhead, which triggered Groq's `8,000 TPM` rate-limit backpressure (`[LLM] Rate limit approaching, waiting 10 seconds`) faster than minimal `ai` SDK orchestration.
4. **Next Step (after quota reset / paid tier):** Complete the 3-conversation verification and full A/B/C benchmark comparing **B (Minimal AI SDK + Structured Context)** vs **C (Mastra Agent + Memory)** before committing to a production migration.

---

## 2. Existing Architecture Audit — What Mastra Can Replace

`apps/api/src/genie/` currently contains **~4,378 lines across 18 files**:

| Component | Lines | Mastra Replacement? | Notes |
| --- | ---: | --- | --- |
| `tool-loop.ts` | 838 | **Yes (`Agent`)** | Replaced by Mastra's multi-step agent loop + `maxSteps`. |
| `providers.ts` | 475 | **Partial** | Mastra handles Gemini/Groq routing, but custom failover (`Gemini → Sarvam → Groq`) and Sarvam OpenAI-compat still need thin adapters. |
| `conversation.service.ts` | 183 | **Yes (`Memory`)** | Thread history & working memory replace custom message windowing (requires persistent storage adapter for production). |
| `event-stream.ts` | 26 | **Yes (`agent.stream`)** | Native streaming support. |
| `query.ts` / `multilingual.ts` | 1,356 | **Reduce** | Regex/rule-based multilingual extraction can be retired once LLM + structured context/memory proves superior on A/B/C. |
| `confirmation-controller.ts`, `safety.service.ts`, MCP tools | 145+ | **NO (Keep Deterministic)** | Auth, budget, allergen, cart validation, preview freshness, and `place_order` **must** remain deterministic backend authority. |

---

## 3. Package, Licensing & Compatibility Verification

Verified via `npm view` and `pnpm --filter @twiggy/api add`:

| Package | Version | License | Node / Zod Compatibility | Status in PoC |
| --- | --- | --- | --- | --- |
| `@mastra/core` | `1.91.0` | `Apache-2.0` | `node >=22.13.0`, `zod ^3.25.0 \|\| ^4.0.0` | Installed & typechecked |
| `@mastra/memory` | `1.45.0` | `Apache-2.0` | `@mastra/core >=1.86.0` | Installed & typechecked |
| `@mastra/observability` | `1.25.3` | `Apache-2.0` | `zod ^3.25.0 \|\| ^4.0.0` | Installed & typechecked |
| `@mastra/mcp` | `2.13.2` | `Apache-2.0` | **Requires `zod ^4.2.0`** | **Skipped** (repo uses `zod@3.25.76`); used `createTool` adapters instead |
| `@mastra/langfuse` | `1.8.1` | `Apache-2.0` | OpenTelemetry `@opentelemetry/api ^1.9.0` | Evaluated (not installed; built-in `Observability` + `SensitiveDataFilter` used) |

### Provider Compatibility Check ([smoke.ts](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/smoke.ts))
- **Direct Gemini (`google/gemini-2.5-flash`):** Uses `GOOGLE_GENERATIVE_AI_API_KEY` (mapped from `GEMINI_API_KEY`) directly — no external gateway auth required. Failed live call due to **exhausted free-tier daily quota** (`HTTP 429 RESOURCE_EXHAUSTED`, `limit: 500`, retry in `13h35m`).
- **Groq (`@ai-sdk/groq` `openai/gpt-oss-120b`):** **PASS** in **592 ms** (`83` input + `42` output = `125` tokens).
- **Sarvam (`sarvam-105b` OpenAI-compat):** **FAIL** (`9 ms`: `Failed to resolve model configuration` in Mastra's built-in router). Needs `@ai-sdk/openai-compatible` or a custom `LanguageModelV2` wrapper if Sarvam fallback is required inside Mastra.

---

## 4. Isolated Mastra PoC & Observability

Created in [apps/api/scripts/poc-mastra/](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/):
- [recording-tools.ts](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/recording-tools.ts): Real read-only Prisma/PostgreSQL catalogue queries (`search_restaurants`, `get_menu`) + recording-only in-memory cart/constraints/preview (`add_to_cart`, `update_cart`, `view_cart`, `set_order_constraints`, `preview_order`). `place_order` is excluded and blocked.
- [mastra-poc.ts](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/mastra-poc.ts): Single multilingual `Agent` (`twiggy-genie-mastra-poc`) + `Memory` (`lastMessages: 16`, structured `workingMemory`) + `Observability` with `SensitiveDataFilter` redacting `apiKey`, `api_key`, `authorization`, `password`, `token`, `email`, `phone`, `address` + `TestExporter`.
- [minimal-poc.ts](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/minimal-poc.ts): Baseline **B** using existing `ai` SDK (`generateText`, `stepCountIs(6)`) with structured context injection.
- [run-poc-3conv.ts](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/run-poc-3conv.ts): Incremental 3-conversation runner (`conv-01-en-casual`, `conv-05-hil-casual`, `conv-09-tel-casual`).

---

## 5. Incremental Check Results & Blockers

Executed `pnpm --filter @twiggy/api exec tsx scripts/poc-mastra/run-poc-3conv.ts` using `openai/gpt-oss-120b` ([results-poc-3conv.json](file:///d:/INDIA%20OPEN/apps/api/scripts/poc-mastra/results-poc-3conv.json)):

- **Typecheck (`pnpm --filter @twiggy/api typecheck`):** **PASS** (0 errors).
- **Conversation 1 (`conv-01-en-casual`):**
  - **B (Minimal AI SDK):** Turn 1 succeeded (`8,278 ms`, `search_restaurants` × 2); Turns 2–7 failed with Groq `8,000 TPM` rate limit.
  - **C (Mastra Agent):** Turn 1 executed `search_restaurants` × 2, then hit Groq's `8,000 TPM` limit; Mastra's built-in rate-limit handler slept `10s` twice (`remainingTokens: 261`, `169`), causing the `25s` `AbortSignal.timeout` to fire (`25,932 ms`).
- **Conversations 2 & 3 (`conv-05-hil-casual`, `conv-09-tel-casual`):**
  - Blocked by Groq's daily request quota (`100 RPD`, `Used 100, Requested 1`).
- **Full A/B/C Benchmark Status:** **BLOCKED on provider quotas** (neither Gemini nor Groq `openai/gpt-oss-120b` has remaining free-tier quota today; no mocked results were substituted).

---

## 6. Rasa CALM Investigation

| Dimension | Rasa CALM | Mastra (TypeScript) |
| --- | --- | --- |
| Runtime / Stack | Python + Rasa SDK action server | Native TypeScript / Node.js (same monorepo) |
| Infrastructure | Docker + Kubernetes + Helm + Redis + Kafka | Single Fastify process (+ Postgres storage adapter) |
| Licensing | Free Developer Edition capped at **1,000 external convs/month**; Enterprise ~$35k+/yr (`RASA_LICENSE`) | **Apache-2.0** (`@mastra/core`, `@mastra/memory`, `@mastra/observability`) |
| Verdict | **Rejected** — excessive infra & licensing cost | **Viable candidate** pending full A/B/C benchmark |
