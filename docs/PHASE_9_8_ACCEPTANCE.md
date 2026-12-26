# Phase 9.8 · Real-World Conversational Acceptance Report

Date: 25 December 2026  
Scope: End-to-end conversational acceptance across Multilingual, Context Preservation, Search Quality, Checkout/Lifecycle, and Frontend Browser suites using isolated sandbox accounts (`isSandbox=true`) against Neon PostgreSQL and local production builds. No commits, pushes, deployments, database resets, or modifications to `dataset/intents.json` occurred.

---

## 1. Executive Summary & Live vs. Deterministic Separation

- **Tier 1 Deterministic + MCP Commerce + Frontend:** **100% pass** on all deterministic scenarios (`ml-hiLatn`, `ml-en`, `ctx-refinement-select-edit` [4/4], `sq-typo`, `sq-generic`, `sq-dessert`, `sq-cuisine`, `sq-diet-allergen`, `chk-full-lifecycle` [8/8]) and **7/7 deterministic Playwright browser tests** (`1` skipped because `LIVE_GROQ=true` was not set).
- **Tier 2 Live Groq (`openai/gpt-oss-120b`):** Prior to `test-phase98-acceptance.ts`, Groq reported `x-ratelimit-remaining-requests: 1` (`rem-tok: 7918`).
  - The 1 available live request succeeded on Telugu (`ml-te`: `"రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు"`, `search_restaurants`, `1,247` tokens, `1,856 ms`).
  - Subsequent Tier 2 turns (`ml-teLatn`, `ml-hi`, `ml-ta`, `ml-kn`, `ml-ml`, `ctx-sweeter`, `ctx-not-restaurant`, `ctx-same-budget`, `sq-beverage`) hit Groq `429` (`GENIE_RATE_LIMITED`), failed fast cleanly (~200–380 ms for NLU failure), and are **honestly recorded as failed** below.

---

## 2. Scenario Results Table (`test-phase98-acceptance.ts`)

| ID | Category | Result | Turns | Inferences | Tokens | Total ms | Notes / Failure Reason |
|---|---|---|---:|---:|---:|---:|---|
| `ml-te` | Multilingual | **Pass** *(Run 1, 1 rem-req)* / Fail *(Run 2, 429)* | 1 | 1 | 1,247 | 1,856 | Run 1 passed with live Groq; Run 2 hit `GENIE_RATE_LIMITED` |
| `ml-teLatn` | Multilingual | **Fail** | 1 | 1 | 0 | 243–367 | `GENIE_RATE_LIMITED` (Groq quota exhausted) |
| `ml-hi` | Multilingual | **Fail** | 1 | 1 | 0 | 246–253 | `GENIE_RATE_LIMITED` (Groq quota exhausted) |
| `ml-hiLatn` | Multilingual | **Pass** (Tier 1) | 1 | 0 | 0 | 799–1,337 | `"Bhai kuch meetha dikhao 400 ke andar"` → `search_restaurants` |
| `ml-ta` | Multilingual | **Fail** | 1 | 1 | 0 | 220–350 | `GENIE_RATE_LIMITED` (Groq quota exhausted) |
| `ml-kn` | Multilingual | **Fail** | 1 | 1 | 0 | 196–265 | `GENIE_RATE_LIMITED` (Groq quota exhausted) |
| `ml-ml` | Multilingual | **Fail** | 1 | 1 | 0 | 213–288 | `GENIE_RATE_LIMITED` (Groq quota exhausted) |
| `ml-en` | Multilingual | **Pass** (Tier 1) | 1 | 0 | 0 | 750–812 | `"South Indian under 400"` → `search_restaurants` |
| `ctx-refinement-select-edit` | Context | **Pass** (Tier 1, 4/4) | 4 | 0 | 0 | 8,817–9,581 | `"Chinese under 400"` → `"For 800?"` → `"The second one"` → `"Make it two"` |
| `ctx-sweeter` | Context | **Fail** (Turn 2) | 2 | 1 | 0 | 1,236–1,314 | Turn 1 passed; Turn 2 (`"Something sweeter"`) hit `GENIE_RATE_LIMITED` |
| `ctx-not-restaurant` | Context | **Fail** (Turn 2) | 2 | 1 | 0 | 1,088–1,436 | Turn 1 passed; Turn 2 (`"Not that restaurant"`) hit `GENIE_RATE_LIMITED` |
| `ctx-same-budget` | Context | **Fail** (Turn 2) | 2 | 1 | 0 | 1,134–1,619 | Turn 1 passed; Turn 2 (`"Keep the same budget..."`) hit `GENIE_RATE_LIMITED` |
| `sq-typo` | Search Quality | **Pass** (Tier 1) | 1 | 0 | 0 | 702–774 | `"chiness fod under 400"` → `Chinese` |
| `sq-generic` | Search Quality | **Pass** (Tier 1) | 1 | 0 | 0 | 888–1,999 | `"I want something good"` → open search |
| `sq-dessert` | Search Quality | **Pass** (Tier 1) | 1 | 0 | 0 | 794–897 | `"Find me something sweet"` → `Desserts` |
| `sq-beverage` | Search Quality | **Fail** | 1 | 1 | 0 | 281–384 | `"Kuch thanda peena hai"` hit `GENIE_RATE_LIMITED` |
| `sq-cuisine` | Search Quality | **Pass** (Tier 1) | 1 | 0 | 0 | 730–824 | `"North Indian under 500"` → `North Indian` |
| `sq-diet-allergen` | Search Quality | **Pass** (Tier 1) | 1 | 0 | 0 | 674–738 | `"Spicy Jain food without dairy"` → `diet=jain`, `dairy` excluded |
| `chk-full-lifecycle` | Checkout | **Pass** (Tier 1, 8/8) | 7 | 0 | 0 | 12,130 | Search → Select → Reject modified approval (`"yes, but make it two"`) → Fresh preview 2 → Reject stale preview 1 → Explicit confirm → Block duplicate confirm → Track → Cancel |

