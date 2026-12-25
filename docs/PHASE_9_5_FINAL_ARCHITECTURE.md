# Phase 9.5 · Final Architecture Selection (Research Only)

Date: 25 December 2026  
Scope: Research and final architecture selection only. No production files, MCP contracts, database schemas, `dataset/intents.json` (40 intents), or previous benchmark reports (`PHASE_9_3_BENCHMARK.md`, `PHASE_9_4_BENCHMARK_VALIDATION.md`) were modified.

---

## 1. Hybrid GPT-OSS 120B vs. Hybrid Qwen 3.8 27B

Reproducible runner: [apps/api/scripts/benchmark-final-9-5.ts](../apps/api/scripts/benchmark-final-9-5.ts).  
Both configurations use identical Tier 1 deterministic fast-paths (`query.ts` + `isPureApproval()`), identical Tier 2 `semanticFrameSchema` prompts (`maxOutputTokens: 1024`), bounded read-only NLU retries (`maxRetries: 3`, jittered exponential backoff + `Retry-After`), and deterministic `deriveToolsFromIntent()`. Failed requests are never excluded from completion or accuracy metrics.

| Benchmark Suite & Model | Turns | Completion % | Semantic % | Intent % | Tool % | Raw Resp Lang % | Localized Resp Lang % | P50 Raw ms | P95 Raw ms | P50 Total ms | P95 Total ms | Tokens / Success | 429 Rate % | Error % | Cost / 1K Conv (USD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `Hybrid_GPT_OSS_120B` (27) | 27 | **100.0** | **92.6** | **96.3** | **96.3** | 85.2 | **100.0** | 1,036 | 3,062 | 1,416 | 8,896 | 1,080 | 40.7 | 0.0 | **\$0.502** |
| `Hybrid_Qwen3_8_27B` (27) | 27 | **100.0** | **92.6** | **96.3** | **96.3** | **100.0** | **100.0** | **565** | **744** | **565** | **744** | **415** | **0.0** | 0.0 | \$0.647 |
| `Extra10_Hybrid_GPT_OSS_120B` | 10 | **100.0** | **100.0** | **100.0** | **100.0** | 70.0 | **100.0** | 984 | 1,845 | 984 | 7,976 | 847 | 50.0 | 0.0 | **\$0.397** |
| `Extra10_Hybrid_Qwen3_8_27B` | 10 | **100.0** | 90.0 | **100.0** | **100.0** | 90.0 | **100.0** | **416** | **702** | **416** | **702** | **312** | **0.0** | 0.0 | \$0.492 |
| `Concurrency3_Hybrid_GPT_OSS_120B` | 6 | **100.0** | 66.7 | 83.3 | 83.3 | 50.0 | **100.0** | 1,184 | 4,725 | 1,184 | 24,009 | 1,244 | 50.0 | 0.0 | **\$0.592** |
| `Concurrency3_Hybrid_Qwen3_8_27B` | 6 | **100.0** | 66.7 | 83.3 | 83.3 | **100.0** | **100.0** | **609** | **2,134** | **699** | **14,373** | **463** | 33.3 | 0.0 | \$0.777 |

*(Pricing basis: Groq published rates — `openai/gpt-oss-120b`: \$0.33/1M input, \$0.71/1M output; `qwen/qwen3.8-27b`: \$0.80/1M input, \$4.00/1M output.)*

---

## 2. Per-Language Breakdown (27-Turn Subset)

| Language | Turns | GPT-OSS Semantic % | GPT-OSS Raw Lang % | GPT-OSS Loc Lang % | GPT-OSS 429 % | Qwen Semantic % | Qwen Raw Lang % | Qwen Loc Lang % | Qwen 429 % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `en` | 3 | 100.0 | 100.0 | 100.0 | 0.0 | 100.0 | 100.0 | 100.0 | 0.0 |
| `hi` | 3 | 100.0 | 100.0 | 100.0 | 0.0 | 100.0 | 100.0 | 100.0 | 0.0 |
| `hi-Latn` | 3 | 66.7 | **0.0** | **100.0** | 0.0 | 66.7 | 100.0 | 100.0 | 0.0 |
| `te` | 3 | 100.0 | 100.0 | 100.0 | 0.0 | 100.0 | 100.0 | 100.0 | 0.0 |
| `te-Latn` | 3 | 66.7 | 100.0 | 100.0 | 33.3 | 66.7 | 100.0 | 100.0 | 0.0 |
| `ta` | 3 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 0.0 |
| `kn` | 3 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 0.0 |
| `ml` | 3 | 100.0 | 100.0 | 100.0 | 66.7 | 100.0 | 100.0 | 100.0 | 0.0 |
| `code-mixed` | 3 | 100.0 | **66.7** | **100.0** | 66.7 | 100.0 | 100.0 | 100.0 | 0.0 |

---

## 3. Additional 10 Conversation Tests

| ID | Utterance | Expected Action & Constraints | GPT-OSS 120B (Sem / Tool / Raw→Loc Lang) | Qwen 3.8 27B (Sem / Tool / Raw→Loc Lang) |
|---|---|---|---|---|
| `ex-01` | `"Bhai kuch spicy dikhao"` | `read`, `min_spice_level: 3`, `search_restaurants` | Pass / Pass / `en`→`hi-Latn` (Tier 1) | Pass / Pass / `en`→`hi-Latn` (Tier 1) |
| `ex-02` | `"రెండు ప్లేట్లు పెట్టు"` | `set_quantity`, `quantity: 2`, `update_cart` | Pass / Pass / `te`→`te` | Pass / Pass / `te`→`te` |
| `ex-03` | `"Konjam kammi spicy venum"` | `read`, `max_spice_level: 2`, `search_restaurants` | Pass / Pass / `ta`→`ta` | Pass / Pass / `ta`→`ta` |
| `ex-04` | `"Budget 500 lopala undali"` | `read`, `max_total: 500`, `search_restaurants` | Pass / Pass / `te-Latn`→`te-Latn` | Pass / Pass / `te-Latn`→`te-Latn` |
| `ex-05` | `"Make it two"` | `set_quantity`, `quantity: 2`, `update_cart` | Pass / Pass / `en`→`en` (Tier 1) | Pass / Pass / `en`→`en` (Tier 1) |
| `ex-06` | `"Second option vaddu, first one kavali"` | `add`, `referenceIndex: 0`, `add_to_cart` | **Pass** / Pass / `en`→`te-Latn` | **Fail** (`ctx`) / Pass / `te-Latn`→`te-Latn` |
| `ex-07` | `"Actually cancel that"` | `cancel`, `cancel_order` | Pass / Pass / `en`→`en` | Pass / Pass / `en`→`en` |
| `ex-08` | `"Naku sweet kavali"` | `read`, `cuisine: Desserts`, `search_restaurants` | Pass / Pass / `te-Latn`→`te-Latn` | Pass / Pass / `te-Latn`→`te-Latn` |
| `ex-09` | `"Kuch thanda peena hai"` | `clarify`, `[]` | Pass / Pass / `en`→`hi-Latn` | Pass / Pass / `hi-Latn`→`hi-Latn` |
| `ex-10` | `"I don't want biryani"` | `clarify`, `[]` | Pass / Pass / `en`→`en` (Tier 1) | Pass / Pass / `en`→`en` (Tier 1) |

---

## 4. Deterministic Localization & Idempotency Verification

1. **Zero-Token Language Detection + Template Localization:**
   - `detectLanguageDeterministic()` (Unicode script ranges + Romanized Indic keyword rules) paired with `renderLocalizedTemplate()` raised response language accuracy to **100.0%** across **every single suite**—fixing GPT-OSS 120B's English fallbacks on `hi-Latn`, `te-Latn`, and `code-mixed` (`85.2% → 100%` on 27 turns; `70% → 100%` on Extra 10; `50% → 100%` on Concurrency=3) **without any second LLM call**.
2. **No Duplicate MCP Operations on Provider Failure:**
   - Injecting repeated HTTP 429s into `callGroqResilient()` verified `mcpToolInvocations = 0` when NLU retries exhaust. Side-effecting MCP tools (`add_to_cart`, `update_cart`, `place_order`, `cancel_order`) are never invoked or retried during NLU recovery.

---

## 5. Final Production Recommendation & Limitations

### Recommended Production Architecture
Deploy the **Hybrid Two-Tier Architecture** with **`qwen/qwen3.8-27b` as the primary Tier 2 multilingual semantic extractor** and **`openai/gpt-oss-120b` as the optional/fallback Tier 2 model**, combined with **zero-token deterministic language detection + template localization**:

1. **Tier 1 (0 tokens, <5 ms):** Existing deterministic `query.ts` + `intent.ts` + expanded `isPureApproval()` allowlist (adding explicit Telugu, Tamil, Kannada, Malayalam, and Romanized confirmation phrases).
2. **Tier 2 (`qwen/qwen3.8-27b`, `maxOutputTokens: 1024`):** Handles non-English, Romanized Dravidian, and code-mixed turns via strict `semanticFrameSchema` (`565 ms P50`, `744 ms P95`, `415 tokens/success`—**2.6× fewer tokens** and **0% 429s** in sequential 27-turn runs vs. GPT-OSS 120B's `1,080 tokens/success` and `40.7% 429s`).
3. **Tier 3 (Deterministic Commerce & Localization):** Maps the validated `SemanticFrame` through `selectTools()`, `searchPolicy()`, `tighten()`, `handlePendingApproval()`, and loopback MCP tools, formatting deterministic replies in the user's detected language via `renderLocalizedTemplate()`.

### Limitations
- **Negated-selection edge case on Qwen 3.8 27B:** Qwen missed `"Second option vaddu, first one kavali"` (`ex-06`), whereas `openai/gpt-oss-120b` got **10/10** on the Extra 10 suite.
- **Groq Free-Tier Concurrency Ceiling:** Under `concurrency=3`, both models hit 429s (`33.3%` on Qwen, `50.0%` on GPT-OSS), raising P95 total latency to `14.4s` and `24.0s`. Production concurrency requires a Groq paid tier or a secondary provider (`sarvam-105b`).
- **Groq Preview Status:** `qwen/qwen3.8-27b` is currently marked Preview on Groq; keeping `LLM_MODEL` configurable in `env.ts` allows instant switching to `openai/gpt-oss-120b` (Production status, \$0.502/1K turns).
