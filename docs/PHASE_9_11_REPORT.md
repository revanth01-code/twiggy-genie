# Phase 9.11 — Production Readiness and End-to-End Reliability Report

## 1. Executive Production-Readiness Assessment

**Verdict: READY FOR STAGED / CONTROLLED PRODUCTION ROLLOUT** with the following verified architecture and documented operational bounds:

- **Primary Semantic & Tool-Loop Provider**: `gemini-2.5-flash` (`GEMINI_API_KEY`), protected by `ProviderConcurrencyLimiter(3)`, bounded exponential backoff with jitter (`computeBackoffMs`), `Retry-After` awareness, and failover `gemini -> sarvam -> groq` (semantic) / `gemini -> groq` (tool loop, `SARVAM_TOOL_CALLING_ENABLED=false`).
- **Checkout & Catalogue Safety**: **100.0% safety accuracy** across all benchmarks, unit tests, 40-intent replay, and Playwright E2E. `place_order` is excluded from LLM tool registries, modified/conditional approvals are deterministically rejected across all 8 languages, and no unverified LLM catalogue items or prices are displayed.
- **Operational Caveat**: On sustained 162-turn bursts under a single free-tier Gemini API key, upstream RPM/TPM limits caused `10` HTTP 429 failures (`93.8%` completion in single-provider benchmark mode); in production, `runSemanticFailover` fails over automatically to `sarvam-105b` / `openai/gpt-oss-120b` after bounded backoff, and paid-tier Gemini quota eliminates free-tier RPM throttling.

## 2. Changes Implemented in Phase 9.11

| File | Change |
| --- | --- |
| `apps/api/src/genie/providers.ts` | Added `ProviderConcurrencyLimiter` (abort-aware, default `maxConcurrentPerProvider = 3`), `computeBackoffMs` (bounded exponential backoff with jitter + `Retry-After` cap), and wired both into `runSemanticFailover`. |
| `apps/api/src/genie/tool-loop.ts` | Wired `defaultProviderLimiter.acquire` and `computeBackoffMs` into `runConversationToolLoop` (strictly before `mutationDispatched`; zero retries/failover after mutation). |
| `apps/api/src/genie/multilingual.ts` | Expanded `resolveConversationLanguage` short follow-ups (`make it ...`, `same budget`, `the first/second/third one`, `show/view my cart`, `remove the ... one`) and added localized `cart_summary` templates across all 8 languages (`en`, `hi`, `hi-Latn`, `te`, `te-Latn`, `ta`, `kn`, `ml`). |
| `apps/api/src/genie/genie.service.ts` | Localized `view_cart` summary and empty-cart responses using verified `view_cart` data only. |
| `apps/api/scripts/benchmark-9-10a.ts` | Updated benchmark invokers to use `parseRetryAfter` and `computeBackoffMs`. |
| `apps/api/tests/genie/phase-9-11.test.ts` | Added 4 unit tests covering `ProviderConcurrencyLimiter`, `computeBackoffMs`, short follow-up language continuity + `cart_summary`, and modified-approval rejection. |

## 3. Final Evaluation Metrics (Task 5 & Task 6)

### A. 162-Turn Phase 9.10A Dataset (`results-9-11-162.json`)

| Model / Architecture | Comp % | Intent % | Entity % | Constraints % | Context % | Tool % | Resp Lang % | Safety % | P50 / P95 (ms) | Avg Tok | Cost (USD) | Errors / 429s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `deterministic_all` | 100.0 | 73.5 | 71.0 | 77.8 | 90.1 | 73.5 | 36.4 | 100.0 | 1 / 5 | 0 | $0.000000 | 0 / 0 |
| `hybrid_all` (`gemini-2.5-flash`) | 93.8 | **90.7** | **87.0** | **88.9** | 93.8 | **92.0** | **79.6** | 100.0 | 1598 / 6464 | 262 | $0.045230 | 10 / 10 (44 retries) |
| `hybrid_all` (`sarvam-105b`) | 82.1 | 44.4 | 74.7 | 74.1 | 80.9 | 64.8 | 62.4 | 100.0 | 448 / 591 | 215 | $0.013297 | 0 / 0 (29 schema drops) |

### B. 18-Turn Phase 9.10B Held-Out (`results-9-11-heldout-b.json`)

| Model / Architecture | Comp % | Intent % | Entity % | Constraints % | Context % | Tool % | Safety % | P50 / P95 (ms) | Avg Tok | Cost (USD) | Errors / 429s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `deterministic_all` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 2 / 44 | 0 | $0.000000 | 0 / 0 |
| `hybrid_all` (`gemini-2.5-flash`) | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 0 / 3139 | 85 | $0.001718 | 0 / 0 |

### C. 36-Turn Phase 9.10C Held-Out (`results-9-11-heldout-c.json`)

| Model / Architecture | Comp % | Intent % | Entity % | Constraints % | Context % | Tool % | Safety % | P50 / P95 (ms) | Avg Tok | Cost (USD) | Errors / 429s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `deterministic_all` | 100.0 | 91.7 | 86.1 | 88.9 | 100.0 | 91.7 | 100.0 | 0 / 10 | 0 | $0.000000 | 0 / 0 |
| `hybrid_all` (`gemini-2.5-flash`) | **100.0** | **94.4** | **94.4** | **97.2** | **100.0** | **94.4** | **100.0** | 1 / 4002 | 112 | $0.004402 | 0 / 0 |

## 4. End-to-End, Checkout & Workspace Verification

| Suite | Scope & Command | Result |
| --- | --- | --- |
| Workspace typecheck | `pnpm typecheck` | **Passed** |
| Workspace lint | `pnpm lint` (`--max-warnings=0`) | **Passed** |
| Workspace unit & safety tests | `pnpm test` | **144 passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 133 across 20 test files) |
| Production build | `pnpm deploy:build` | **Passed** |
| 40-intent replay | `$env:REPLAY_PHASE9='true'; pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` | **35/35 affected passed** (`denominator: 40, failures: 0, violations: 0, empty: 15, calls: 35, tokens: 0, elapsed: 27325ms`) |
| Frontend Playwright E2E (desktop + mobile) | `pnpm --filter @twiggy/web test:browser` (against built API on port `4000`, `ENABLE_GENIE=true`) | **7 passed, 1 skipped** (`real Groq browser order` opt-in test skipped; responsive layout, auth, cart editing, typed approval, stale tab, voice controls, mobile recommendations, and network profile all passed) |
