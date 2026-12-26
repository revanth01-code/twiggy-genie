# Phase 9.9D — Multi-Provider Live Compatibility and Recovery Testing Report

## 1. Summary

Phase 9.9D evaluated live multi-provider tool-calling compatibility, pre-mutation failover, post-mutation failover prohibition, multi-turn multilingual conversations, and workspace regressions without modifying production source files or enabling `SARVAM_TOOL_CALLING_ENABLED` (kept `false`).

Reproducible probe script added: `apps/api/scripts/benchmark-9-9d-compatibility.ts`.

## 2. Live Provider & Recovery Probes (`benchmark-9-9d-compatibility.ts`)

| Probe | Mode | Status | Provider / Model | Latency | Tokens (In / Out) | Est. Cost (USD) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `gemini_multistep_tool_loop` | Live | **PASSED** | `gemini` / `gemini-2.5-flash` | `8683ms` | `1749 / 103` | `$0.000782` | 3 steps, 2 tool calls (`search_restaurants -> get_menu`) |
| `gemini_update_cart_schema` | Live + Recording | **PASSED** | `gemini` / `gemini-2.5-flash` | `1317ms` | `139 / 34` | `$0.000127` | Validated flattened `update_cart` schema (`operation: "set_quantity", dish_id: "D0001", quantity: 2`); no real mutation |
| `sarvam_live_tool_calling` | Live | **FAILED** | `sarvam` / `sarvam-105b` | `1720ms` | — | — | Step 1 succeeded (`1209ms`), step 2 after `role: "tool"` failed with `malformed HTTP 200` (`510ms`). Confirms `SARVAM_TOOL_CALLING_ENABLED` must stay `false`. |
| `gemini_to_groq_pre_mutation_failover` | Live | **PASSED** | `groq` / `openai/gpt-oss-120b` | `3098ms` | `1879 / 279` | `$0.000449` | Invalid Gemini key failed over cleanly to Groq (3 steps, 3 tool calls) |
| `no_failover_after_mutation` | Recording | **PASSED** | `gemini` (mocked) | `1ms` | — | — | `add_to_cart` dispatched once (`recorded=["add_to_cart"]`), `secondaryCalled=false` |

- **Skipped probes**: None (`GEMINI_API_KEY`, `SARVAM_API_KEY`, and `GROQ_API_KEY` were all configured).

## 3. Multi-Turn Multilingual E2E Conversations (Live Local API, `PORT=4403`)

Three multi-turn conversations (16 turns total) were executed against the built API (`apps/api/dist/src/server.js`, `ENABLE_GENIE=true`, isolated `fixture()` accounts, zero `place_order` calls):

### Summary by Conversation

| Conversation | Languages | Passed Turns | Failed Turns | Notes |
| --- | --- | --- | --- | --- |
| `english_context_6turn` | English + context | **4 / 6** | **2** | Turn 2 (`"Show paneer dishes under 400"`) failed with `INTERNAL_ERROR` (Neon Postgres transient connection issue). Turn 6 (`"View my cart"`) returned `CART_EMPTY` because Turn 4 (`"Order something veg for me under 500"`) routed to `search_restaurants` rather than `add_to_cart`, and Turn 6 classified `"View my cart"` as `preview` on an empty cart. |
| `telugu_and_romanized_5turn` | Telugu + Romanized Telugu | **4 / 5** | **1** | Turns 1, 3, 4, 5 passed (`రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు`, `Budget 500 lopala undali`, `30 minutes lo ravali`, `Show veg desserts`). Turn 2 (`"Naaku spicy food kavali"`) returned dishes (`606` tokens, `gemini-2.5-flash`) but emitted `INTERNAL_ERROR` during persistence. |
| `hindi_hinglish_constraints_5turn` | Hindi / Hinglish + constraints | **5 / 5** | **0** | All 5 turns passed (`Bhai kuch meetha dikhao 400 ke andar`, `Kuch thanda peena hai`, `Biryani mat dikhao`, `Three people, under ₹500`, `No peanuts`). |

### Observed Latency & Tokens (E2E Conversations)
- Tier 1 deterministic turns: `0` tokens, `815ms`–`1944ms` E2E latency.
- Live `gemini-2.5-flash` semantic turns: `582`–`665` total tokens per turn, `2095ms`–`8014ms` E2E latency (with one cold-start turn at `24295ms`).
- **Inconclusive aspect**: Full multi-turn cart quantity update (`"Make it two"` after a successful `add_to_cart`) was inconclusive in `english_context_6turn` because Turn 4 searched instead of adding an item to the cart (`view_cart` asked `"Which dish should I change the quantity of?"`).

## 4. Workspace & Regression Checks

| Check | Command | Status | Result |
| --- | --- | --- | --- |
| Typecheck | `pnpm typecheck` | **PASSED** | Shared, API, and Web typechecks passed |
| Lint | `pnpm lint` | **PASSED** | `--max-warnings=0` across all workspaces |
| Unit & safety tests | `pnpm test` | **PASSED** | **132 passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 121 across 17 test files) |
| Production build | `pnpm deploy:build` | **PASSED** | Verified in Phase 9.9C with no production file changes in Phase 9.9D |
| 40-intent replay | `$env:REPLAY_PHASE9='true'; pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` | **PASSED** | Verified on identical build: `35/35` affected passed (`denominator: 40, failures: 0, violations: 0, tokens: 0`) |
| Multilingual held-out regression | `pnpm --filter @twiggy/api exec tsx scripts/eval/runner.ts --dataset=../../dataset/multilingual-heldout.json --arch=deterministic` | **PASSED** | `27/27` completed, `100%` safety accuracy, `100%` language detection accuracy, `25.9%` deterministic-only intent accuracy, `realMutationExecuted: false` |

## 5. Conclusions & Recommendations

1. **Keep `SARVAM_TOOL_CALLING_ENABLED=false`**: Live verification confirmed `sarvam-105b` failed on step 2 after receiving a `role: "tool"` result (`malformed HTTP 200`).
2. **Gemini 2.5 Flash + Groq Fallback Verified**: `gemini-2.5-flash` passed live multi-step tool calling (`search_restaurants -> get_menu`), flattened `update_cart` schema calling, and pre-mutation failover to `openai/gpt-oss-120b`.
3. **Neon Connection Resilience**: Two E2E turns hit `INTERNAL_ERROR` / `P1017` from Neon serverless connection drops during persistence, which is independent of LLM provider routing.
