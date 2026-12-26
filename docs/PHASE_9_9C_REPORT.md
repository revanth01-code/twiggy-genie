# Phase 9.9C — Provider-Independent Conversation & Tool Orchestration Report

## 1. Summary

Phase 9.9C removes the hard dependency on `GROQ_API_KEY` for Genie's complex conversation tool-loop fallback (`route === "model"`), introducing a provider-independent `ConversationToolProvider` interface and deterministic `runConversationToolLoop` orchestrator in `apps/api/src/genie/tool-loop.ts`.

Key configuration & separation:
- `SEMANTIC_PROVIDER_ORDER` (default `gemini,sarvam,groq`) remains independent from `CONVERSATION_TOOL_PROVIDER_ORDER` (default `gemini,groq`).
- `SARVAM_TOOL_CALLING_ENABLED` defaults to `false` and gates `createSarvamToolLoopProvider` until Sarvam tool-calling is independently verified live across multi-step tool calls, tool results, and schema validation.
- The existing Groq implementation (`createGroqToolLoopProvider`) is preserved as the fallback behind `ConversationToolProvider`.

## 2. Files Changed

| File | Purpose |
| --- | --- |
| `apps/api/src/config/env.ts` | Added `CONVERSATION_TOOL_PROVIDER_ORDER` (default `gemini,groq`) and `SARVAM_TOOL_CALLING_ENABLED` (default `false`), separated from `SEMANTIC_PROVIDER_ORDER`. |
| `apps/api/src/genie/providers.ts` | Exported `parseRetryAfter`, `classifyHttpStatus`, `classifyUnknownError`, and widened `safeProviderLog` for tool-loop events (`tool_provider_success`, `tool_provider_failover`). |
| `apps/api/src/genie/tool-loop.ts` | Created `ConversationToolProvider`, `MUTATING_TOOLS`, `zodToToolJsonSchema`, `createGeminiToolLoopProvider` (handling `role: "user"` `functionResponse` and `thoughtSignature` preservation), `createSarvamToolLoopProvider` (capability-gated), `createGroqToolLoopProvider`, and `runConversationToolLoop`. |
| `apps/api/src/genie/genie.service.ts` | Replaced inline Groq `streamText` loop and hard `!env.groqApiKey` check with `runConversationToolLoop` and read-only `view_cart` + `preview()` reconciliation if a failure occurs after mutation dispatch. |
| `apps/api/tests/genie/tool-loop.test.ts` | Added 7 mocked tests covering separate env ordering, Sarvam default gating, `update_cart` schema flattening, Gemini multi-step tool calling + context preservation, `place_order`/invalid-arg rejection, pre-mutation failover, post-mutation failover prohibition, and abort handling. |
| `docs/PHASE_9_9C_REPORT.md` | This implementation and verification report. |

## 3. Mutation Safety & Tool Validation Guarantees

- **State-Mutating Tools (`MUTATING_TOOLS`)**: `add_to_cart`, `update_cart`, `set_order_constraints`, and `cancel_order`.
- **No Post-Mutation Failover or Replay**: `mutationDispatched` is set before executing any mutating tool. If a provider error or timeout occurs afterward, `runConversationToolLoop` prohibits failover/replay and `genie.service.ts` reconciles actual backend state via read-only `view_cart` (and `preview()` if items are present).
- **Independent Allowlist & Zod Validation**: Every tool call must exist in `selectTools(registry, intent, Boolean(selected))` (`place_order` is never in `createGenieToolRegistry`) and pass `inputSchema.safeParse(rawArgs)` before execution.
- **Deterministic Tier 1 & Checkout Safeguards**: Tier 1 deterministic NLP, `previewVersion` freshness, explicit confirmation, and duplicate-order protection remain unchanged.

## 4. Live Gemini Tool-Calling Compatibility Findings

During live verification against `gemini-2.5-flash` (`generateContent`):
1. Sending `functionResponse` with `role: "function"` is rejected with HTTP 400 (`Role 'function' is not supported. Please use a valid role: user, model.`). Updated `createGeminiToolLoopProvider` to send `functionResponse` parts under `role: "user"`.
2. Gemini 2.5 Flash returns a `thoughtSignature` on `functionCall` parts and rejects step 2 with HTTP 400 if `thoughtSignature` is omitted when echoing the `model` `functionCall` turn. Updated `NeutralToolCall` and `createGeminiToolLoopProvider` to preserve and echo `thoughtSignature`.
3. With both fixes applied, live 2-step Gemini tool calling (`functionCall` -> `functionResponse` -> final summary) succeeded (`LIVE_GEMINI_DIRECT_TOOL_LOOP_OK`).

## 5. Verification Results

| Check | Command | Result |
| --- | --- | --- |
| Workspace typecheck | `pnpm typecheck` | Passed |
| Workspace lint | `pnpm lint` | Passed (`--max-warnings=0`) |
| Workspace unit tests | `pnpm test` | **132 passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 121 across 17 test files, including 7 new `tool-loop.test.ts` tests) |
| Production build | `pnpm deploy:build` | Passed |
| 40-intent replay | `$env:REPLAY_PHASE9='true'; pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` | **35/35 affected passed** (`denominator: 40, affected: 35, failures: 0, violations: 0, empty: 15, calls: 35, tokens: 0, elapsed: 62507`) |
| Live Gemini E2E without Groq | Rebuilt `apps/api/dist/src/server.js` (`PORT=4403`, `ENABLE_GENIE=true`, `GROQ_API_KEY=''`) | **Passed (`LIVE_GEMINI_MODEL_ROUTE_OK`)**: 2-turn discovery & paneer follow-up succeeded on `gemini-2.5-flash` (`586` & `615` tokens) |
| Live Gemini direct multi-step tool loop | `createGeminiToolLoopProvider` + `runConversationToolLoop` against `gemini-2.5-flash` | **Passed (`LIVE_GEMINI_DIRECT_TOOL_LOOP_OK`)**: 2 steps (`2714ms` + `948ms`), 1 validated `search_restaurants` call, synthesized final answer |

## 6. Remaining Limitations

- **Sarvam Tool Calling Disabled by Default**: `SARVAM_TOOL_CALLING_ENABLED` remains `false` by default because Sarvam's tool-calling endpoint has only been verified with mocked tests (`tool-loop.test.ts`), not live multi-step tool calls.
- **`@ai-sdk/groq` Retained**: Kept in `apps/api/package.json` and `createGroqToolLoopProvider` as the configured tertiary/secondary fallback (`CONVERSATION_TOOL_PROVIDER_ORDER=gemini,groq`) until longer-running production soak confirms Gemini-only stability.
- **Non-Streaming Step Responses**: `createGeminiToolLoopProvider` and `createSarvamToolLoopProvider` emit the final step text upon step completion rather than token-by-token SSE chunks during `generateContent` tool turns.
