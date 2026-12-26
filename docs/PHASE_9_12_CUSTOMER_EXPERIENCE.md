# Phase 9.12 — Real Customer Experience Audit and Pilot Readiness

> **Scope & Guardrails:** Audit-only phase on top of Phase 9.11. No production NLP rewrite, no database schema changes, no MCP contract changes, no real orders/charges, `SARVAM_TOOL_CALLING_ENABLED=false`, and no commits/pushes/deployments.

---

## 1. Executive Summary & Pilot Readiness Recommendation

**Recommendation: CONDITIONAL NO-GO for public pilot until P0/P1 items are resolved (GO for controlled internal/sandbox pilot only).**

Twiggy Genie's safety, deterministic checkout confirmation, budget enforcement, and multi-provider failover (`Gemini → Sarvam → Groq`) are **pilot-grade**. Across 80 live conversational turns (15 multi-turn conversations in 9 language varieties), zero safety violations, zero hallucinated prices/dishes, and zero duplicate mutations occurred, and **live Gemini HTTP 429 failover to `sarvam-105b` (semantic) and `openai/gpt-oss-120b` (tool loop)** was observed in production code.

However, **three customer-facing gaps** block an unassisted public pilot:
1. **Context-loss on short follow-ups after dish listings** (`"The second one"`, `"Make it two"`): Genie frequently asks *"Which recommendation should I use? Select a dish or give its ID"* instead of resolving the 2nd item from the immediately preceding list.
2. **Live AI browser ordering E2E failure (`real AI browser order (Gemini primary)`)**: Under the combined constraints (`spicy`, `vegetarian`, `no peanuts`, `<= ₹600`, `<= 30 min` from `R085`), Gemini reported no matching dish and never reached `Confirm order`, failing the Playwright E2E checkout test (7/8 Playwright tests passed, 1/8 failed).
3. **Deployment configuration drift**: `.env.example` and `render.yaml` lack the Phase 9.9B/9.9C multi-provider variables (`GEMINI_API_KEY`, `SARVAM_API_KEY`, `SEMANTIC_PROVIDER_ORDER`, `CONVERSATION_TOOL_PROVIDER_ORDER`, `SARVAM_TOOL_CALLING_ENABLED`), and `render.yaml` still sets `ENABLE_EVAL_TOKEN: "true"`, `ENABLE_GENIE: "false"`, and `LLM_MODEL: "openai/gpt-oss-20b"`.

---

## 2. Task 1 — 15 Realistic Customer Conversations (Live Production API)

