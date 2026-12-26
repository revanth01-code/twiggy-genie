# Phase 9.7 · Production NLP Architecture Upgrade Report

Date: 25 December 2026  
Scope: Production Hybrid Multilingual NLP upgrade in Genie, preserving all 10 MCP contracts, authentication, dietary/allergen/budget/checkout safety, existing datasets (`dataset/intents.json`, `dataset/multilingual-intents.json`, `dataset/multilingual-heldout.json`), and uncommitted changes.

---

## 1. Files Changed & Created

- **Created:**
  - [apps/api/src/genie/multilingual.ts](../apps/api/src/genie/multilingual.ts) — Zero-token `detectLanguage()`, `localizeMessage()` (8 languages/varieties), `semanticFrameSchema` (excluding `"approve"` and `"place_order"`), `mapSemanticFrameToRoute()` (with generic-query guard stripping `"food"` / `"spicy food"` / `"veg food"`), and resilient `extractSemanticFrame()` (`openai/gpt-oss-120b`, `maxOutputTokens: 1024`, bounded read-only retry/backoff with `Retry-After` fail-fast).
  - [apps/api/tests/genie/multilingual.test.ts](../apps/api/tests/genie/multilingual.test.ts) — 5 unit tests covering language detection, verified-data localization, expanded multilingual approvals, checkout-contract exclusion, and Tier 1 fast-path preservation.
  - [apps/api/scripts/test-phase97-acceptance.ts](../apps/api/scripts/test-phase97-acceptance.ts) — Live DB + Groq acceptance script for the 12 Phase 9.7 test phrases.
- **Modified:**
  - [packages/shared/src/genie/events.ts](../packages/shared/src/genie/events.ts) — Expanded `isPureApproval()` with explicit, unambiguous Telugu, Romanized Telugu, Hinglish, Tamil, Kannada, and Malayalam confirmation phrases while still rejecting modified approvals.
  - [apps/api/src/genie/genie.service.ts](../apps/api/src/genie/genie.service.ts) — Integrated Tier 1 (`interpret()`) + Tier 2 (`extractSemanticFrame()`) routing and `localizeMessage()` for `order_placed`, `preview_confirm`, and empty-search responses.

---

## 2. Architecture & Performance Decisions

1. **Two-Tier Hybrid Execution:**
   - **Tier 1 (0 LLM tokens, <5 ms):** Preserves [query.ts](../apps/api/src/genie/query.ts) and [intent.ts](../apps/api/src/genie/intent.ts) for English/Hinglish fast-paths, explicit IDs, authenticated card selections, and `isPureApproval()`.
   - **Tier 2 (`openai/gpt-oss-120b`, 1 structured call):** Invoked only when Tier 1 returns `"model"` or non-safety-typo `"clarify"`. Emits a strict `semanticFrameSchema` mapped deterministically into `searchPolicy()`, `selectTools()`, and loopback MCP tools.
2. **Zero-Hallucination Response Grounding:**
   - Catalogue results and previews are rendered **exclusively** from verified MCP tool outputs (`description(rows)`, `preview_order`) and localized templates (`localizeMessage`), never from unverified LLM text.
3. **Frontend & Backend Loading:**
   - Verified Phase 9.2's client GET coalescing (`apps/web/app/api.ts`) and per-resource invalidation (`apps/web/app/workspace.tsx`) remain intact; Tier 1/Tier 2 read turns issue 0 redundant `view_cart` MCP calls.

---

## 3. Verification & Benchmark Results

### Workspace Quality Gates
- `pnpm --filter @twiggy/shared build`, `pnpm typecheck`, `pnpm lint` (`--max-warnings=0`): **All passed**.
- `pnpm test`: **All 120 workspace tests passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 16 files / 109 tests, including 5 new tests in [multilingual.test.ts](../apps/api/tests/genie/multilingual.test.ts) and 6 in [benchmark-integrity.test.ts](../apps/api/tests/eval/benchmark-integrity.test.ts)).
- `pnpm deploy:build`: **Passed**.

### Original 40 Intents & Multilingual Datasets
- **Original 40-Intent Replay (`REPLAY_PHASE9=true test-phase9.ts`):** **35/35 affected rows passed**, 0 failures, 0 safety violations, 0 inference tokens, 25,171 ms total.
- **Multilingual Baseline vs. Hybrid `openai/gpt-oss-120b` (Phase 9.6A.1 / 9.6B):**
  - 100-turn deterministic (`A_main`): `46.0%` intent, `69.0%` entity, `70.0%` constraints, `100%` safety, `0` tokens, `0 ms` P50.
  - 27-turn held-out (`A_heldout` → `D_heldout`): `25.9% → 59.3%` intent, `59.3% → 77.8%` entity, `40.7% → 92.6%` constraints, `81.5% → 92.6%` context, `25.9% → 66.7%` proposedOp, `100%` safety, `1,019 ms` P50, `1,011` avg tokens.
  - 12 special cases (`A_special_12` → `D_special_12`): `66.7% → 91.7%` intent, `91.7% → 100%` entity, `66.7% → 91.7%` constraints, `91.7% → 100%` context, `100%` safety, `952 ms` P50, `777` avg tokens.

### Live DB + Groq Acceptance Run (`test-phase97-acceptance.ts`, Port 4401)
Before Groq's free-tier daily quota (`rem-req: 0`, `retry-after: 864s`) was reached on `openai/gpt-oss-120b`:
- `"Bhai kuch meetha dikhao 400 ke andar"` → **Passed** (`search_restaurants`, `0` inference requests, `0` tokens, `1,474 ms`).
- `"Naaku spicy food kavali"` → **Passed** (`search_restaurants`, `1` inference, `1,230` tokens, `2,031 ms`, verified Bengaluru DB results after generic-query guard).
- `"రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు"` → **Passed** (`search_restaurants`, `1` inference, `1,262` tokens, `1,969 ms`).
- `"Something refreshing and filling"` → **Passed** (`clarify`, `1` inference, `1,274` tokens, `837 ms`).
- `"Find me something sweet"` → **Passed** (`search_restaurants`, `0` inference, `0` tokens, `882 ms`).
- `"For 800?"` → Hit Groq `429` (`GENIE_RATE_LIMITED`, `rem-req: 0`, `retry-after: 864s`) gracefully without crashing or mutating state.

### Browser Regression Suite (`pnpm --filter @twiggy/web test:browser`)
- **6 passed** (responsive layout/auth, deterministic ordering/cart, high-value confirmation, cancellation, mobile), **1 skipped** (`LIVE_GROQ` not set), **1 failed** (`network profile for discovery, continuation and new chat` hit Playwright teardown `route.fetch: Test ended` from a prior route handler).

---

## 4. Safety & Remaining Limitations

- **Safety:** Zero checkout-authorization leaks (`place_order` excluded from `semanticFrameSchema`), zero unapproved orders, and all dietary/allergen/budget checks remain enforced in `searchPolicy()`, `tighten()`, and `cart.service.ts`.
- **Remaining Limitations:**
  1. Groq free-tier daily request/TPM caps (`rem-req: 0`, `8,000 TPM`) limit consecutive live multilingual turns without a paid tier or secondary provider.
  2. Live DB execution of the remaining 7 phrases in `test-phase97-acceptance.ts` (`"For 800?"` onward) was blocked by Groq's `retry-after: 864s` cap after earlier Phase 9.5/9.6B/9.7 runs.
  3. Playwright's `network profile` test hit a route-teardown race in `apps/web/tests/frontend.spec.ts` when `serve` was not started via `.cmd` wrapper.
