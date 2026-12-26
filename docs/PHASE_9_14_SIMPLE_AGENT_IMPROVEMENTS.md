# Phase 9.14 — Simplified Genie improvements

26 December 2026 · Local working tree based on ac1a064fdeba8337177285d306d8f9937f7bb152 · Awaiting manual acceptance

## Scope

The simple path still calls Gemini directly with gemini-3.5-flash-lite. The existing model override is respected. Disabling GENIE_SIMPLE_AGENT retains the hybrid path. No new package, provider, classifier, language rules, migration or framework was added. The existing Mastra experiment, its package and lockfile edits, scripts and generated outputs remain separate.

## Confirmed changes

### 1. Commerce and privacy

- Removed the uninitialized legacy mutation flag from the simple branch. The model can propose add_to_cart, update_cart, set_order_constraints and cancel_order. It cannot authorize any of them. The chat displays the proposed operation and an **Approve change** button. A proposal does not alter the cart or order.
- An approval supplies only the conversation ID, new client message ID and opaque action ID. The API rejects accompanying free text, modified arguments, checkout version or selection. The server loads the immediately preceding assistant event in the owned conversation, checks its five-minute expiry and profile version, validates the original tool arguments again and repeats authoritative reads. A changed summary or cart version fails closed. A later turn supersedes the proposal. A card click supplies an ID and recommendation source, checked against the most recent assistant result.
- The existing MCP path reads the cart, verifies new dishes against an eligible open menu, checks owned order status for cancellation, and executes approved writes. Optional expected_version is checked inside each serializable cart mutation, including constraint changes. The backend remains authoritative for city, availability, cart restaurant, quantity, saved diet, allergen exclusions, spend and ETA. Replaying a client message does not dispatch again. A new message cannot reuse an already consumed proposal.
- The customer sees the actual returned cart lines, totals and limits or the returned order status. Preview ends the model loop as a state change. Only the authenticated customer receives the public preview including the delivery address. No raw preview or confirmation credential goes into a function response. Cart and tracking results use field projections. Known saved address and pending secret values are removed from history text. Structured event history is never forwarded wholesale.
- Placement remains unavailable to the model. Pure approval, server-held confirmation, expiry, cart/profile snapshots, preflight version recheck when supplied, single use and the high-value second approval remain in place. The customer must request a preview separately after cart changes.

### 2. Recommendations

Search and menu calls populate a turn-local eligible shortlist. They no longer publish cards. After discovery the provider must use a structured function call. The local recommend_dishes operation accepts up to six distinct IDs from an enum built from the current shortlist. The server verifies membership and renders the ordered names, prices, restaurants and IDs from exactly the records used for cards. This operation does not count as an MCP call. An empty selection requires a model-written explanation and produces no cards. Failed or invalid selections produce no recommendations. An empty read clears the previous page.

A follow-up gets prior verified IDs, names, branch IDs, filters, limits and any structured selection alongside the user's message. References are context only. Writes require new eligibility checks and approval. Old chat messages remain visible as history. Only the latest applicable message offers an action.

### 3. Discovery

The simple search defaults to literal dish matching. Named-restaurant search is explicit. Cuisine is independent. External MCP callers retain the prior combined default. Results identify the match source. Available city cuisine labels come from the supplied catalogue, while current eligibility comes from commerce. Search summaries include spice, allergens and Jain status. Prices sent to Gemini are in INR and ETA is in minutes. The model sees compact rows without restaurant descriptions.

The first restaurant search leads to selection or explanation. It cannot silently widen an empty search into generic inventory. Menus support pagination and a second bounded read. The simple path defaults to three branches and six menu items and caps at five branches and eight menu items. Within a turn, overlapping filters tighten and duplicate reads return a small marker. Function responses and thought signatures retain protocol order. Unavailable or closed dishes cannot become cards.

### 4. Performance and accounting

- No simple-path language detector or semantic inference. The loopback MCP handshake waits for the first dispatch. The current user message is retained in full within the API input limit. Up to ten database rows are read, with 2,400 characters reserved for older text. The latest structured context is additional. Static tool schema conversion is reused within a provider instance.
- Per-attempt diagnostics cover step, attempt, queue, provider round trip through decoding, retry sleep, request bytes and failure category/status. The limiter releases before an abortable retry wait. Usage increments on each successful response before tools run, preserving consumption when a later tool fails. Provider totals are preferred. The fallback combines input, candidates and reported thoughts. Cache counts are tracked separately. Missing usage stays unknown.
- SSE usage includes claim, history, connection, tools and close timings. As in 9.13, displayed latency excludes claim and final persistence. A separate simple_turn log records persistence and elapsed time without prompts, tool payloads, addresses, keys or credentials.

## Measurements and live findings

The [9.13 audit](PHASE_9_13_SIMPLE_AGENT_AUDIT.md) used historical turns. This phase used synthetic prompts and fresh sandbox accounts. These are individual observations with different histories and network conditions, not matched statistical trials. All 18 live HTTP requests were made during tuning. The final mandatory selection contract was tested against real MCP with a controlled provider after reaching the quota cap. **There is no final live success rate or verified final token saving.**

