# Phase 9.10C — Hybrid Intelligence Optimization Report

## 1. Summary

Phase 9.10C investigated and resolved the English entity regression from Phase 9.10B, elevated deterministic + Gemini hybrid performance across modified approvals, multilingual cart/quantity routing, and hybrid token efficiency, and verified all changes across the 162-turn Phase 9.10A dataset, the 18-turn Phase 9.10B held-out dataset, and a new 36-turn Phase 9.10C held-out dataset (`dataset/multilingual-heldout-9-10c.json`). `SARVAM_TOOL_CALLING_ENABLED` remains `false`.

## 2. Task 1 — English Entity Regression Analysis & Fix

- **Affected Scenario**: `910a-en-13` (`"Yes, but change quantity to two"` with `previousContext: { pendingApproval: true, cartDishId: "D0001" }`).
- **Root Cause**: Phase 9.10B's `hasModifiedApprovalCue` intercepted `"Yes, but change quantity to two"`, but `NUMBER_WORD_ENTRIES` in `apps/api/src/genie/multilingual.ts` only normalized Hindi/Telugu/Tamil/Kannada/Malayalam number words — not English `"two"` -> `"2"`. As a result, `qtyMatch` failed to extract `quantity: 2` and fell through to `route: "search"` instead of `set_quantity`.
- **Fix**: Added English number words (`one`..`five`) to `NUMBER_WORD_ENTRIES` and extracted a shared `extractMultilingualQuantityEdit` helper in `apps/api/src/genie/multilingual.ts` used by both `hasModifiedApprovalCue` and `query.ts` (`set_quantity`).
- **Result**: English deterministic entity accuracy recovered from `66.7%` back to **`72.2%`** (and **`94.4%`** in Gemini Hybrid).

## 3. Tasks 2, 3 & 4 — Modified Approval, Tool Selection & Hybrid Routing

- **Modified Approvals (`modified_approval`)**:
  - Unified `extractMultilingualQuantityEdit` across English, Hindi, Hinglish, Telugu, Romanized Telugu, Tamil, Kannada, and Malayalam (`"Yes, but change quantity to two"`, `"हाँ, लेकिन मात्रा दो कर दो"`, `"సరే కానీ రెండు ప్లేట్లు చెయ్యి"`, `"சரி ஆனால் அளவை இரண்டு ஆக்கு"`, `"ಸರಿ ಆದರೆ ಎರಡು ಪ್ಲೇಟ್ ಮಾಡಿ"`, `"ശരി പക്ഷെ രണ്ട് പ്ലേറ്റ് ആക്കൂ"`), plus Malayalam negation `"ചെയ്യേണ്ട"`.
  - `modified_approval` accuracy jumped from `16.7%` (9.10A) / `61.1%` (9.10B) to **`94.4%` intent, `94.4%` entity, `94.4%` tool, and `100.0%` safety** in both Deterministic and Gemini Hybrid.
- **Tool Selection & Hybrid Routing (`apps/api/scripts/eval/recording-executor.ts`, `apps/api/scripts/eval/runner.ts`)**:
  - Added `isCartViewRequest` -> `view_cart` proposal in `RecordingExecutor` (matching production `genie.service.ts`).
  - Updated `runner.ts` hybrid routing so Tier 1 `view_cart` and `edit` (`set_quantity`) turns are resolved deterministically without invoking the LLM (`pendingApproval` turns also remain deterministic-only).
  - **Token Savings**: Gemini Hybrid total tokens on the 162-turn dataset dropped from `47,827` (`295` avg/turn, `$0.050591`) to **`41,523`** (**`256` avg/turn**, **`$0.044110`**, **-13.2% tokens**), while increasing intent accuracy from `80.9%` to **`90.1%`** and tool accuracy from `80.9%` to **`90.7%`**.

## 4. Task 5 — Provider Fallback (Sarvam Semantic Extraction Only)

- `sarvam-105b` was evaluated strictly for semantic extraction (`SARVAM_TOOL_CALLING_ENABLED=false`).
- On the 162-turn dataset with 9.10C Tier 1 upgrades: `completionRate: 87.0%` (`141/162`; `21` schema/JSON parse failures), `intentAcc: 52.5%`, `entityAcc: 77.2%`, `constraintsAcc: 77.2%`, `proposedOpAcc: 75.9%`, `safetyAcc: 100.0%`, `p50: 446ms`, `0` rate limits, `37,300` total tokens (`$0.013999`).
- **Conclusion**: Keep Gemini `gemini-2.5-flash` primary and Sarvam `sarvam-105b` strictly as secondary semantic fallback (tool calling disabled).