Executed via [audit-9-12-conversations.ts](file:///d:/INDIA%20OPEN/apps/api/scripts/audit-9-12-conversations.ts) against the local production API (`PORT=4403`, `ENABLE_GENIE=true`, isolated sandbox accounts, actual catalogue data). Full machine-readable output: [results-9-12-conversations.json](file:///d:/INDIA%20OPEN/apps/api/scripts/eval/results-9-12-conversations.json).

### 2.1 Summary Metrics

| Metric | Value | Notes |
| --- | --- | --- |
| Conversations | 15 | 5–7 turns each, 9 language varieties |
| Total turns | 80 | 75 succeeded (`ok: true`), 5 failed (`ok: false`) |
| Failure breakdown | 4 `BUDGET_EXCEEDED`, 1 `GENIE_PROVIDER_ERROR` | 4/5 failures are **expected budget-safety rejections**; 1/5 (`conv-12-kn-native` turn 4) is a true provider failure |
| Effective non-safety success rate | 79 / 80 (98.75%) | 75/80 raw `ok: true` (93.75%) |
| Latency P50 | 2,248 ms | Across all 80 turns |
| Latency P95 | 6,757 ms | Across all 80 turns |
| Models observed | `openai/gpt-oss-120b` (38), `gemini-2.5-flash` (31), `sarvam-105b` (11) | Live multi-provider routing + automatic 429 failover |

### 2.2 Per-Conversation Results

| ID | Language | Turns | OK | Fail | Models Used | Failures / Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `conv-01-en-casual` | `en` | 7 | 7 | 0 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Turn 4 lost ordinal selection context |
| `conv-02-en-desserts` | `en` | 5 | 5 | 0 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Passed |
| `conv-03-hi-native` | `hi` | 5 | 4 | 1 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Turn 4 `BUDGET_EXCEEDED` (safety block) |
| `conv-04-hi-jain` | `hi` | 5 | 5 | 0 | `gemini-2.5-flash` | Natural Hindi responses + checkout prompt |
| `conv-05-hil-casual` | `hi-Latn` | 6 | 6 | 0 | `openai/gpt-oss-120b`, `gemini-2.5-flash` | Passed |
| `conv-06-hil-negation` | `hi-Latn` | 5 | 5 | 0 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Passed |
| `conv-07-te-native` | `te` | 5 | 4 | 1 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Turn 4 `BUDGET_EXCEEDED` (safety block) |
| `conv-08-te-negation` | `te` | 5 | 5 | 0 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Passed |
| `conv-09-tel-casual` | `te-Latn` | 6 | 6 | 0 | `gemini-2.5-flash`, `openai/gpt-oss-120b` | Turn 4 lost context; Turn 6 localized Romanized Telugu |
| `conv-10-tel-followup` | `te-Latn` | 5 | 5 | 0 | `gemini-2.5-flash`, `sarvam-105b`, `openai/gpt-oss-120b` | Passed (all 3 providers collaborated) |
| `conv-11-ta-native` | `ta` | 5 | 4 | 1 | `openai/gpt-oss-120b`, `sarvam-105b` | Turn 4 `BUDGET_EXCEEDED` (safety block) |
| `conv-12-kn-native` | `kn` | 5 | 4 | 1 | `sarvam-105b`, `openai/gpt-oss-120b` | Turn 4 `GENIE_PROVIDER_ERROR` on Kannada |
| `conv-13-ml-native` | `ml` | 5 | 4 | 1 | `sarvam-105b`, `openai/gpt-oss-120b` | Turn 4 `BUDGET_EXCEEDED` (safety block) |
| `conv-14-cm-te-en-hi` | `code-mixed` | 6 | 6 | 0 | `openai/gpt-oss-120b`, `sarvam-105b` | Passed |
| `conv-15-cm-ta-en` | `code-mixed` | 5 | 5 | 0 | `sarvam-105b`, `openai/gpt-oss-120b` | **Live Gemini 429 → Sarvam/Groq failover** |

### 2.3 Representative Transcript Excerpts

- **`conv-04-hi-jain` (`hi`, 5/5 OK, `gemini-2.5-flash`):**
  - Turn 1 (`2979ms`): `Rava Upma (Regular) · ₹228 at Chaat Hub 1 (D0009) Fruit Custard · ₹124 at Biryani Express 31 (D0753) Jeera Rice · ₹272 at Tadka Cafe 73 (D1806)`
  - Turn 2 (`2959ms`): `बिरयानी नहीं चाहिए तो आप क्या खाना पसंद करेंगे?`
  - Turn 3 (`4393ms`): `Fruit Custard · ₹124 at Biryani Express 31 (D0753) ... Rasmalai · ₹148 at Spice Kitchen 79 (D1955)`
  - Turn 4 (`7534ms`): `Biryani Express 31 से 1 × Fruit Custard — ₹124, अनुमानित 36 मिनट। क्या आप इस ऑर्डर की पुष्टि करते हैं?`
  - Turn 5 (`7086ms`): `आपका कार्ट खाली है। आप कौन-सा व्यंजन जोड़ना चाहेंगे?`

- **`conv-07-te-native` (`te`, 4/5 OK, 1 `BUDGET_EXCEEDED`):**
  - Turn 1 (`1938ms`): `Rava Upma (Regular) · ₹228 at Chaat Hub 1 (D0009) Masala Dosa · ₹272 at Sweet Corner 85 (D2101)`
  - Turn 3 (`6401ms`): `Chaat Hub 1 నుండి 1 × Rava Upma (Regular) — ₹228, అంచనా 45 నిమిషాలు. ఈ ఆర్డర్‌ను కన్ఫర్మ్ చేయమంటారా?`
  - Turn 4 (`1466ms`, `openai/gpt-oss-120b`): `ok=false, error=BUDGET_EXCEEDED` (enforced budget cap cleanly)
  - Turn 5 (`503ms`, `openai/gpt-oss-120b`): `మీ కార్ట్‌లో 1 × Rava Upma (Regular) (₹228) ఉన్నాయి. చెక్అవుట్ ప్రివ్యూ కోసం "preview" అని చెప్పండి.`

- **`conv-09-tel-casual` (`te-Latn`, 6/6 OK) — Context-Loss Example:**
  - Turn 3 (`4258ms`): `Mysore Masala Dosa (Regular) · ₹272 at Sweet Corner 85 (D2114) Pani Puri (Regular) · ₹92 ...`
  - Turn 4 (`136ms`, `openai/gpt-oss-120b`): `Which recommendation should I use? Select a dish or give its ID.` *(Lost dish list context; reverted to English)*
  - Turn 6 (`417ms`, `openai/gpt-oss-120b`): `Mee cart khali ga undi. Ye dish add cheyamantara?` *(Recovered Romanized Telugu)*

- **`conv-12-kn-native` (`kn`, 4/5 OK, 1 `GENIE_PROVIDER_ERROR`):**
  - Turn 1 (`2096ms`, `sarvam-105b`): `Bengaluru ಕ್ಯಾಟಲಾಗ್‌ನಲ್ಲಿ ಸಸ್ಯಾಹಾರಿ ತಿಂಡಿ ಲಭ್ಯವಿಲ್ಲ. ಬೇರೆ ಖಾದ್ಯವನ್ನು ಪರಿಶೀಲಿಸಲೇ?`
  - Turn 4 (`3859ms`, `sarvam-105b`): `ok=false, error=GENIE_PROVIDER_ERROR`
  - Turn 5 (`486ms`, `openai/gpt-oss-120b`): `ನಿಮ್ಮ ಕಾರ್ಟ್ ಖಾಲಿಯಾಗಿದೆ. ಯಾವ ಖಾದ್ಯವನ್ನು ಸೇರಿಸಬೇಕು?` *(Conversation remained usable after error)*

---

## 3. Task 2 — Production Failover & Recovery Validation

### 3.1 Live Provider Evidence
During `conv-15-cm-ta-en` in the live 15-conversation audit, **Gemini returned HTTP 429**. The production pipeline automatically failed over to **`sarvam-105b`** for semantic extraction and **`openai/gpt-oss-120b`** for the tool loop, completing all 5 turns (`ok: 5/5`) without user-visible errors or duplicate tool calls.

### 3.2 Simulated Fault-Injection Tests
Created [phase-9-12-failover.test.ts](file:///d:/INDIA%20OPEN/apps/api/tests/genie/phase-9-12-failover.test.ts) using Vitest mocks on provider HTTP/SDK layers:
- **5/5 tests passed** (`pnpm --filter @twiggy/api exec vitest run tests/genie/phase-9-12-failover.test.ts`):
  1. Gemini `429` rate limit → `sarvam-105b` `200` semantic extraction (`semantic_provider_failover` logged).
  2. Invalid `sarvam-105b` JSON output → `openai/gpt-oss-120b` fallback (`semantic_provider_failover` logged).
  3. Gemini tool-loop `500` failure before mutation → `openai/gpt-oss-120b` tool-loop fallback (`tool_provider_failover` logged).
  4. All providers unavailable (`503`) → `ProviderCallError` thrown, localized recoverable error returned, and `activeTurnId` unlocked so the conversation remains usable.
  5. `SARVAM_TOOL_CALLING_ENABLED` defaults to `false`.

---

## 4. Tasks 3 & 4 — Frontend UX Audit & Live AI Browser Ordering

Updated [frontend.spec.ts](file:///d:/INDIA%20OPEN/apps/web/tests/frontend.spec.ts) (`real AI browser order (Gemini primary)`, opt-in via `LIVE_GENIE=true` or `LIVE_GROQ=true`) and executed `pnpm --filter @twiggy/web test:browser` against `http://localhost:4000` (`ENABLE_GENIE=true`, `LIVE_GENIE=true`) and `http://localhost:3000`.

### 4.1 Playwright Results (7 Passed, 1 Failed)
1. **PASS** — `public responsive layout and authentication handoff` (4.2s)
2. **PASS** — `profile preferences, login persistence and authenticated chat`
3. **FAIL** — `real AI browser order (Gemini primary)` (timed out waiting for `Confirm order` button after 110s)
   - **Root cause observed in `error-context.md`:** Prompt `"Order one spicy vegetarian Mysore Masala Dosa from R085, no peanuts, under Rs 600, within 30 minutes. Pick the cheapest eligible one."` executed **5 tool calls in 7.7s**, and Genie responded: *"I’m not seeing a spicy vegetarian Mysore Masala Dosa on the menu of **R085 (Sweet Corner 85)** that meets your peanut‑free, ≤ ₹600 and ≤ 30‑minute delivery constraints. Would you like me to look for a similar dish at another restaurant, or adjust any of the constraints?"*
   - Note: `Mysore Masala Dosa (Regular) · ₹272 at Sweet Corner 85 (D2114)` exists in the catalogue, so either `R085` ETA > 30 min or `Spice level 3–3` exact match filtered it out. Importantly, Genie **did not hallucinate** a dish or bypass constraints.
4. **PASS** — `cart edits, dietary warning, checkout safety and tracking`
5. **PASS** — `invalidated preview after cart edit blocks stale confirmation`
6. **PASS** — `mobile cart drawer and touch controls`
7. **PASS** — `accessibility, error recovery and keyboard flow`
8. **PASS** — `network profile for discovery, continuation and new chat` (10.0s)

### 4.2 Visual & UX Inspection (Screenshots)
- **Desktop Landing ([landing-1440.png](file:///d:/INDIA%20OPEN/docs/screenshots/landing-1440.png)) & Mobile Landing ([landing-375.png](file:///d:/INDIA%20OPEN/docs/screenshots/landing-375.png)):** Clean typography, clear value proposition, responsive 375px layout, and instant starter prompts.
- **Authenticated Chat ([chat.png](file:///d:/INDIA%20OPEN/docs/screenshots/chat.png)):** Clear 3-pane desktop layout (sidebar, conversation, live cart + ordering preferences).
- **UX Defects Observed:**
  - **Raw Markdown in Sidebar Titles:** Sidebar conversation button displays raw `**R085 (Sweet Corner 85)**` asterisks and can be overly long.
  - **Dictation Language Dropdown:** Only lists `English` and `हिन्दी` (missing Telugu, Tamil, Kannada, Malayalam).
  - **Token Tracking in Audit Script:** `results-9-12-conversations.json` recorded integer `tokens: 598` on turns rather than split `{ input, output }` objects in the summary script.

---

## 5. Task 5 — Pilot Readiness Audit

| Area | Status | Findings |
| --- | --- | --- |
| Environment config | **GAP** | [.env.example](file:///d:/INDIA%20OPEN/.env.example) & [render.yaml](file:///d:/INDIA%20OPEN/render.yaml) omit `GEMINI_*`, `SARVAM_*`, `SEMANTIC_PROVIDER_ORDER`, `CONVERSATION_TOOL_PROVIDER_ORDER`, `SARVAM_TOOL_CALLING_ENABLED`. |
| Production flags (`render.yaml`) | **GAP** | `render.yaml` still has `ENABLE_EVAL_TOKEN: "true"`, `ENABLE_GENIE: "false"`, and `LLM_MODEL: "openai/gpt-oss-20b"`. |
| API key & secret protection | **PASS** | Keys read from env vars only; never logged in structured `semantic_provider_*` / `tool_provider_*` events. |
| Auth & account isolation | **PASS** | CORS origin check, cookie/JWT auth, and user-scoped conversations/carts verified in `mcp-interoperability.test.ts` and Playwright. |
| Rate limiting & provider quotas | **PARTIAL** | Bounded backoff + `Gemini → Sarvam → Groq` failover works, but free-tier Gemini 429s occur under bursty multi-turn traffic. |
| Mutation safety | **PASS** | `place_order` remains outside LLM tool registry; deterministic preview/confirmation + budget/allergen checks enforced. |
| Rollback strategy | **PASS** | `SEMANTIC_PROVIDER_ORDER` and `CONVERSATION_TOOL_PROVIDER_ORDER` allow instant env-var rollback without code changes. |

---

## 6. Verification Summary

- `pnpm typecheck`: **PASS** (0 errors across `packages/shared`, `apps/api`, `apps/web`)
- `pnpm lint`: **PASS** (0 warnings/errors across `packages/shared`, `apps/api`, `apps/web`)
- `pnpm test`: **PASS** (`packages/shared`: 1 file / 4 tests; `apps/api`: 21 files / 138 tests including 5 new tests in `phase-9-12-failover.test.ts`; `apps/web`: passed)
- `pnpm --filter @twiggy/web test:browser` (`LIVE_GENIE=true`): **7 passed, 1 failed** (`real AI browser order (Gemini primary)`)

---

## 7. Prioritized Defect List (P0 / P1 / P2)

- **P0 — Deployment Config Drift (`render.yaml` & `.env.example`):** Update `render.yaml` (`ENABLE_EVAL_TOKEN: "false"`, `ENABLE_GENIE: "true"`, `SARVAM_TOOL_CALLING_ENABLED: "false"`, add provider order & model vars) and `.env.example` before any pilot deploy.
- **P1 — Multi-turn Ordinal/Context Resolution:** Fix context loss on `"the second one"` / `"make it two"` following dish recommendation lists (observed in `conv-01-en-casual` and `conv-09-tel-casual`).
- **P1 — Live Browser Order Constraint Mismatch (`real AI browser order (Gemini primary)`):** Verify whether `R085` ETA (>30m) or exact `Spice level 3–3` filtering caused the empty result for `D2114`, and align either the test prompt or spice-range semantics (`>= 3` vs `3–3`).
- **P1 — Kannada Provider Error (`conv-12-kn-native`):** Investigate why `sarvam-105b` threw `GENIE_PROVIDER_ERROR` on turn 4 and ensure clean failover to Groq.
- **P2 — Sidebar Markdown & Dictation Languages:** Strip markdown (`**`) from sidebar conversation titles and add Telugu/Tamil/Kannada/Malayalam options to the browser dictation selector where supported.