| Scenario | 9.13 tokens / ms / MCP | 9.14 live tokens / ms / MCP | Live outcome |
|---|---:|---:|---|
| Greeting | 947 / 16,592 / 0 | 1,073 / 2,455 / 0 | One attempt, no MCP connection. Richer declarations increased the token cost. |
| Spicy dinner, Hyderabad | 19,349 / 30,782 / 6 | 6,660 / 7,384 / 3 | First pass rejected an invalid final selection. |
| Same spicy prompt, fresh thread | — | 1,859 / 2,707 / 1 | Second pass returned prose without selecting cards. |
| Sweet follow-up, Hyderabad | 7,369 / 12,999 / 3 | 6,199 / 11,494 / 4 | First pass searched repeatedly and viewed the cart. |
| Same sweet follow-up | — | 2,674 / 2,900 / 2 | Second pass broadened a zero-result search and selected savory dishes. |
| Dinner | 4,763 / 3,752 / 1 | 3,047 / 2,872 / 2 | Second pass ended with invalid tool arguments. |
| Sweet, Chennai | 17,159 / 7,303 / 4 | — | Covered by controlled replay only. |

The live greeting spent 2,291 ms in the provider, 154 ms reading history and zero ms connecting MCP. Claim and persistence added 497 and 268 ms outside the displayed timer. No live retries occurred. The retry path was exercised with a controlled 503. The second spicy sample spent 1,422 ms on the second provider request, 844 ms on the first, 99 ms connecting and 240 ms in MCP. These numbers include transport.

The first run motivated a dynamic allowed-ID enum and reduced tool exposure. The second motivated requiring a final selection or explanation and closing restaurant discovery after the first result. Faster incomplete replies were treated as failures.

### Final controlled verification

Five turns used the compiled API, authenticated local MCP, real catalogue and a provider double choosing up to two returned IDs in reverse order. Each completed with two provider steps and one MCP read. The harness checked ordered IDs and text membership and rejected missing or extra cards. Bytes below are the serialized Gemini request bodies. They exclude HTTP headers and do not estimate billable tokens.

| Input | First / second request bytes | Final cards |
|---|---:|---|
| Hyderabad minimum spice 3 | 3,964 / 2,123 | D0385, D0399 |
| Hyderabad Desserts cuisine | 4,423 / 1,734 | None |
| Hyderabad rating, limit 5 | 4,310 / 2,952 | D0981, D0988 |
| Chennai literal sweet | 3,985 / 1,270 | None |
| Bengaluru Desserts cuisine | 3,983 / 2,096 | D0757, D0753 |

For comparison, the 9.13 reconstructed last request alone was 15,169 bytes for spicy and 14,110 for Chennai sweet. The controls exercised different histories and filters. Bengaluru also returned five branches for cuisine Desserts and five for literal Rasmalai, with zero for literal sweet in dish mode.

## Verification

- Node 24.24.0 and pnpm 10.30.0. Typecheck, lint, unit tests and full local API and static web build passed. 176 tests passed across API (165), web (7) and shared (4). The new Phase 9.14 suite has 23 checks. The web typecheck and lint also passed after the browser assertion adjustment.
- Compiled integration with controlled provider responses and fresh sandbox identities verified cross-account denial, peanut exclusion, budget rejection, stale version rejection, all four proposals and approved executions, duplicate client IDs, consumed proposals, normal preview, one simulated placement, rejected placement replay and cancellation. D2114 changed from ₹272 to ₹544 for two portions. No live Gemini-generated action was approved.
- All three Chrome tests passed on rerun, covering responsive landing and authentication, card selection and explicit change approval with separate preview, and profile, cart edits, high-value checkout and history. Chrome used the static export, an isolated local API and controlled provider responses. The first high-value test expected legacy wording despite a successful receipt. It now checks the exact message for the active path and requires zero receipts before second approval and one afterward.

## Changed files

| Area | Paths |
|---|---|
| Genie, under apps/api/src/genie | action.ts (new), discovery.ts (new), genie.service.ts, conversation.service.ts, genie.routes.ts, recommendations.ts, tool-loop.ts, tool-registry.ts |
| Backend, under apps/api/src | cart/cart.service.ts, config/env.ts, restaurants/restaurant.service.ts, mcp/contracts.ts, mcp/server.ts |
| Contract and UI | packages/shared/src/genie/events.ts, apps/web/app/workspace.tsx |
| Verification | apps/api/tests/genie/phase-9-14.test.ts (new), apps/web/playwright.config.ts, apps/web/tests/frontend.spec.ts |
| Documentation | This report, docs/PROGRESS.md, docs/ISSUES_AND_RESOLUTIONS.md |

## Remaining limitations and manual acceptance

- Recheck natural-language spicy, dinner and dessert turns against live Gemini, including misspellings, mixed languages and follow-ups. The final contract constrains IDs and card ordering. Gemini still chooses the first query and judges relevance. A broad first query can miss the customer's intention. A failed lookup may require another user turn. No dessert inventory was added.
- Verify the extra approval step for add, quantity change, removal, swap, clear, restrictions and cancellation. Cart-level restrictions require an approved constraints action. Conversation-only filters do not automatically become saved rules. Pending proposals expire after five minutes. Long conversations may omit earlier detail.
- The application keeps backend preview fields out of Gemini. Free text is still sent to the provider. The known-value filter cannot identify every arbitrary address or secret typed by a customer.
- The live provider cap left the final Gemini exchange and a fully live browser purchase unverified. The browser and integration fixtures used synthetic identities and simulated orders. Test records may remain in the configured database. No commit, push or deployment was performed.
