# Phase 9.4 · Benchmark Validation and Provider Resilience

Date: 25 December 2026  
Scope: Research and validation only. No production files (`apps/api/src/**`, `apps/web/**`, `packages/shared/**`), MCP contracts, database schemas, `docs/PHASE_9_3_BENCHMARK.md`, or `dataset/intents.json` were modified.

---

## 1. Audit of Phase 9.3 Measurements & Selection Bias

### Why 90 Scenarios (100 Turns) Yielded 27 Evaluated Turns
In [apps/api/scripts/benchmark-multilingual.ts](../apps/api/scripts/benchmark-multilingual.ts), `--subset=stratified` filtered [dataset/multilingual-intents.json](../dataset/multilingual-intents.json) to scenarios ending in `-01`, `-04`, or `-07` to stay within Groq's free-tier daily request limit (100 RPD).

- **Executed (27 scenarios, 27 turns):** `en-01, en-04, en-07, hi-01, hi-04, hi-07, hiLatn-01, hiLatn-04, hiLatn-07, te-01, te-04, te-07, teLatn-01, teLatn-04, teLatn-07, ta-01, ta-04, ta-07, kn-01, kn-04, kn-07, ml-01, ml-04, ml-07, cm-01, cm-04, cm-07`.
- **Skipped (63 scenarios, 73 turns):** All `-02` (`diet_allergen`), `-03` (`typo_translit` except `en-01`), `-05` (`context_ref` quantity edits), `-06` (`ambiguous`), `-08` (`lifecycle`), `-09` (`discovery`), and `-10` (`multi_turn`, 2 turns each).

### Input Parity & Scoring Discrepancies Found in Phase 9.3
1. **Identical inputs:** All Phase 9.3 subset runs received the same 27 turns.
2. **Tool scoring asymmetry:** `B_full` scored raw LLM-generated `selectedTools` without enumerating exact MCP tool names in the prompt (`14.8%`), whereas `C_hybrid` used deterministic `deriveToolsFromIntent()`.
3. **Output token truncation on `gpt-oss-120b`:** Phase 9.3 set `maxOutputTokens: 384`, which truncated `openai/gpt-oss-120b`'s reasoning/output tokens and caused **15 HTTP 400 errors** (distorting its accuracy down to `14.8%`).
4. **Selection bias in the 18-turn `C_hybrid_qwen3_8_27b` slice:** The 9 rate-limited turns (`teLatn-04, teLatn-07, ta-04, ta-07, kn-04, ml-01, ml-04, cm-01, cm-04`) occurred in the second half of the run after the 8,000 TPM window saturated. Excluding them biased the 18-turn slice toward `en`, `hi`, `hi-Latn`, and `te` (100% of those 12 turns) while dropping 60% of the harder Dravidian/code-mixed `context_ref` and `checkout_confirm` turns.

---

## 2. Fair Comparison (Identical Inputs, Prompts & Resilience)

Reproducible runner: [apps/api/scripts/benchmark-validate-9-4.ts](../apps/api/scripts/benchmark-validate-9-4.ts).  
Fixes applied for fairness:
- Identical system prompt (listing exact MCP tool names) and `maxOutputTokens: 1024` across B, C, and D.
- Bounded retry/backoff (`maxRetries: 3`, exponential backoff with full jitter, `Retry-After` header parsing, `25,000 ms` per-attempt timeout) for read-only NLU calls.
- **No silent exclusions:** All metrics are reported over all 27 turns (and all 100 turns for A).

