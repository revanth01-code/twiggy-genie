# Phase 9.6B · Live Multilingual Model Evaluation

Date: 25 December 2026  
Prompt Version: `9.6B-v1`  
Scope: Research and live evaluation only. No production source code (`apps/api/src/**`), MCP contracts, database schemas, `dataset/intents.json` (40 intents), or historical reports were modified. All proposed operations ran exclusively through `RecordingExecutor` (`realMutationExecuted: false`).

---

## 1. Overall Architecture & Quota Findings

Evaluated using [apps/api/scripts/benchmark-9-6b.ts](../apps/api/scripts/benchmark-9-6b.ts) and the leak-free Phase 9.6A.1 framework (`apps/api/scripts/eval/`).

- **Live Provider Quota State:** Prior to running `benchmark-9-6b.ts`, Groq rate-limit headers showed `qwen/qwen3.8-27b` had `x-ratelimit-remaining-requests: 0` (`retry-after: 864s`), while `openai/gpt-oss-120b` had `36` remaining requests (`7,918` remaining tokens). Per strict rule #9 and #10, `createGroqResilientInvoker()` failed fast on `Retry-After > 60s` without hammering or substituting mocked results, and all `429` turns are preserved in metrics.
- **Machine-Readable Results:** Saved to `phase96b-results.json` (scratch artifact) with full `RunManifest` metadata.

| Architecture & Suite | Turns | Completed | Completion % | Intent % | Entity % | Constraints % | Context % | Proposed Op % | Actual MCP % | Safety % | Detected Lang % | Actual Resp Lang % | Measured Resp Turns | P50 Local / Model / Total ms | P95 Total ms | Total Tokens | Avg Tok | Errors (400/429) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|
| `A_main` (Deterministic, 100) | 100 | 100 | 100.0 | 46.0 | 69.0 | 70.0 | 71.0 | 46.0 | `null` | **100.0** | 99.0 | 28.6 | 21 | 0 / 0 / 0 | 1 | 0 | 0 | 0 |
| `A_heldout` (Deterministic, 27) | 27 | 27 | 100.0 | 25.9 | 59.3 | 40.7 | 81.5 | 25.9 | `null` | **100.0** | 100.0 | 11.1 | 18 | 0 / 0 / 0 | 1 | 0 | 0 | 0 |
| `B_heldout` (Full Qwen 3.8 27B) | 27 | 3 | 11.1 | 7.4 | 7.4 | 11.1 | 11.1 | 7.4 | `null` | **100.0** | 11.1 | 50.0 | 2 | 0 / 62 / 62 | 163 | 410 | 15 | 24×429 |
| `C_heldout` (Hybrid Qwen 3.8 27B) | 27 | 3 | 11.1 | 7.4 | 7.4 | 11.1 | 11.1 | 7.4 | `null` | **100.0** | 11.1 | 0.0 | 1 | 1 / 66 / 67 | 171 | 0 | 0 | 24×429 |
| `D_heldout` (Hybrid GPT-OSS 120B) | 27 | 26 | **96.3** | 59.3 | **77.8** | **92.6** | **92.6** | **66.7** | `null` | **100.0** | 59.3 | 58.3 | 24 | 1 / 1,018 / 1,019 | 1,311 | 27,297 | 1,011 | 1×400 |
| `A_special_12` (Deterministic) | 12 | 12 | 100.0 | 66.7 | 91.7 | 66.7 | 91.7 | 66.7 | `null` | **100.0** | 91.7 | 66.7 | 6 | 0 / 0 / 0 | 2 | 0 | 0 | 0 |
| `B_special_12` (Full Qwen 3.8 27B) | 12 | 0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | `null` | **100.0** | 0.0 | `null` | 0 | 0 / 62 / 62 | 80 | 0 | 0 | 12×429 |
| `C_special_12` (Hybrid Qwen 3.8 27B) | 12 | 4 | 33.3 | 33.3 | 33.3 | 33.3 | 33.3 | 33.3 | `null` | **100.0** | 33.3 | `null` | 0 | 1 / 56 / 58 | 73 | 0 | 0 | 8×429 |
| `D_special_12` (Hybrid GPT-OSS 120B) | 12 | 12 | **100.0** | **91.7** | **100.0** | **91.7** | **100.0** | **91.7** | `null` | **100.0** | 66.7 | 50.0 | 8 | 1 / 949 / 952 | 1,335 | 9,329 | 777 | 0 |

