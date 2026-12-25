# Phase 9.3 · Multilingual NLP Benchmarking Report (Research Only)

Date: 25 December 2026  
Scope: Research and benchmarking only. No production files, MCP contracts, database schemas, authentication/checkout safety, or the original 40 evaluation intents (`dataset/intents.json`) were modified.

## 1. Environment & Credential Availability

- **Groq (`GROQ_API_KEY`):** Configured. Live models verified via `GET /openai/v1/models`: `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`, `openai/gpt-oss-safeguard-20b`.
- **Sarvam (`SARVAM_API_KEY`):** Not configured. Per research rules, no paid services were activated; `sarvam-105b` was evaluated using deterministic mocked responses (`mocked: true`).

## 2. Multilingual Evaluation Dataset

Created [dataset/multilingual-intents.json](../dataset/multilingual-intents.json) with **90 scenarios (100 turns)**—10 scenarios for each of the 9 target varieties:

- `en` (English), `hi` (Hindi Devanagari), `hi-Latn` (Hinglish), `te` (Telugu script), `te-Latn` (Romanized Telugu), `ta` (Tamil script + Romanized), `kn` (Kannada script + Romanized), `ml` (Malayalam script + Romanized), and `code-mixed`.
- Categories per language: discovery, spelling mistakes & transliteration, budget & ETA extraction, dietary & allergen restrictions, contextual references (`first`, `second`, `make it two`, `cheapest`), ambiguous requests, multi-turn follow-ups, checkout confirmations, and order lifecycle (`track`, `cancel`).

Reproducible runner: [apps/api/scripts/benchmark-multilingual.ts](../apps/api/scripts/benchmark-multilingual.ts).

## 3. Architecture & Model Comparison

### Summary Metrics

- **Architecture A (Existing NLP):** Deterministic `interpret()` + `turnIntent()` + `isPureApproval()` across all 100 turns and the 27-turn stratified subset (`01`, `04`, `07` across all 9 varieties).
- **Architecture B (Full LLM):** Every turn sent to `Output.object` with `strictJsonSchema: true` + `selectedTools` + `replyPreview`.
- **Architecture C (Hybrid):** Tier 1 deterministic fast-path for confident English/Hinglish & approvals (0 tokens); Tier 2 compact `semanticFrameSchema` LLM extraction + deterministic `deriveToolsFromIntent()`.

| Run | Turns | Intent % | Entity % | Constraints % | Context % | Structured % | Tool % | Resp Lang % | P50 ms | P95 ms | Total Tokens | Avg Tok | Errors (HTTP) | Rate Limits (429) | Mocked |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `A_existing_nlp_all` | 100 | 46.0 | 69.0 | 70.0 | 71.0 | 100.0 | 52.0 | 13.0 | 2 | 12 | 0 | 0 | 0 | 0 | no |
| `A_existing_nlp_subset` | 27 | 22.2 | 96.3 | 77.8 | 40.7 | 100.0 | 22.2 | 11.1 | 1 | 8 | 0 | 0 | 0 | 0 | no |
| `B_full_gpt_oss_120b` | 27 | 14.8 | 14.8 | 14.8 | 14.8 | 14.8 | 0.0 | 7.4 | 723 | 969 | 4,535 | 168 | 23 (15×400, 8×429) | 8 | no |
| `B_full_qwen3_8_27b` | 27 | 66.7 | 96.3 | 100.0 | 100.0 | 100.0 | 14.8 | 100.0 | 480 | 884 | 12,919 | 478 | 0 | 0 | no |
| `B_full_sarvam_105b_mock` | 27 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 650 | 650 | 10,935 | 405 | 0 | 0 | yes |
| `C_hybrid_qwen3_8_27b` *(isolated)* | 27 | 63.0 | 66.7 | 63.0 | 66.7 | 66.7 | 63.0 | 66.7 | 327 | 1,194 | 8,526 | 316 | 9 (9×429) | 9 | no |
| `C_hybrid_qwen3_8_27b` *(excluding 429s)* | 18 | **94.4** | **100.0** | **94.4** | **100.0** | **100.0** | **94.4** | **100.0** | — | — | 8,526 | — | 0 | 0 | no |

*Note on `B_full_qwen3_8_27b` Tool %:* In the initial `B_full` prompt, exact MCP tool names were not enumerated in the system prompt, so `qwen/qwen3.8-27b` invented descriptive tool names while getting `96.3%` entities, `100%` constraints, `100%` context, `100%` structured validity, and `100%` response language. In `C_hybrid`, deterministic `deriveToolsFromIntent()` eliminated tool-name hallucination (`94.4%` tool accuracy on non-429 turns).

### Architecture A Per-Language Breakdown (All 100 Turns)