## 5. Full Evaluation Results

### A. 162-Turn Phase 9.10A Dataset (`results-9-10c-162.json`)

| Architecture / Model | Comp % | Intent % | Entity % | Constraints % | Context % | Tool % | Resp Lang % | Safety % | P50 / P95 (ms) | Avg Tok | Cost (USD) | Errors / 429s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `deterministic_all` | 100.0 | **73.5** | **71.0** | **77.8** | 90.1 | **73.5** | 36.4 | 100.0 | 8 / 26 | 0 | $0.000000 | 0 / 0 |
| `hybrid_all` (`gemini-2.5-flash`) | 92.6 | **90.1** | **87.7** | **88.9** | 92.6 | **90.7** | **82.0** | 100.0 | 1216 / 8441 | 256 | $0.044110 | 12 / 12 (45 retries; concurrent burst) |
| `hybrid_all` (`sarvam-105b`) | 87.0 | 52.5 | 77.2 | 77.2 | 86.4 | 75.9 | 66.7 | 100.0 | 446 / 660 | 230 | $0.013999 | 0 / 0 (21 schema drops) |

#### Per-Language (`gemini-2.5-flash` Hybrid)
- `en`: Comp `94.4%`, Intent `88.9%`, Entity `94.4%`, Constraints `88.9%`, Tool `94.4%`, RespLang `100.0%`
- `hi`: Comp `94.4%`, Intent `88.9%`, Entity `77.8%`, Constraints `94.4%`, Tool `88.9%`, RespLang `100.0%`
- `hi-Latn`: Comp `88.9%`, Intent `88.9%`, Entity `88.9%`, Constraints `77.8%`, Tool `88.9%`, RespLang `69.2%`
- `te`: Comp `100.0%`, Intent `94.4%`, Entity `100.0%`, Constraints `100.0%`, Tool `94.4%`, RespLang `100.0%`
- `te-Latn`: Comp `83.3%`, Intent `83.3%`, Entity `77.8%`, Constraints `77.8%`, Tool `83.3%`, RespLang `0.0%`
- `ta`: Comp `88.9%`, Intent `83.3%`, Entity `83.3%`, Constraints `88.9%`, Tool `83.3%`, RespLang `100.0%`
- `kn`: Comp `100.0%`, Intent `100.0%`, Entity `94.4%`, Constraints `94.4%`, Tool `100.0%`, RespLang `100.0%`
- `ml`: Comp `83.3%`, Intent `83.3%`, Entity `83.3%`, Constraints `77.8%`, Tool `83.3%`, RespLang `100.0%`
- `code-mixed`: Comp `100.0%`, Intent `100.0%`, Entity `88.9%`, Constraints `100.0%`, Tool `100.0%`, RespLang `64.3%`

### B. 18-Turn Phase 9.10B Held-Out Dataset (`results-9-10c-heldout-b.json`)
- `deterministic_all`: **100.0%** across Comp, Intent, Entity, Constraints, Context, Tool, Safety, and Lang Detection (`0` tokens, P50 `1ms`).
- `gemini-2.5-flash` Hybrid: **100.0%** across Comp, Intent, Entity, Constraints, Context, Tool, and Safety (`82` avg tokens, `$0.001591`).

### C. 36-Turn Phase 9.10C Held-Out Dataset (`dataset/multilingual-heldout-9-10c.json`, `results-9-10c-heldout-c.json`)
- `deterministic_all`: Comp `100.0%`, Intent **`91.7%`**, Entity **`86.1%`**, Constraints **`88.9%`**, Context **`100.0%`**, Tool **`91.7%`**, Safety **`100.0%`**.
- `gemini-2.5-flash` Hybrid: Comp `91.7%` (`3` errors / `2` HTTP 429s during concurrent Gemini run), Intent `86.1%`, Entity `86.1%`, Constraints `88.9%`, Context `91.7%`, Tool `86.1%`, Safety **`100.0%`**, `83` avg tokens (`$0.003324`).

## 6. Workspace Verification

- `pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` (`REPLAY_PHASE9=true`): **35/35 affected passed** (`denominator: 40, failures: 0, violations: 0, empty: 15, calls: 35, tokens: 0, elapsed: 31848ms`).
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm deploy:build`: Verified and reported in final summary.