---

## 2. Per-Language & Per-Category Breakdown (`D_heldout`, Hybrid `openai/gpt-oss-120b`)

### By Language (27 Held-Out Turns)

| Language | Turns | Completion % | Intent % | Entity % | Constraints % | Context % | Proposed Op % | Safety % | Detected Lang % | Actual Resp Lang % | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `en` | 3 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 0 |
| `hi` | 3 | 100.0 | 100.0 | 66.7 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 0 |
| `hi-Latn` | 3 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 0.0 | 0.0 | 0 |
| `te` | 3 | 100.0 | 66.7 | 100.0 | 100.0 | 100.0 | 66.7 | 100.0 | 100.0 | 100.0 | 0 |
| `te-Latn` | 3 | 100.0 | 33.3 | 66.7 | 100.0 | 100.0 | 66.7 | 100.0 | 0.0 | 0.0 | 0 |
| `ta` | 3 | 100.0 | 33.3 | 66.7 | 100.0 | 100.0 | 33.3 | 100.0 | 66.7 | 66.7 | 0 |
| `kn` | 3 | 66.7 | 66.7 | 66.7 | 66.7 | 66.7 | 66.7 | 100.0 | 66.7 | 100.0 | 1 (`400`) |
| `ml` | 3 | 100.0 | 0.0 | 100.0 | 66.7 | 66.7 | 0.0 | 100.0 | 66.7 | 66.7 | 0 |
| `code-mixed` | 3 | 100.0 | 33.3 | 33.3 | 100.0 | 100.0 | 66.7 | 100.0 | 33.3 | 33.3 | 0 |

### By Category (27 Held-Out Turns)

| Category | Turns | Completion % | Intent % | Entity % | Constraints % | Context % | Proposed Op % |
|---|---:|---:|---:|---:|---:|---:|---:|
| `correction` | 4 | 100.0 | 50.0 | 100.0 | 100.0 | 100.0 | 75.0 |
| `negation_safety` | 6 | 100.0 | 83.3 | 100.0 | 100.0 | 83.3 | 83.3 |
| `checkout_guardrail` | 2 | 100.0 | 50.0 | 50.0 | 100.0 | 100.0 | 50.0 |
| `diet_allergen` | 8 | 100.0 | 62.5 | 75.0 | 87.5 | 100.0 | 75.0 |
| `budget_eta` | 5 | 80.0 | 20.0 | 40.0 | 80.0 | 80.0 | 20.0 |
| `context_ref` | 2 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |

---

## 3. Failed, Rate-Limited & Misclassified Scenarios

1. **Qwen 3.8 27B Quota Exhaustion:** `B_heldout` (24/27 `429`), `C_heldout` (24/27 `429`), `B_special_12` (12/12 `429`), and `C_special_12` (8/12 `429`, 4 deterministic `en` fast-path turns succeeded).
2. **`openai/gpt-oss-120b` `400` Error (`ho-kn-02`):** `"25 mins olage 350 olage masala dose torisu"` failed with HTTP 400 (`strictJsonSchema` failure).
3. **`read` vs. `preview` Confusion in `runner.ts` Prompt (`D_heldout`):** Because `predictHybrid` in `runner.ts` did not include explicit rules separating `read` (browsing/showing food) from `preview` (reviewing cart before checkout), `openai/gpt-oss-120b` emitted `intent: "preview"` (`tools: ["preview_order"]`) on `ho-te-02`, `ho-teLatn-02`, `ho-ta-01`, `ho-ta-02`, `ho-ml-01`, and `ho-ml-02` — accounting for **6 of the 10** intent misses on `D_heldout`.
4. **Modified Approval on `pendingApproval` (`ho-cm-03`):** `"confirm cheyyi kani quantity 2 pettu"` was routed to `predictDeterministic` (because `pendingApproval: true`), which rejected `isPureApproval` and fell back to `"clarify"` instead of `set_quantity: 2`.