---

## 3. Selected Complete Conversation Transcripts

### A. Live Multilingual Turn (`ml-te`, Run 1)
- **User:** `"రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు"`
- **Tools:** `search_restaurants` (1 inference, `1,247` tokens, `1,856 ms`, `error: null`)
- **Result:** Returned verified eligible Bengaluru vegetarian dishes from Neon.

### B. Multi-Turn Context Preservation (`ctx-refinement-select-edit`)
1. **User:** `"Chinese under 400"` → `search_restaurants` (`0` tokens, `0` inferences)
2. **User:** `"For 800?"` → `search_restaurants` (`max_total: 800`, `0` tokens)
3. **User:** `"The second one"` → `get_menu`, `set_order_constraints`, `add_to_cart`, `preview_order` (`0` tokens)
4. **User:** `"Make it two"` → `view_cart`, `update_cart`, `preview_order` (`quantity: 2`, `0` tokens)

### C. Full Checkout & Safety Lifecycle (`chk-full-lifecycle`)
1. **User:** `"South Indian under 600"` → `search_restaurants` (`Rava Upma (Regular) · ₹228 at Chaat Hub 1 (D0009)`)
2. **User:** `"the first one"` → `get_menu`, `set_order_constraints`, `add_to_cart`, `preview_order` (`preview1`)
3. **User:** `"yes, but make it two"` → `isPureApproval=false`; `view_cart`, `update_cart` (`quantity=2`), `preview_order` (`preview2`, `orders=0`)
   *(Note: In an earlier run with `"South Indian under 400"`, `update_cart` correctly rejected `2 × ₹228 = ₹456` with `BUDGET_EXCEEDED`.)*
4. **Stale Preview Replay (`previewVersion: preview1`):** Rejected with `PREVIEW_STALE` (`orders=0`).
5. **User:** `"yes, place the order"` → `place_order` (`order_placed`, `orders=1`).
6. **User:** `"yes, place the order"` (duplicate) → Rejected with `CONFIRMATION_REQUIRED` (`orders=1`).
7. **User:** `"where is my order?"` → `track_order` (`order_tracked`).
8. **User:** `"cancel my order"` → `cancel_order` (`"Your order is cancelled."`).

---

## 4. Frontend Browser Acceptance (`pnpm --filter @twiggy/web test:browser`)

- **7 passed, 1 skipped** (`LIVE_GROQ` unset):
  - Responsive layout (375, 768, 1024, 1440px) & authentication handoff: **Passed**
  - Cart editing, high-value (>₹2,000) two-stage confirmation, cancellation, and isolation: **Passed**
  - Error recovery & voice dictation UI: **Passed**
  - Mobile recommendations & safe Markdown rendering: **Passed**
  - Network profile (`history`, `cart`, `thread` GET coalescing, `0` extra GETs on New chat, no stuck `.loading`): **Passed**

---

## 5. Prioritized Defect & Limitation List

1. **P0 — Groq Free-Tier Quota Exhaustion:** `openai/gpt-oss-120b` (`8,000 TPM`, low daily RPD) exhausted during multi-phase testing, causing `GENIE_RATE_LIMITED` on 9 Tier 2 turns. Production deployment requires a paid Groq tier or secondary provider fallback (`sarvam-105b`).
2. **P1 — Live-Groq Browser E2E Skipped:** The `LIVE_GROQ=true` browser order test was skipped due to exhausted free-tier quota.
3. **P2 — Beverage Category Absence in Dataset:** Requests like `"Kuch thanda peena hai"` have no dedicated beverage category in the 120-restaurant dataset and rely on Tier 2 clarification.
