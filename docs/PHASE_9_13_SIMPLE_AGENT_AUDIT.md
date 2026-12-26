# Phase 9.13 — Simplified Genie performance and tool audit

26 December 2026 · Audit only · Current working tree, including pre-existing local changes

## Decision

Keep natural conversation on the simple path. Address two commerce blockers before enabling writes more broadly. The four model-requested mutations fail before dispatch, and a preview can send its private confirmation credential and delivery address back to Gemini. Checkout itself remains under server control.

For discovery, the highest-value change is one small, verified set of dishes shared by the model and the cards. The two sweet requests ran in cities without dessert listings. Matching restaurant names produced savory menus, and the backend published those menus as recommendations even after empty searches. Repeated requests then paid the input cost of prior results again.

## Evidence from the five reported turns

Read-only queries found one matching assistant record per observation using the four token totals and the zero-tool latency window. All five usage events name gemini-3.5-flash-lite. These are persisted measurements. Attempts count provider calls including retries. MCP time sums the sequential tool_result.elapsedMs fields. Residual is the displayed latency minus that sum.

| Turn | Input + output = displayed tokens | Attempts | MCP calls | Elapsed ms | MCP ms | Residual ms |
|---|---:|---:|---:|---:|---:|---:|
| Greeting | 908 + 39 = 947 | 2 | 0 | 16,592 | 0 | 16,592 |
| Spicy | 19,102 + 247 = 19,349 | 8 | 6 | 30,782 | 5,448 | 25,334 |
| Sweet, Hyderabad | 7,273 + 96 = 7,369 | 4 | 3 | 12,999 | 1,733 | 11,266 |
| Dinner | 4,486 + 277 = 4,763 | 2 | 1 | 3,752 | 424 | 3,328 |
| Sweet, Chennai | 17,000 + 159 = 17,159 | 5 | 4 | 7,303 | 1,607 | 5,696 |

### Timing boundaries and retries

- The greeting made two attempts for one successful text step. One retry is confirmed. Its error category, wait and individual inference times were not persisted. Spicy has one more attempt than six separate tool steps plus a final answer would need. A retry is likely. Batched calls and cached reads prevent deriving the exact step count from MCP events alone.
- One bounded synthetic **Hello** through the real Gemini adapter, same declarations and settings, returned HTTP 200 in 3,951 ms to headers and 3,957 ms through JSON, zero tools. This includes transport and provider processing. It excludes database, limiter, MCP and persistence. One sample cannot establish typical latency. No further live inference, countTokens calls or live order actions.
- In genie.routes.ts and conversation.service.ts, authentication, turn ownership, duplicate checking, claim and user insert precede runGenieTurn. Its timer includes conversation reload, approval handling, eager authenticated loopback MCP initialization even for zero tools, limiter wait, provider attempts, backoff, tool calls and MCP close. Tool times include loopback, auth, commerce, database and response processing. They exclude initial connect and later card shaping. The Gemini adapter uses nonstreaming generateContent. SSE text arrives after the final response.
- usage.latencyMs is fixed **before** assistant persistence. The insert and turn release run transactionally before message_end, with one 150 ms delayed retry for transient DB errors. Saved assistant minus preceding user creation timestamps exceeded the displayed times by 436, 459, 362, 269 and 262 ms respectively. These gaps include work outside the timer and database timestamp semantics. They do not measure commit duration. Persistence cannot explain the displayed 16.6 s. No historical per-write or per-attempt spans were available.
- tool-loop.ts and providers.ts allow two attempts per step before a marked mutation, one afterwards. The limiter permits three concurrent requests per provider. The first default backoff is 500–1,000 ms, an accepted Retry-After can reach 15 s, and longer hints skip retry. Sleep occurs before releasing the limiter slot. Provider logs time from before acquisition and lack turn/step correlation. **Do not attribute the residual entirely to inference.** A 429, network delay, cold connection, limiter contention or a long retry delay is possible, unproven individually.

## Execution path and wire contract

The six requested configuration values were present. In apps/api/src/genie/genie.service.ts:108–315 the simple branch returns before recent, resolveConversationLanguage, interpret, semantic extraction, legacy search policy, intent-based tool selection and legacy prompt assembly. It constructs only the Gemini provider directly. Neither provider-order list selects another model here. No separate semantic inference runs.

The bypass is incomplete in one narrow sense. detectLanguage(message) still runs script and word tests in multilingual.ts before branching. Its result has no effect on simple routing or error text. Move that initialization into the legacy path. Keep isPureApproval, preview checks and invalidation independent of language generation. Pure approval takes the server checkout path without Gemini. The simple branch still has a generic empty-output fallback.