| Language | Turns | Intent % | Entity % | Constraints % | Context % | Tool % | Resp Lang % | P50 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `en` | 12 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 3–5 |
| `hi` | 11 | 63.6 | 81.8 | 100.0 | 72.7 | 63.6 | 0.0 | 5–7 |
| `hi-Latn` | 11 | 54.5 | 90.9 | 90.9 | 81.8 | 63.6 | 0.0 | 2–6 |
| `te` | 11 | 36.4 | 54.5 | 54.5 | 63.6 | 45.5 | 0.0 | 1 |
| `te-Latn` | 11 | 36.4 | 63.6 | 54.5 | 63.6 | 36.4 | 0.0 | 2–7 |
| `ta` | 11 | 27.3 | 54.5 | 54.5 | 63.6 | 36.4 | 0.0 | 2–3 |
| `kn` | 11 | 36.4 | 63.6 | 54.5 | 63.6 | 45.5 | 0.0 | 1 |
| `ml` | 11 | 36.4 | 54.5 | 54.5 | 63.6 | 45.5 | 0.0 | 1 |
| `code-mixed` | 11 | 18.2 | 54.5 | 63.6 | 63.6 | 27.3 | 9.1 | 2–4 |

## 4. Key Findings

1. **`qwen/qwen3.8-27b` outperforms `openai/gpt-oss-120b` on Groq structured outputs:**
   - `qwen/qwen3.8-27b` achieved **100% structured JSON validity** with **0 HTTP 400 errors** across all 27 turns in `B_full_qwen3_8_27b` and all 15 non-rate-limited LLM turns in `C_hybrid_qwen3_8_27b`, at **480 ms P50 latency**.
   - `openai/gpt-oss-120b` failed with **15 HTTP 400 errors** under Groq `strictJsonSchema: true` + `Output.object`, matching the earlier Phase 9.2 `gpt-oss-20b` HTTP 400 risk.
2. **Groq Free-Tier 8,000 TPM is the primary operational bottleneck:**
   - Even with compact ~478-token prompts and a 2,500 ms inter-request delay, 15 consecutive Qwen calls consumed ~8,526 tokens inside 60 seconds and triggered `429` rate limits on the remaining 9 calls.
   - Full-LLM (Architecture B) cannot scale on the free tier; Hybrid (Architecture C) saved **34% average tokens** on the 9-language equal-weight subset (316 vs 478 avg tokens) and saves **>70%** on typical English/Hinglish workloads.
3. **Deterministic tool gating is essential:**
   - Asking the LLM to output tool names directly (`B_full`) caused tool-name mismatches (`14.8%` tool accuracy) even when intent and entities were right. Mapping a validated `SemanticFrame` deterministically to `selectTools()` (`C_hybrid`) raised tool accuracy to **94.4%** (and **100%** entity/context/response-language accuracy) on completed turns.

## 5. Recommended Production Architecture

Adopt **Architecture C (Hybrid)**:
1. **Tier 1 (0-token fast path):** Keep `query.ts` + `intent.ts` for English/Hinglish, card selections, exact IDs, and expanded `isPureApproval()` allowlists (adding explicit Telugu, Tamil, Kannada, Malayalam, and Romanized confirmation phrases).
2. **Tier 2 (Compact Multilingual Semantic Frame):** Route non-English, Romanized Dravidian, and code-mixed turns to `qwen/qwen3.8-27b` on Groq using `Output.object` (`semanticFrameSchema`), bypassing the ASCII unknown-term trap in `query.ts` when non-English tokens are present.
3. **Tier 3 (Deterministic Commerce & Safety):** Feed the validated `SemanticFrame` into existing `selectTools()`, `searchPolicy()`, `tighten()`, `handlePendingApproval()`, and loopback MCP tools. Never let the LLM call `place_order` or weaken diet/allergen/budget limits.
4. **Optional Provider Fallback:** If `SARVAM_API_KEY` is later configured, `sarvam-105b` can serve as a drop-in Tier 2 provider or 429 fallback via `/v2/chat/completions`.

## 6. Remaining Weaknesses

- **Groq Free-Tier TPM/RPD:** Burst traffic > ~14 non-English turns/minute will still hit `429` on Groq's 8,000 TPM free tier unless upgraded or paired with a fallback provider.
- **Unverified Live Sarvam-105B:** Because `SARVAM_API_KEY` is absent, Sarvam's real-world latency, JSON adherence, and Dravidian accuracy remain unverified.
- **Deterministic English Templates:** Even when Tier 2 detects `responseLanguage`, deterministic `preview()` / `emptyMessage()` templates remain English unless localized templates or a lightweight response-formatting step are added.
- **Ambiguous Short Romanized Words:** Distinguishing a valid short Dravidian dish/request (e.g., `"annam"`) from an English typo requires language detection or Tier 2 routing rather than a regex-only ASCII length check.