| Configuration | Turns | Completed | Completion % | Intent % | Entity % | Constraints % | Context % | Tool % | Resp Lang % | P50 ms | P95 ms | Avg Tok | Rate Limits (429) | Retries | Final Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `A_existing_nlp_all_100` | 100 | 100 | 100.0 | 46.0 | 69.0 | 70.0 | 71.0 | 52.0 | 13.0 | 1 | 6 | 0 | 0 | 0 | 0 |
| `A_existing_nlp_subset_27` | 27 | 27 | 100.0 | 22.2 | 96.3 | 77.8 | 40.7 | 22.2 | 11.1 | 1 | 18 | 0 | 0 | 0 | 0 |
| `B_full_gpt_oss_120b` | 27 | 27 | **100.0** | **100.0** | **100.0** | 92.6 | **100.0** | **96.3** | 88.9 | **907** | **1,201** | 1,378 | **0** | **0** | **0** |
| `C_full_qwen3_8_27b` | 27 | 27 | **100.0** | 96.3 | **100.0** | **96.3** | **100.0** | **96.3** | 96.3 | 6,575 | 6,884 | 578 | 17 | 17 | **0** |
| `D_hybrid_qwen3_8_27b` | 27 | 27 | **100.0** | 96.3 | **100.0** | **96.3** | **100.0** | **96.3** | **100.0** | 6,485 | 6,941 | **512** | 16 | 16 | **0** |
| `Probe_concurrency3_qwen` | 6 | 4 | **66.7** | 66.7 *(100% comp)* | 66.7 | 50.0 | 66.7 | 66.7 | 50.0 | 18,852 | 66,359 | 382 | 6 | 15 | 2 (`429`) |

*Key correction from Phase 9.3:* Raising `maxOutputTokens` from 384 to 1024 eliminated all 15 HTTP 400 errors on `openai/gpt-oss-120b`, raising its completion rate to **100%** and intent accuracy to **100%**, with **0 rate limits** because its Groq token bucket had higher headroom than `qwen/qwen3.8-27b` during this run.

---

## 3. Provider Resilience & Concurrency Findings

- **Exponential Backoff + `Retry-After`:** In sequential runs C and D, Qwen hit `17` and `16` transient `429` responses. Parsing Groq's `Retry-After: 6` (6,000 ms) header with bounded `maxRetries: 3` achieved **100% recovery (0 final errors)**, at the cost of raising P50 latency from ~480 ms (Phase 9.3 unthrottled) to ~6,500 ms.
- **Concurrent Requests (`concurrency=3`):** Running 3 parallel conversations on `qwen/qwen3.8-27b` triggered `Retry-After: 30`+ (capped at `30,000 ms` per wait). **4/6 (66.7%)** completed after 15 total retries; **2/6 (`kn-01`, `ml-01`)** exhausted `maxRetries: 3` and returned graceful `GENIE_RATE_LIMITED` user messages without mutating cart/order state.
- **Idempotency Rule:** Retries were strictly restricted to **read-only NLU semantic extraction**. Side-effecting MCP tools (`add_to_cart`, `update_cart`, `place_order`, `cancel_order`) must **never** be automatically retried unless explicit idempotency keys/reconciliation are verified.

---

## 4. Token, Latency & Cost Analysis

Using published Groq API pricing (`openai/gpt-oss-120b`: \$0.33/1M input, \$0.71/1M output; `qwen/qwen3.8-27b`: \$0.80/1M input, \$4.00/1M output; free tier actual billed cost = \$0.00):

| Configuration | Input Tokens | Output Tokens | Total Tokens | Avg Tokens / Turn | Est. Paid Cost / 1,000 Turns |
|---|---:|---:|---:|---:|---:|
| `A_existing_nlp` | 0 | 0 | 0 | 0 | \$0.00 |
| `B_full_gpt_oss_120b` | 24,630 | 12,574 | 37,204 | 1,378 | **\$0.63** |
| `C_full_qwen3_8_27b` | 12,423 | 3,192 | 15,615 | 578 | **\$0.84** |
| `D_hybrid_qwen3_8_27b` | 11,120 | 2,700 | 13,820 | **512** | **\$0.73** *(lower with English traffic)* |

- `gpt-oss-120b` used **2.4× more tokens** than `qwen/qwen3.8-27b` (1,378 vs. 578) due to internal reasoning output, yet is **25% cheaper** per 1,000 turns on Groq paid tiers (\$0.63 vs. \$0.84) and had **0 rate limits** in this run.