The adapter in tool-loop.ts:230–388 posts JSON to /v1beta/models/gemini-3.5-flash-lite:generateContent with content-type application/json and authentication in a header. This is the exact envelope with the declaration array abbreviated. The actual Hello body was 3,428 UTF-8 bytes.

~~~json
{
  "systemInstruction": {"parts":[{"text":"You are Twiggy Genie, a helpful food-ordering assistant. Converse naturally with customers and use available tools when necessary. Ground restaurant, menu, price and order information in verified tool results. Respect customer preferences and constraints. Ask for clarification when needed."}]},
  "contents": [{"role":"user","parts":[{"text":"Hello"}]}],
  "tools": [{"functionDeclarations":["<nine declaration objects>"]}],
  "toolConfig": {"functionCallingConfig":{"mode":"AUTO"}},
  "generationConfig": {"temperature":0,"maxOutputTokens":1024}
}
~~~

The instruction is 290 ASCII characters, 313 bytes wrapped. The tools array is 2,913 bytes. Hello contents are 44 bytes. Fixed body overhead including instructions and tools is 3,384 bytes per request. Serialized declaration sizes include name, description and parameters.

| Declaration | Bytes | Declaration | Bytes |
|---|---:|---|---:|
| search_restaurants | 672 | get_menu | 555 |
| add_to_cart | 224 | update_cart | 370 |
| view_cart | 133 | set_order_constraints | 409 |
| preview_order | 154 | track_order | 159 |
| cancel_order | 200 | place_order | absent |

The latest 20 database rows are reversed, then blank and TOOL rows removed. The just-persisted user turn appears once. USER becomes user, other retained rows become model, each with text. Prior structured recommendations, selected source, profile, cart and tool events are absent. The database still fetches full message rows. There is no history token cap. Within a turn the adapter resends all declarations, history, model text and functionCall parts with name, args and any thoughtSignature, followed by user parts containing functionResponse with name and response. Adjacent results share a user message. Limits are eight steps, eight requested tools, 1,024 output tokens per step and a 90 s turn signal. The signal is not passed through every database or MCP operation.

### Read-only reconstruction

Replayed recorded discovery arguments through searchRestaurants/getMenu and the MCP output schemas, then the real Gemini serializer with a local stub. Used persisted preceding text in memory only. The current profile city was Chennai. For earlier Hyderabad discovery used the recorded city or matching branch city and fallback coordinates. Current profile/constraints and catalogue may differ. Greeting needs no location. Each call was modeled as its own step without intermediate prose, signatures or retries. These are **reconstructed bytes**, not logged wire captures or token estimates. All four final card ID lists matched. Result bytes exclude the functionResponse wrapper.

| Turn | History rows / initial contents bytes | Tool results in order, bytes | Whole request bytes by modeled step |
|---|---:|---|---|
| Greeting | 1 / 42 | — | 3,426 |
| Spicy | 3 / 317 | 2,830 / 70 / 70 / 70 / 4,827 / 2,449 | 3,701 / 6,739 / 6,997 / 7,258 / 7,520 / 12,545 / 15,169 |
| Sweet, Hyderabad | 5 / 859 | 1,051 / 1,051 / 1,692 | 4,243 / 5,482 / 6,740 / 8,607 |
| Dinner | 11 / 1,823 | 4,827 | 5,207 / 10,251 |
| Sweet, Chennai | 13 / 2,703 | 1,950 / 5,188 / 70 / 70 | 6,087 / 8,225 / 13,588 / 13,848 / 14,110 |

In the Chennai reconstruction the 5,188-byte menu alone crosses the provider boundary three times. Even an empty 70-byte result can cause another full inference. The first spicy search is included six more times. Shrinking the system sentence alone has little leverage.

### Token accounting

The adapter reads promptTokenCount and candidatesTokenCount from each successful response. runConversationToolLoop adds each once, runGenieTurn copies the returned totals once, and workspace.tsx displays the sum. The live sample returned 907 + 41 = 948, exactly equal to Gemini totalTokenCount. There is no evidence of an arithmetic double count. Repeated context is real repeated input. Historical raw metadata is unavailable, so exact per-step or billed totals cannot be certified.

An offline compiled turn with three responses carrying 100, 200 and 300 input tokens and 10 candidate tokens each displayed 600 + 30 = 630. Synthetic provider totals also included five thought tokens per response, totaling 645. The app ignores provider total, thought and cache breakdowns, defaults missing counts to zero and loses prior usage if the loop throws before returning. The latter also leaves the default legacy model label. This can underreport consumption. No evidence establishes extra thought charges in the five records.

## Search and card causality