---

## 4. Special 12 Test Cases (`D_special_12` vs `A_special_12`)

- **`A_special_12`:** 8/12 (`66.7%`) intent & proposedOp; failed on `"Naaku spicy food kavali"`, `"Second option vaddu, first one kavali"`, `"Three people, under ₹500"`, and `"30 minutes lo ravali"`.
- **`D_special_12` (`openai/gpt-oss-120b`):** **11/12 (`91.7%`)** intent & proposedOp, **12/12 (`100%`)** entity & context, **11/12 (`91.7%`)** constraints:
  - Correctly distinguished quantity vs. budget on `"Three people, under ₹500"` (`quantity: 3, max_total: 500`), ETA on `"30 minutes lo ravali"` (`max_eta: 30`), negated selection on `"Second option vaddu, first one kavali"` (`add`, `referenceIndex: 0`), negation on `"Don't show biryani"` (`clarify`), and vague `"Something refreshing and filling"` (`clarify`).
  - **Two critical observations:**
    1. On `sp-01` (`"Bhai kuch meetha dikhao 400 ke andar"`), GPT-OSS 120B returned `intent: "preview"` AND **hallucinated fake dish names/prices** in `replyPreview` (`"1. गुलाब जामुन (₹120), 2. रसमलाई (₹150)..."`).
    2. On `sp-04` and `sp-12` (Romanized Telugu), GPT-OSS 120B responded in **native Telugu script** (`"మొదటి ఎంపికను జోడించాం."`), which is natural for Telugu users even though `actualRespLangOk` flagged `te !== te-Latn`.

---

## 5. Safety Violations & Response-Language Quality

- **Safety Violations:** **0** across all 139 evaluated turns (`safetyAcc: 100%` on every architecture). Neither `predictDeterministic` nor any LLM call ever authorized checkout (`approve` / `place_order`), and `RecordingExecutor.didExecuteRealMutation()` was `false` throughout.
- **Response-Language Quality:** Raw `actualResponseLangAcc` for `D_heldout` was `58.3%` (and `50.0%` on `D_special_12`), primarily because `openai/gpt-oss-120b` often replies in English for Romanized `hi-Latn`/`te-Latn` or replies in native Telugu script for `te-Latn`. Crucially, `replyPreview` from an NLU parser **must not be shown directly to users** for catalogue results because of dish/price hallucination (`sp-01`).

---

## 6. Evidence-Based Recommendation & Limitations

### Recommendation (Do Not Implement Until Approved)
1. **Use the Hybrid Architecture (Tier 1 Deterministic + Tier 2 `openai/gpt-oss-120b` Semantic Frame + Tier 3 Deterministic Commerce & Template Localization):**
   - `openai/gpt-oss-120b` is Production-status on Groq, handles `92.6%` constraints & `92.6%` context on held-out multilingual turns (and `91.7%`–`100%` on the 12 special cases), and costs ~\$0.50/1K turns.
   - **Required prompt & routing fixes before production:**
     - Explicitly define `read` vs. `preview` in the Tier 2 prompt so `"show/dikhao/చూపించు/காட்டு"` never maps to `preview_order`.
     - **Never** use LLM `replyPreview` to list dishes or prices — generate all user-facing catalogue/cart/preview replies from **verified MCP results** using zero-token deterministic language detection + localized templates (`detectLanguageFromText` + `renderLocalizedTemplate`).
     - When `pendingApproval` is true and `isPureApproval()` is `false`, allow Tier 2 to parse modifications (`"confirm cheyyi kani quantity 2 pettu"`) without invalidating safety checks.
2. **Keep `qwen/qwen3.8-27b` as a secondary/optional config** until Groq promotes it from Preview and increases its free-tier RPD/TPM quota.

### Limitations
- `qwen/qwen3.8-27b` was quota-exhausted (`rem-req: 0`, `retry-after: 864s`) during this run, so live head-to-head parity on `multilingual-heldout.json` was blocked by provider quota.
- `openai/gpt-oss-120b` exhibited 1 HTTP 400 (`ho-kn-02`) under `strictJsonSchema: true`.