---

## 5. Language & Category Evaluation

### Per-Language Results (27-Turn Subset: `D_hybrid_qwen3_8_27b` vs `B_full_gpt_oss_120b`)

| Language | Hybrid Intent % | Hybrid Entity % | Hybrid Constr % | Hybrid Ctx % | Hybrid Resp Lang % | GPT-OSS-120B Intent % | GPT-OSS-120B Constr % | GPT-OSS-120B Resp Lang % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `en` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `hi` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `hi-Latn` | 66.7 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 66.7 | 66.7 |
| `te` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `te-Latn` | 100.0 | 100.0 | 66.7 | 100.0 | 100.0 | 100.0 | 66.7 | 66.7 |
| `ta` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `kn` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `ml` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| `code-mixed` | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 66.7 |

### Per-Category Summary
- **Architecture A (all 100 turns):** Excels at `en` (100%) and `diet_allergen`/`discovery` English-like turns (88.9% intent), but collapses on non-English `context_ref` (22.2%), `checkout_confirm` (22.2%), `ambiguous` (22.2%), and `lifecycle` (11.1%).
- **Architectures B, C, D (27-turn subset):** Achieved **100%** on `context_ref` (9/9), `checkout_confirm` (8/8), `typo_translit` (1/1), `discovery` (1/1), and `ambiguous` (1/1). The only misses were in `budget_eta` (85.7% on C/D, 71.4% constraints on B).

---

## 6. Provider-Independent Fallback Architecture

1. **Tier 1 (Always-On Deterministic Fast-Path):** Keep `query.ts`, `intent.ts`, and an expanded `isPureApproval()` allowlist (with explicit Telugu, Tamil, Kannada, Malayalam, and Romanized approvals) running locally at 0 tokens and <10 ms.
2. **Tier 2 (Resilient Compact Semantic Frame):** Route non-deterministic / non-English turns through a `callWithResilience()` wrapper (`maxRetries: 3`, `Retry-After` + jittered exponential backoff, `25s` timeout, max concurrency cap) to extract a strict Zod `SemanticFrame`.
3. **Tier 3 (Graceful Provider-Outage Fallback):** If the LLM provider is disabled, unconfigured, or exhausts retries (`429`/`5xx`/timeout):
   - Preserve all `GenieConversation` and `GenieMessage` state (no partial/corrupted writes).
   - Never fabricate dishes, prices, or ETAs; never bypass `searchPolicy()`, `tighten()`, or `handlePendingApproval()`.
   - Return a safe, localized/clear message (`GENIE_RATE_LIMITED` / `GENIE_PROVIDER_ERROR`) directing the user to retry or use deterministic catalogue search/cart controls.

---

## 7. Reproduction, Limitations & Final Recommendation

### Reproducible Commands
```powershell
pnpm --filter @twiggy/api exec tsx scripts/benchmark-validate-9-4.ts --delayMs=2200
```

### Limitations
- Live LLM runs covered the 27-turn stratified subset (`01`, `04`, `07` across 9 languages) rather than all 100 turns due to Groq's 100 RPD free-tier cap; `diet_allergen`, `lifecycle`, and `multi_turn` categories were measured only on Architecture A (100 turns).
- `sarvam-105b` remains unverified live (`SARVAM_API_KEY` absent).

### Final Recommendation
Adopt **Architecture D (Hybrid)** with **`openai/gpt-oss-120b`** (`maxOutputTokens >= 1024`, Production status, \$0.63/1K turns, 0 rate limits, 907 ms P50) as the primary Tier 2 semantic extractor, or **`qwen/qwen3.8-27b`** (`96.3%` constraints, `100%` response language, \$0.73/1K turns) once promoted from Preview or paired with higher TPM limits—backed by the `callWithResilience()` wrapper and Tier 1 deterministic fast-paths.