Persisted calls below give total matches and milliseconds. Search totals count restaurants before pagination. Menu totals count dishes.

| Turn | Ordered trace (matches / ms) |
|---|---|
| Spicy | min_spice_level 2 sorted by rating 19/1167 → query spicy 0/743 → cuisine Andhra 0/622 → cuisine Chinese 0/1094 → rating limit 5 without spice filter 19/1267 → menu R076 9/555 |
| Sweet, Hyderabad | query sweet 1/412 → same query with explicit Hyderabad 1/593 → menu R040 6/728 |
| Dinner | Hyderabad rating limit 5 19/424 |
| Sweet, Chennai | query sweet 2/411 → menu R006 21/630 → query dessert 0/257 → query ice cream 0/309 |

**Catalogue evidence.** The supplied 120 restaurants and 3,000 dishes include 13 Desserts branches with 325 dishes across Rasmalai, Gulab Jamun, Fruit Custard, Chocolate Brownie and Peanut Chikki. Open/total branches are Bengaluru 5/5, Delhi 3/4 and Pune 4/4. Database open counts agree. Hyderabad and Chennai have none. There is no ice cream listing. Hyderabad has neither Andhra nor Chinese cuisine. Eligibility may further reduce choices. Never change city or weaken restrictions to fill cards.

**Search semantics.** restaurants/restaurant.service.ts:28 onward uses case-insensitive literal substring matching on restaurant OR dish name. A matching branch name admits all otherwise eligible dishes. Cuisine is a separate substring filter. Sweet Express 40 (R040) is Seafood, Sweet House 6 (R006) is Healthy and Sweet Kitchen 36 (R036) is Biryani. No dessert classification occurs. A broad Bengaluru control with no active restrictions returned zero for query dessert, five for cuisine Desserts and five for query Rasmalai. This distinguishes a genuine local inventory gap from a reproducible discovery limitation in stocked cities.

**Why extra searches are possible.** The model sees only “Search real restaurants and eligible dishes.” and “Retrieve a real restaurant menu by dataset ID.” The richer MCP server descriptions about literal matching, default city, units and pagination never reach it. tool-registry.ts and zodToToolJsonSchema omit most bounds, formats and operation-specific requirements. MCP defaults to three branches with up to five cheapest summaries each, even when sorting branches by rating. Summaries lack actual spice level, allergens and Jain status. Menu supplies details for up to 25 by default, but the simple schema omits menu page and limit. There is no city cuisine inventory, match reason or cross-branch dish-specific search mode in these declarations. The model's motivation is unknown. The traces establish redundant and broadened filters, not why it chose them.

**Deduplication.** search.ts:104 caches exact name plus JSON arguments within a turn. Explicit versus implicit city misses. tool-loop.ts compares an increasing tool counter to its previous value, so repeated successful requests still count as progress. The compiled repeated-read probe made two identical requests, one MCP dispatch and three provider steps. Outbound result counts were 0, 1, 2. The cached response was appended twice. SSE counts dispatches, while the loop budget counts requested executions.

**Cards.** simpleCall assigns resultSet after each nonempty search/menu with empty constraints. recommendations.ts:28–70 takes one dish per branch, at most six, or the first four for one branch/menu. An empty result leaves the old set intact. finally emits it even after an error. workspace.tsx:233–282 renders that event independently of the final text and strips only lines ending in a matching parenthesized ID. There is no model-selected ID list. In Chennai, D0126–D0129 (Sprouts Chaat, Paneer Tikka Salad, Millet Khichdi, Sprouts Chaat) survived two empty searches. Hyderabad showed four coastal thali variants. This is reproducible within one turn without stale browser state. Dinner's cards were D0988, D0380, D1431, D1731 and D1879 regardless of which samples the prose preferred.

The latest card sends “Select ” plus dish ID and structured source/dishId (workspace.tsx:882). Simple mode rejects selection plus approval but otherwise skips legacy source resolution. Only text reaches Gemini. Also, candidates requires every menu item to be eligible, so include_ineligible can turn a mixed menu into a parse failure.

## Commerce verification and blockers

