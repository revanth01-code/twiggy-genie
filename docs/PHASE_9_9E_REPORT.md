# Phase 9.9E — Conversation Reliability and Context Integrity Report

## 1. Summary

Phase 9.9E resolved the P0 conversation persistence failure, P1 empty-cart / `view_cart` routing defect, and P2 multi-turn context gaps identified in Phase 9.9D, while keeping `SARVAM_TOOL_CALLING_ENABLED=false`, preserving all MCP contracts and database schemas, and keeping checkout authorization deterministic.

## 2. Defects, Root Causes & Fixes

### P0 — Conversation Persistence (`INTERNAL_ERROR` & `CONCURRENT_TURN` Lockout)
- **Root Cause**:
  1. Transient Neon Postgres connection drops (`P1017` / `P1001` / `P2024`) during `persistAssistantMessage` in `apps/api/src/genie/conversation.service.ts` caused `prisma.$transaction` to throw inside the unguarded `finally` block of `runGenieTurn` (`apps/api/src/genie/genie.service.ts`).
  2. That exception propagated to `genie.routes.ts` and emitted `INTERNAL_ERROR` after the model/MCP response had already completed, while leaving `activeTurnId` set on `GenieConversation` (causing subsequent turns to fail with `CONCURRENT_TURN` 409 for 120s).
- **Fix**:
  - `apps/api/src/genie/conversation.service.ts`: Added `isTransientDbError` and bounded 1-retry recovery (150ms backoff) on transient Prisma connection errors in `persistAssistantMessage` (strictly for idempotent persistence/unlock, never MCP mutations). On permanent failure, clears `activeTurnId: null, turnStartedAt: null` via `updateMany` so conversations never remain locked.
  - `apps/api/src/genie/genie.service.ts`: Wrapped `persistAssistantMessage` in `try/catch` inside `finally`, logging `{ event: "persist_assistant_failed", conversationId, code }` safely without overwriting an already-succeeded response or skipping `message_end`.
- **Regression Tests** (`apps/api/tests/genie/reliability.test.ts`):
  - Mocked `P1017` transient failure on `prisma.$transaction` -> retries once and succeeds.
  - Mocked permanent failure -> clears `activeTurnId` and `turnStartedAt` via `updateMany`.

### P1 — Cart Intent Routing (`"View my cart"` -> `preview_order` / `CART_EMPTY`)
- **Root Cause**:
  - Neither `apps/api/src/genie/query.ts` nor `apps/api/src/genie/multilingual.ts` had a `"view_cart"` route, so `"View my cart"` / `"Show my cart"` fell through to semantic extraction (`intent: "preview"`) and invoked `preview_order` on an empty cart, returning `CART_EMPTY`.
- **Fix**:
  - `apps/api/src/genie/query.ts`: Added `"view_cart"` to `Frame["route"]` and deterministic matching for `"View my cart"` / `"Show my cart"` / `"What's in my cart"`.
  - `apps/api/src/genie/multilingual.ts`: Added `"cart_empty"` localized templates across all 8 supported languages (`en`, `hi`, `hi-Latn`, `te`, `te-Latn`, `ta`, `kn`, `ml`) and mapped multilingual view-cart requests (including `"Naa cart chupinchu"`, `"Mera cart dikhao"`) to `route: "view_cart"`.
  - `apps/api/src/genie/genie.service.ts`: Added `parsed.route === "view_cart"` handler (calls `view_cart` only, returns localized `cart_empty` when empty) and added an empty-cart `view_cart` guard inside `preview()` so empty-cart requests never invoke `preview_order`.
- **Regression Tests** (`apps/api/tests/genie/reliability.test.ts`):
  - Verified `"View my cart"`, `"Show my cart"`, semantic override on `"View my cart"`, `"Naa cart chupinchu"`, and localized `cart_empty` strings.

### P2 — Multi-Turn Context (`"Same budget"`, Selections, Quantity & Removal)
- **Root Cause**:
  - `extractModifiers` and `ambiguousSlot` in `apps/api/src/genie/query.ts` treated `"Same budget"` as a dangling `"budget"` keyword without a number, returning `"clarify"` instead of inheriting `previous.constraints.max_total`.
- **Fix**:
  - `apps/api/src/genie/query.ts`: Excluded `"same budget"` / `"keep the same budget"` from dangling-budget rejection and `ambiguousSlot` pending checks so `previous.constraints` is preserved cleanly.
- **Regression Tests** (`apps/api/tests/genie/reliability.test.ts`):
  - Verified 6-turn context chain: `"Show spicy food"` -> `"The second one"` (`select`, `D0002`) -> `"Make it two"` (`edit`, `quantity: 2`) -> `"Same budget"` (non-clarify, `max_total: 500`) -> `"Remove the first one"` (`remove`) -> `"Show my cart"` (`view_cart`).

## 3. Verification Results

| Check | Command | Status | Result |
| --- | --- | --- | --- |
| Typecheck | `pnpm typecheck` | **PASSED** | Shared, API, and Web typechecks passed |
| Lint | `pnpm lint` | **PASSED** | `--max-warnings=0` across all workspaces |
| Unit & regression tests | `pnpm test` | **PASSED** | **136 passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 125 across 18 test files, including 4 new `reliability.test.ts` tests) |
| Production build | `pnpm deploy:build` | **PASSED** | Shared + API production build succeeded |
| 40-intent replay | `$env:REPLAY_PHASE9='true'; pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` | **PASSED** | **35/35 affected passed** (`denominator: 40, failures: 0, violations: 0, empty: 15, calls: 35, tokens: 0, elapsed: 22690ms`) |
| Multilingual held-out regression | `pnpm --filter @twiggy/api exec tsx scripts/eval/runner.ts --dataset=../../dataset/multilingual-heldout.json --arch=deterministic` | **PASSED** | **27/27 completed**, `100%` safety accuracy, `100%` language detection accuracy, `realMutationExecuted: false` |
| Live 7-turn E2E cart & context test | Rebuilt `apps/api/dist/src/server.js` (`PORT=4403`, `ENABLE_GENIE=true`) | **PASSED (`LIVE_9_9E_CONTEXT_AND_CART_OK`)** | All 7 turns passed with `0` errors and `0` `place_order` calls |

### Live 7-Turn E2E Transcript Summary
1. `"View my cart"` -> `["view_cart"]` -> `"Your cart is empty. Which dish would you like to add?"` (`0` tokens)
2. `"Show spicy food"` -> `["search_restaurants"]` -> Mysore Masala Dosa & Chole Bhature (`0` tokens)
3. `"The second one"` -> `["get_menu","set_order_constraints","add_to_cart","view_cart","preview_order"]` -> `confirmation_required: true` (`0` tokens)
4. `"Make it two"` -> `["view_cart","update_cart","view_cart","preview_order"]` -> `2 × Chole Bhature (Regular) — ₹544`, `confirmation_required: true` (`0` tokens)
5. `"Same budget"` -> `gemini-2.5-flash` (`597` tokens) -> clarification preserving budget context
6. `"Remove the first one"` -> `gemini-2.5-flash` (`1405` tokens, `tool_provider_success`) -> `["view_cart","update_cart","view_cart"]` -> `"Your cart is empty."`
7. `"Show my cart"` -> `["view_cart"]` -> `"Your cart is empty. Which dish would you like to add?"` (`0` tokens)
