# Phase 9.9 · Multi-Provider NLP Reliability Research

Date: 25 December 2026  
Scope: Provider independence and fallback architecture research. No production code (`apps/api/src/**`), MCP contracts, database schemas, or datasets were modified. No mocked model results are used as live evidence.

---

## 1. Audit of Existing Groq Coupling

- **Provider Coupling:** [apps/api/src/genie/multilingual.ts](../apps/api/src/genie/multilingual.ts) and [apps/api/src/genie/genie.service.ts](../apps/api/src/genie/genie.service.ts) both import `createGroq` from `@ai-sdk/groq` directly and read only `env.groqApiKey` and `env.llmModel` from [apps/api/src/config/env.ts](../apps/api/src/config/env.ts).
- **Single-Point Failure Mode:** When Groq hits its `8,000 TPM` or daily RPD cap (`429` with `Retry-After: 864s`), Tier 2 semantic extraction fails fast with `GENIE_RATE_LIMITED` because no secondary provider adapter exists.
- **Tier 1 Independence:** Deterministic Tier 1 NLP (`query.ts`, `intent.ts`, `isPureApproval()`, `detectLanguage()`, `localizeMessage()`) and all 10 MCP commerce tools have **zero** LLM provider dependence.

---

## 2. Multi-Provider Comparison (Verified Capabilities, Pricing & Live Probe)

Reproducible comparison script: [apps/api/scripts/benchmark-9-9-providers.ts](../apps/api/scripts/benchmark-9-9-providers.ts) (reuses `apps/api/scripts/eval/` and `dataset/multilingual-heldout.json`).

| Provider & Model | Live Probe Status | Indic Support (`te`, `hi`, `ta`, `kn`, `ml`) | Structured Output (`json_schema`) | Published Pricing (per 1M tokens) | Rate Limits / Operational Notes |
|---|---|---|---|---|---|
| **Groq** `openai/gpt-oss-120b` | `LIVE_PROBED_3_TURNS` (**100%** completion, `0` 429s, **831 ms P50**) | Strong Hindi/Hinglish/Telugu; moderate Dravidian script (`92.6%` constraints on 27 held-out) | `strictJsonSchema: true` (occasional HTTP 400 under complex schemas) | \$0.33 in / \$0.71 out | Free tier: `8,000 TPM`, tight daily RPD (`100–1,000` RPD), `10–30 RPM` |
| **Groq** `qwen/qwen3.8-27b` | Measured in 9.3–9.5 (`480–565 ms P50`, `415–578` avg tok), `429` in 9.6B (`rem-req: 0`) | Strong multilingual & native-script response (`100%` raw response lang in 9.5) | `strictJsonSchema: true` (`0` HTTP 400s across 42+ calls) | \$0.80 in / \$4.00 out | Preview status on Groq; same tight free-tier TPM/RPD |
| **Gemini** `gemini-2.5-flash` / `2.5-flash-lite` | `SKIPPED_NO_CREDENTIALS` *(no `GEMINI_API_KEY`)* | Broad multilingual & Indic support | Native `responseMimeType: "application/json"` + `responseJsonSchema` | Flash: \$0.30 in / \$2.50 out; Lite: \$0.10 in / \$0.40 out | Free tier via AI Studio (~5–15 RPM, ~1,500 RPD depending on model) |
| **Sarvam** `sarvam-105b` | `SKIPPED_NO_CREDENTIALS` *(no `SARVAM_API_KEY`)* | Purpose-built for Indian languages (`te`, `hi`, `ta`, `kn`, `ml`, Romanized/code-mixed) | Native `/v2/chat/completions` `response_format: { type: "json_schema", strict: true }` | ₹10.00/1M in (₹0.25 cached), ₹25.00/1M out | Pay-as-you-go INR billing; regional India hosting |
| **Hugging Face Router** `router.huggingface.co/v1` | `SKIPPED_NO_CREDENTIALS` *(no `HF_TOKEN`)* | Depends on routed open-weight model (e.g. `Qwen/Qwen2.5-72B-Instruct`) | OpenAI-compatible `response_format: { type: "json_schema", strict: true }` (provider-dependent) | Pass-through underlying provider token rates | Automatic multi-backend failover (Together, Fireworks, DeepInfra); small free monthly credit |

---

## 3. Recommended Multi-Provider Fallback Architecture (For Future Implementation)

1. **Keep Tier 1 Deterministic Fast-Paths Unchanged:** `query.ts`, `intent.ts`, `isPureApproval()`, `detectLanguage()`, and `localizeMessage()` always execute first at `0` LLM tokens.
2. **Introduce a `SemanticProvider` Interface in `apps/api/src/genie/`:**
   - Single contract: `extractFrame(input) -> Promise<SemanticFrame>` validated against the exact same `semanticFrameSchema` (no `"approve"` or `"place_order"`).
   - **Primary:** Groq (`openai/gpt-oss-120b` or `qwen/qwen3.8-27b` via `@ai-sdk/groq`), failing fast on `Retry-After > 60s` or `400`/`401`/`403`.
   - **Secondary Fallback (on `429` / `5xx` / timeout):** Gemini (`gemini-2.5-flash-lite` or `gemini-2.5-flash` when `GEMINI_API_KEY` is configured) or Sarvam (`sarvam-105b` when `SARVAM_API_KEY` is configured), with Hugging Face Router (`HF_TOKEN`) as an optional tertiary open-weight router.
   - **Terminal Safe Fallback:** If all configured providers fail or are unconfigured, preserve conversation state, never fabricate catalogue items, and return a localized `GENIE_RATE_LIMITED` / `GENIE_PROVIDER_ERROR` message.
3. **Safety Invariant:** Every provider's output must pass Zod `semanticFrameSchema` + `searchPolicy()` + `tighten()` + `handlePendingApproval()`. No provider can authorize checkout or weaken diet/allergen/budget rules.

---

## 4. Measured Trade-Offs & Limitations

- **Trade-off:** Multi-provider failover eliminates single-vendor `429` outages at the cost of maintaining 1–2 additional API keys and ~50–150 lines of adapter code.
- **Limitation:** Only `GROQ_API_KEY` was configured in this workspace; Gemini, Sarvam, and Hugging Face live accuracy/latency on `multilingual-heldout.json` remain unmeasured until credentials are supplied.