| Boundary | Finding |
|---|---|
| Identity and ownership | common/auth.ts, genie.routes.ts and conversation.service.ts verify the JWT, database user, owned conversation, duplicate client ID and turn claim. mcp/transport.ts and context.ts verify the bearer and reload the user. The model supplies no identity. Track and cancel use owned orders. |
| Budget, diet and allergens | safety/limits.ts and safety.service.ts intersect saved and active rules, combine exclusions and cap the budget at the lower ceiling. Price inputs are rupees, outputs paise. Search and menu apply eligibility. cart/cart.service.ts enforces transactional restaurant, quantity, diet, allergen, spice and prospective budget checks on relevant edits. Preview rechecks restrictions and ETA. Saved rules remain enforced. A conversational limit omitted from tool arguments or only used in search is **not** automatically persisted. |
| Model mutations | The loop allowlists names, parses strict Zod arguments, marks writes before execution and stops after the first marked write. No replay/failover after dispatch. But simpleCall assigns mutated at genie.service.ts:267 before its let declaration at :542, which the simple path never reaches. This lexical initialization error prevents add_to_cart, update_cart, set_order_constraints and cancel_order from reaching MCP. |
| Authorization gap after repair | The full registry is exposed on every ordinary turn. Legacy intent, selected-ID and quantity checks at :542–563 are skipped. Valid arguments alone do not establish user consent. Simply hoisting the variable would expose writes without those controls. The loop also stops without post-write prose, so successful mutations could hit the generic fallback. |
| Preview privacy and replay | preview_order creates and supersedes confirmations but is absent from MUTATING_TOOLS. registerPreview removes confirmation_id for SSE, yet simpleCall returns the original res. The next functionResponse can include the private confirmation ID, address and restrictions (mcp/contracts.ts previewOutput). A repeated preview can invalidate the prior one. This is a confirmed data path, with no claim that an observed turn transmitted a credential. |
| Placement | place_order is absent from Gemini's registry. Shared isPureApproval, pending stage/expiry, invalidation on nonapproval and previewVersion recheck when supplied gate the server call. Typed pure approval can use current pending state without a supplied version. confirmation-controller.ts and orders/order.service.ts verify ownership, single use, expiry, versions, snapshot, price, diet, allergens, budget and ETA. High-value placement requires a fresh preview and second approval. An ordinary generated reply cannot place an order. |

The compiled runGenieTurn probe used stubbed Gemini, database and MCP with valid inputs for all four marked writes. Each produced GENIE_PROVIDER_ERROR, zero MCP calls, zero tokens despite synthetic 100 + 10 usage, and a legacy model label. The existing simple-agent approval test mocks handlePendingApproval. These findings combine source inspection, unit tests and isolated probes. No live mutation, checkout, adversarial authorization test or browser order flow was performed.

## Smallest changes, in priority order

1. **Keep private and consequential operations server-owned.** End preview locally with its public UI event and keep credentials and address out of model context. Treat preview as a state change. Before repairing the uninitialized write flag, require a validated action bound to an authenticated user choice or explicit structured confirmation for consequential changes. Validate selection source, current eligibility, quantity and cart version. Keep checkout independent. Test all four writes, unauthorized proposals, stale selections, preview redaction, replay and two-stage approval.
2. **Make one result authoritative.** Keep full eligible rows server-side. Let the final response select an ordered subset of verified IDs, possibly empty, through a small validated result contract. Bind it to the current turn and filters. Render dish names, prices and cards from the same rows. Emit no cards on no selection, error or invalid IDs. Never infer selection by parsing prose.
3. **Improve the existing read tools.** Share concise MCP field semantics, units, city defaults and available cuisine values. Distinguish dish, restaurant and cuisine matches explicitly. Return a small ranked dish projection with ID, branch, name, price, ETA, spice and relevant verified dietary information. Support bounded menu pagination. Keep catalogue descriptions out. Do not blindly reuse compact, which discards useful alternatives and spice details.
4. **Bound repeat work.** Canonicalize defaults after validation, key by effective filters and active state, reuse identical reads without appending duplicate payloads and stop repeated calls with no new evidence. Keep follow-up filters unless explicitly changed. Defer MCP connection until first dispatch. Select only necessary history fields and use a measured history budget while retaining recent conversational context. Cache static declaration conversion locally. That saves CPU only. MCP sends text and structured copies internally, but only the structured projection goes to Gemini.
5. **Measure before tuning retries.** Record per-turn, step and attempt timing for queue, HTTP through body, status category, retry sleep, MCP connect/call/close, history read, claim and final persistence. Release limiter slots before sleeping. Count successful usage incrementally even on later failure, preserve provider total and component counts separately, and distinguish unknown from zero. Log byte counts and opaque correlation IDs only. Compare these five scenarios with fixed fixtures, including a stocked-city dessert control, before spending more quota.

## Verification record

Node 24.24.0 and pnpm 10.30.0. pnpm typecheck, pnpm lint, pnpm test (including 142 API and seven web tests) and pnpm deploy:build passed. The last command only generates Prisma and compiles shared/API locally. Diagnostics ran from standard input. No production edits, dependency changes, commits, pushes or deployment. No legacy removal or new language rules.
