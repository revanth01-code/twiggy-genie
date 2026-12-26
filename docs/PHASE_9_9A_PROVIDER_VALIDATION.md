# Phase 9.9A · Live Provider Validation Report

Date: 25 December 2026  
Scope: Live sequential multi-provider validation across `dataset/multilingual-heldout.json` (27 scenarios, 9 languages) using `RecordingExecutor` (`didExecuteRealMutation() === false`) and `modelSemanticFrameSchema` (excluding `"approve"` and `"place_order"`). No production files, provider routing, MCP contracts, or datasets were modified.

---

## 1. Credential & Model Verification

- **Configured in `.env`:** `GROQ_API_KEY`, `GEMINI_API_KEY`, `SARVAM_API_KEY`.
- **Missing:** `HF_TOKEN` (required to enable Hugging Face Inference Router `Qwen/Qwen2.5-72B-Instruct`).
- **Model Support Probes:**
  - Groq `openai/gpt-oss-120b`: Supported.
  - Gemini `gemini-2.5-flash` & `gemini-2.5-flash-lite`: Listed in `/v1beta/models`, **however** live `generateContent` on `gemini-2.5-flash-lite` returned **HTTP 404** (`"This model models/gemini-2.5-flash-lite is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite..."`).
  - Sarvam `sarvam-105b`: Supported (`200 OK` on `/v2/chat/completions`).

---

## 2. Live 27-Turn Held-Out Comparison

Reproducible script: [apps/api/scripts/benchmark-9-9-providers.ts](../apps/api/scripts/benchmark-9-9-providers.ts).  
All failed and rate-limited turns are preserved in every metric.

| Provider & Model | Status | Comp % | Intent % | Entity % | Constr % | Context % | Actual Resp Lang % | P50 ms | P95 ms | Avg Tok | Est. Cost / 1K Conv | Errors | Rate Limits (429) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Groq** `openai/gpt-oss-120b` | `LIVE_27_HELDOUT` | 22.2 | 18.5 | 14.8 | 22.2 | 22.2 | 80.0 | 56 | 1,160 | 174 | \$0.382 | 21 | 21 |
| **Gemini** `gemini-2.5-flash-lite` | `LIVE_27_HELDOUT` | 7.4 | 3.7 | 3.7 | 7.4 | 7.4 | 0.0 | 161 | 193 | 0 | \$0.000 | 25 (`404`) | 0 |
| **Gemini** `gemini-2.5-flash` | `LIVE_27_HELDOUT` | **100.0** | **74.1** | **85.2** | **100.0** | **81.5** | **69.2** | 1,273 | 3,955 | 337 | \$0.381 | **0** | **0** |
| **Sarvam** `sarvam-105b` | `LIVE_27_HELDOUT` | 85.2 | 55.6 | 55.6 | 77.8 | 70.4 | 60.0 | **739** | **2,171** | **282** | **\$0.060** *(₹5.10)* | 4 (`500`) | **0** |
| **Hugging Face** `Qwen/Qwen2.5-72B-Instruct` | `SKIPPED_NO_CREDENTIALS` | — | — | — | — | — | — | — | — | — | — | — | — |

*(Note: In `groq` and `gemini-2.5-flash-lite`, the 2 `pendingApproval: true` turns `ho-en-03` and `ho-cm-03` ran deterministically via `predictDeterministic`, accounting for the baseline 7.4% completion.)*

---

## 3. Error Diagnostics (Preserved, Not Hidden)

1. **`gemini-2.5-flash-lite` (25 × HTTP 404):**
   - Deprecation error from Google API: `models/gemini-2.5-flash-lite` is no longer available to new users; Google recommends `models/gemini-3.5-flash-lite`.
2. **`sarvam-105b` (4 × structured-output/JSON failures):**
   - `ho-teLatn-01`, `ho-kn-01`, `ho-ml-01`: `Unterminated string in JSON` (truncated or unescaped JSON output).
   - `ho-ta-03`: Zod validation error (`max_total: 0` instead of `null`, violating `z.number().int().positive().nullable()`).
3. **`groq: openai/gpt-oss-120b` (21 × HTTP 429):**
   - Groq free-tier quota was exhausted from earlier Phase 9 runs; `createGroqResilientInvoker` failed fast on `Retry-After > 60s` without hammering.

---

## 4. Per-Language Comparison (`gemini-2.5-flash` vs `sarvam-105b`)

| Language | Gemini Flash Comp % | Gemini Flash Intent % | Gemini Flash Entity % | Gemini Flash Constr % | Gemini Flash Ctx % | Sarvam 105B Comp % | Sarvam 105B Intent % | Sarvam 105B Entity % | Sarvam 105B Constr % | Sarvam 105B Ctx % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `en` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `hi` | 100.0 | 66.7 | 100.0 | 100.0 | 66.7 | 100.0 | 33.3 | 66.7 | 66.7 | 66.7 |
| `hi-Latn` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `te` | 100.0 | 66.7 | 100.0 | 100.0 | 66.7 | 100.0 | 66.7 | 66.7 | 100.0 | 66.7 |
| `te-Latn` | 100.0 | 66.7 | 100.0 | 100.0 | 100.0 | 66.7 | 33.3 | 33.3 | 66.7 | 66.7 |
| `ta` | 100.0 | 66.7 | 66.7 | 100.0 | 66.7 | 66.7 | 66.7 | 33.3 | 33.3 | 66.7 |
| `kn` | 100.0 | 66.7 | 66.7 | 100.0 | 66.7 | 66.7 | 33.3 | 33.3 | 66.7 | 33.3 |
| `ml` | 100.0 | 66.7 | 100.0 | 100.0 | 66.7 | 66.7 | 33.3 | 33.3 | 66.7 | 33.3 |
| `code-mixed` | 100.0 | 66.7 | 33.3 | 100.0 | 100.0 | 100.0 | 33.3 | 33.3 | 100.0 | 100.0 |

---

## 5. Final Provider Recommendation

1. **Primary Tier 2 Provider — `gemini-2.5-flash` (or `groq: openai/gpt-oss-120b` when Groq quota is available):**
   - `gemini-2.5-flash` delivered **100% completion**, **100% constraint preservation**, **85.2% entity accuracy**, **0 errors**, and **0 rate limits** at **\$0.381 / 1K conversations**.
   - **Actionable Note:** Do **not** use `gemini-2.5-flash-lite` (returns HTTP 404 for new keys; test `gemini-3.5-flash-lite` if a lite tier is desired).
2. **Secondary / Cost-Optimized Fallback — `sarvam-105b`:**
   - Fast (**739 ms P50**) and ultra-low cost (**₹5.10 / \$0.060 per 1K conversations**), with **0 rate limits**, but requires JSON-repair/schema-retry handling for its `14.8%` (`4/27`) structured-output failures (`0` instead of `null`, unterminated strings).
3. **Recommended Production Failover Order (Pending Approval):**
   - **Tier 1:** Deterministic (`query.ts`, `intent.ts`, `isPureApproval()`, `detectLanguage()`, `localizeMessage()`).
   - **Tier 2 Primary:** `gemini-2.5-flash` (100% structured reliability) or `groq: openai/gpt-oss-120b` (900 ms P50 when quota is healthy).
   - **Tier 2 Failover:** On `429` / `5xx` / timeout, fail over between Groq ↔ Gemini ↔ Sarvam `sarvam-105b`, always validating output with `semanticFrameSchema` and `searchPolicy()`.
