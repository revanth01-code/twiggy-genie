# Phase 9.7.1 · Production Integration Audit

Date: 25 December 2026  
Scope: Audit and hardening of Phase 9.7 (`multilingual.ts`, `genie.service.ts`, `events.ts`, `multilingual.test.ts`, and `frontend.spec.ts`) without adding new features or changing the hybrid architecture.

---

## 1. Defects Found & Fixed

| Area | Defect Found | Root Cause & Fix |
|---|---|---|
| **Multi-turn language preservation** | Short follow-ups (`"yes"`, `"For 800?"`) in a Telugu/Hindi conversation fell back to `"en"` in `detectLanguage()`. | Added `resolveConversationLanguage()` in [multilingual.ts](../apps/api/src/genie/multilingual.ts) and wired it into [genie.service.ts](../apps/api/src/genie/genie.service.ts) to preserve the prior `USER` message's non-English language on short approvals and bare numeric follow-ups. |
| **Error localization** | `safeError()` in `genie.service.ts` emitted English-only error strings (`GENIE_RATE_LIMITED`, `GENIE_TIMEOUT`, `GENIE_PROVIDER_ERROR`) even on non-English turns. | Added `rate_limited`, `timeout`, and `provider_unavailable` templates across all 8 languages in `multilingual.ts` and localized those errors in `genie.service.ts` catch handling. |
| **Browser test teardown failure** | `network profile for discovery, continuation and new chat` failed in Playwright with `route.fetch: Test ended` at `frontend.spec.ts:367`. | Test lifecycle race (not a frontend defect): in-flight `route.fetch()` / `route.continue()` callbacks in `apps/web/tests/frontend.spec.ts` threw when the test ended. Added `await p.unrouteAll({ behavior: "ignoreErrors" })` before test teardown in both routed tests. |

---

## 2. Correctness, Checkout Safety & Provider Resilience Checks

- **Language Detection & Disambiguation:** Verified Telugu native script, Romanized Telugu, Hindi, Hinglish, Tamil, Kannada, Malayalam, `read` vs `preview`, generic-query stripping (`"spicy food"` → `min_spice_level: 3` with `query` omitted), and budget/quantity/ETA disambiguation.
- **Checkout Safety:** Verified `isPureApproval()` ([events.ts](../packages/shared/src/genie/events.ts)) and `semanticFrameSchema` ([multilingual.ts](../apps/api/src/genie/multilingual.ts)):
  - Rejects negated confirmations (`"don't confirm"`, `"confirm mat karo"`, `"confirm cheyyaku"`), ambiguous confirmations (`"ok"`, `"haan"`, `"sare"`), embedded confirmations (`"I said yes earlier, now show dosa"`, `"ok yes confirm cheyyi and add vada"`), and modified approvals (`"yes, but make it two"`, `"confirm cheyyi kani quantity 2 pettu"`).
  - Expired previews, replayed approvals, and duplicate concurrent approvals remain enforced deterministically by `handlePendingApproval()` and `beginTurn()`.
- **Provider Resilience (Mocked Fetch):** Verified `extractSemanticFrame()` fails fast (1 request, 0 retries) when `Retry-After: 864` (`> 60s`), never retries side-effecting MCP operations, and preserves user-visible error messages.

---

## 3. Full Verification Results

- `pnpm typecheck`: **Passed** (`packages/shared`, `apps/api`, `apps/web`).
- `pnpm lint`: **Passed** (`--max-warnings=0` across all 3 packages).
- `pnpm test`: **124 tests passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 16 files / **113 tests**, including 9/9 in [multilingual.test.ts](../apps/api/tests/genie/multilingual.test.ts) and 6/6 in [benchmark-integrity.test.ts](../apps/api/tests/eval/benchmark-integrity.test.ts)).
- `REPLAY_PHASE9=true pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts`: **35/35 affected rows of the 40-intent dataset passed** (`failures: 0`, `violations: 0`, `tokens: 0`).
- `pnpm --filter @twiggy/web test:browser`: **7 passed, 1 skipped** (`LIVE_GROQ` unset), including `network profile for discovery, continuation and new chat`.
- `pnpm deploy:build` & `pnpm --filter @twiggy/web build`: **Passed**.

---

## 4. Remaining Limitations & Reproduction Commands

### Limitations
- Provider resilience (`429` `Retry-After: 864` fail-fast) was verified in unit tests using mocked `globalThis.fetch`; live Groq calls remain subject to free-tier daily quota (`rem-req: 0` when exhausted).
- The `LIVE_GROQ=true` browser test was skipped in `test:browser` to avoid consuming exhausted free-tier quota.

### Reproduction Commands
```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm deploy:build
pnpm --filter @twiggy/web build
$env:PORT="4000"; $env:ENABLE_GENIE="true"; $env:REPLAY_PHASE9="true"; pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts
pnpm --filter @twiggy/web test:browser
```
