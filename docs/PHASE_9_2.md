# Phase 9.2 · Dialogue and loading verification

Local Windows acceptance on 24 December 2026 with Node 24.24.0, pnpm 10.30.0, existing Neon, simulated orders and the configured free Groq account. The baseline was the compiled working tree including the local 9B changes. No Render traffic, migrations or new infrastructure. The 40 evaluation intents remain separate and unchanged.

## Research and decisions

- [Rasa CALM](https://rasa.com/docs/learn/concepts/calm) separates language commands from controlled flows. [Dialogflow CX parameters](https://docs.cloud.google.com/dialogflow/cx/docs/concept/parameter) illustrate typed values and replacement. A Zod frame and a small pending parameter cover the discovery flow here. Arbitrary model parameters cannot alter a profile or grant consent.
- [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence) associates checkpoints with threads. Twiggy can resume from the latest persisted assistant event in the authenticated conversation. This avoids another store but depends on event validation and explicit expiry at topic boundaries.
- [Anthropic’s workflow guidance](https://www.anthropic.com/research/building-effective-agents) favors measuring simple compositions and giving tools clear interfaces. Keep the existing bounded tool loop for difficult requests. A universal model call adds a provider failure mode even when only a number changed.
- [Swiggy MCP manifest](https://github.com/Swiggy/swiggy-mcp-server-manifest) and the [community Food Agent](https://github.com/Nightfury2062/food-agent-swiggy) illustrate the distinction between discovery, cart state and explicit confirmation. Reuse the existing authenticated MCP contract and transactional checks. Model context is advisory. No third-party tool, implementation or login was imported.
- [MultiWOZ](https://github.com/budzianowski/multiwoz) motivates tracking goal values across turns. [τ-bench](https://github.com/sierra-research/tau-bench) motivates outcome checks against stored state. Measure complete dialogues and individual commands separately and check carts, orders and candidates. This small local study is neither benchmark's official evaluation.
- [React effect guidance](https://react.dev/learn/you-might-not-need-an-effect) favors handling explicit actions in their handlers and using effects for synchronization. Invalidation now follows the operation. This requires explicit reconciliation after an uncertain write.
- [Groq structured outputs](https://console.groq.com/docs/structured-outputs) lists strict JSON Schema support for gpt-oss-20b. The separate AI SDK experiment used Output.object, strictJsonSchema, a Zod command, no retries and a 512-token output bound. Eleven responses validated. One HTTP 400 had no established underlying cause. Native support does not guarantee every request succeeds.

## Comparison

Five frozen discovery dialogues in apps/api/scripts/dialogue-cases.ts gave 12 turns, including seven follow-ups. Each run used a new Bengaluru vegetarian evaluation account with ₹1,200 budget and peanut exclusion. A new conversation started each dialogue. The observed user reports were replayed separately. No expected output was included in the model prompt. One task requires every turn to succeed. A turn requires the correct discovery target or clarification and the requested temporary budget and ETA for a search. A question on the incomplete budget counts as clarification even if phrased broadly. The continuation metric includes topic switches. It measures the current action and slots, excluding latent state on completed searches.

| Run | Tasks | Intent and slots | Follow-ups | Extra questions | Tools | Inferences | Reported tokens | Mean ms | Provider errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A · existing hybrid | 0/5 | 5/12 | 2/7 | 6 | 5 | 1 | 1,166 | 1,432 | 0 |
| B · model commands | 3/5 | 10/12 | 6/7 | 1 | 9 | 12 | 6,534 known | 1,168* | 1 HTTP 400 |
| C · stateful hybrid, first run | 4/5 | 11/12 | 7/7 | 1 | 10 | 0 | 0 | 2,034 | 0 |
| C · regression replay | 5/5 | 12/12 | 7/7 | 0 | 11 | 0 | 0 | 2,010 | 0 |

Intent alone (search versus clarify, failure counted incorrect) was 6/12 for A, 10/12 for B, 11/12 for C and 12/12 on replay. The stricter joint column also requires the applicable target and limits.

A and C measure local chat request through SSE completion, including persistence. B directly executed one validated search or clarification per turn without chat persistence. *B latency and usage only cover the 11 returned commands. Their inference time totaled 6,602 ms. The failed first turn of dialogue three was counted as a failure. The run resumed at the topic change with no previous state. B unnecessarily clarified a currency change and set a stray pending budget on its last successful dessert search. A dropped the earlier ₹450 limit on an ETA refinement and issued a generic search. No equivalent dropped limit was seen on completed B or C searches. No cart items or orders resulted in any run. The verification replay separately checked all 29 candidate occurrences against database dish prices, diet, peanut exclusion, open restaurant, city and requested cuisine, plus returned ETA and price against requested ceilings. Zero violations in those checks. ETA was not recomputed independently.

C initially left a stray letter after splitting an English contraction. After general contraction normalization, the same set passed. The last row reuses the same development set after examining failures and cannot establish unseen accuracy. C executes more useful searches than A. Each resolved discovery used one tool, pending questions used none. There is no demonstrated overall speedup. The baseline includes several inexpensive clarifications where C completes a search. Neither a larger model stack nor a new dependency is justified by these small single runs.

## Reproductions and selected design

| Separate local input | Compiled baseline | Compiled C |
|---|---|---|
| chiness fod under 400 | Unknown two-word dish, 937 ms | Disclosed Chinese, 3 options, 1,899 ms |
| Chinese under 400 → for 800? | Asked serving count, 1,055 ms | Disclosed ₹800, same cuisine, 2,122 ms |
| North Indian under → 500 | Asked for units twice, second 1,280 ms | Asked for budget then returned 3 North Indian options, second 2,015 ms |
| kuch sweet dikaho 1000 ke ander | Restriction question, 1,311 ms | Desserts under ₹1,000, 1,958 ms |
| I need sweet / anything sweet | Unknown dish / branch question, 1,471 / 1,011 ms | Desserts, 1,747 / 1,864 ms |
| I want something good | Unknown dish, 1,071 ms | Open eligible search, 2,067 ms |

The earlier phrase linker retained misspelled filler, the serving parser claimed “for” before inspecting the prior price, and questions carried no typed state. Missing transliterations left an unparsed restriction. “Sweet” could trigger a partial restaurant-name match. The old history scan could cross intervening answers. Raw diet keys were visible on additional cart restrictions. That display path is fixed and the model prompt names the four supported labels. The exact earlier incorrect model wording was unavailable, so attribution to the model remains unverified.

**KEEP** the real catalogue index, bounded edit distance, safety checks, per-turn search deduplication, MCP authorization, live eligibility, optimistic conversation claim, deterministic approval and checkout, SSE reader and bounded order retries.

**REFACTOR** query interpretation to normalize contractions, filler, Hinglish and dessert concepts before linking, and recognize broad preference requests. Match an explicit cuisine correction only when its rejected side is a known cuisine. Keep unresolved negations and safety terms on the clarification path. Restrict read-only model history to the current turn or a short related exchange. Complex commands still use scoped, validated AI SDK tool arguments. No second production parser.

**MERGE** pending budget, minutes or servings and the discovery scope into the existing validated recommendation event. A pending question has no selectable items. Keep the original message unchanged. A bare number fills a typed parameter. Otherwise require units or contextual evidence. Above the 20-serving maximum, a framed price refinement after an explicit price uses a disclosed budget assumption. A replacement affects only temporary discovery limits. Saved profile and cart checks still run. Retain prior choices on ambiguous selection and stop at the latest completed assistant answer.

**REPLACE** blanket workspace reloads with per-resource invalidation and in-flight GET sharing within one client. **REMOVE** the previous-chat fallback on New chat, the busy-dependent voice remount and unconditional post-action loading and stream clearing. No files, packages, configuration keys or required features were removed. The isolated B harness is research-only.

## Browser observations

Playwright captured API GETs after login, two independent discoveries and New chat. The baseline effect depended on busy, user, uncertainty, revision and route. Reset briefly selected the old ID before the route effect caught up. The extra requests were caused by these transitions. No focus refresh or interval polling was found in this path.

| Step | Before | After |
|---|---|---|
| Login | history, cart | history, cart |
| First discovery | history, cart, detail | history, detail |
| Second discovery | history, cart, detail | detail |
| New chat | history, cart, old detail, history, cart | none |
| Total GETs | 13 | 5 |

The browser test holds creation until the optimistic message appears and checks the old message, new message and cart during detail reconciliation. Cart actions consume returned state. Placement invalidates cart. Uncertain completion reconciles history, cart, thread and latest orders with no write retry. Dependent actions wait for authoritative state while navigation remains available. Stale detail, menu and order requests are aborted. Normal GETs coalesce until settlement or a write. Tracking teardown cancels fetch and backoff on navigation, with three retries at 1, 2 and 4 seconds and a manual recovery message.


## Backend timing

A separate loopback SDK sequence recorded wall time around each operation, opt-in Prisma query events and transport timing in milliseconds. An empty pool took 545 ms to check out its first connection, the immediate warm checkout rounded to 0 ms. This is a probe of the application pool, not a decomposition of every SQL statement. Initialization took 174 ms with two identity reads (77.6 and 69.4 ms) and discovery took 168 ms. SQL totals sum Prisma event durations including network time and can exceed elapsed time when queries overlap.

| Tool | Wall ms | JWT ms | Identity ms | SQL count | SQL ms |
|---|---:|---:|---:|---:|---:|
| get_menu | 330 | 0.19 | 89.55 | 4 | 309 |
| view_cart | 151 | 0.20 | 65.48 | 2 | 134 |
| set_order_constraints | 452 | 0.15 | 72.30 | 4 | 285 |
| add_to_cart | 1088 | 0.22 | 78.60 | 12 | 984 |
| preview_order | 1819 | 0.18 | 105.28 | 9 | 1732 |
| place_order | 1795 | 0.17 | 99.10 | 18 | 1736 |
| track_order | 483 | 0.18 | 67.90 | 4 | 543 |
| cancel_order | 657 | 0.24 | 64.40 | 8 | 592 |
| search_restaurants | 518 | 0.24 | 61.59 | 4 | 482 |
| update_cart | 705 | 0.13 | 74.94 | 5 | 546 |

In a separate in-process chat trace, search / price refinement / missing time / numeric answer took 1,449 / 1,462 / 993 / 1,551 ms. Each search had 18 Prisma events and the question had 11. Summed SQL time was 1,205 / 1,286 / 826 / 1,367 ms. Assistant persistence alone took 265 / 285 / 305 / 391 ms including the transactional release of the turn. Tool counts were 1 / 1 / 0 / 1. No inference occurred. The contextual choice integration recorded 3,752 ms before persistence for menu revalidation → set constraints → add → preview. These operations have different responsibilities. None repeats a search. Direct displayed selection recorded 2,847 ms for add and preview.

Overlapping independent cart policy loading and initialization produced 2,265 / 1,766 / 1,268 / 1,985 ms on another run with a 507 ms identity lookup. Workload and database variance prevent attributing the difference to concurrency. Removed the experimental overlap since it did not demonstrate a gain. Keep identity checks, transaction boundaries and fresh commerce state. Catalogue vocabulary already uses immutable labels. No user cache was added.

## Reproduction

Use the project runtime with the usual private configuration and an isolated local API. Run the following from the root. The comparison requests live inference and creates sandbox accounts. Do not run multiple simulators during delivery tests.

- Run pnpm deploy:build and start the local build with Genie enabled on port 4400. Set PORT=4400 for the client. Run pnpm --filter @twiggy/api exec tsx scripts/profile-dialogue.ts with VERIFY=true for regression assertions, or OBSERVED=true alone for the separate manual examples.
- Run pnpm --filter @twiggy/api exec tsx scripts/compare-commands.ts for the discovery-only model experiment. A new run consumes quota and may yield different commands.
- For timing use a free local PORT with MCP_QUERY_TIMING=true, MCP_DIAGNOSTICS=true and ENABLE_ORDER_SIMULATOR=false. Run pnpm --filter @twiggy/api exec tsx scripts/measure-mcp.ts. Set DIALOGUE_TIMING=true and ENABLE_GENIE=true to profile the four conversation turns in a separate process. Only retain operation names, elapsed times, counts and sanitized failure categories.
- For browser testing use the static export configured for the isolated local API, served on localhost port 3000. Run pnpm --filter @twiggy/web test:browser with LIVE_GROQ=true for the live order case.


## Acceptance and limits

- Local verification passed database verification, lint, typecheck, 109 unit tests (98 API, seven web and four shared), production API compilation and static frontend export. The final compiled replay after removing the overlap again passed 5/5 dialogues, 12/12 turns and 29 candidate checks. Mean elapsed time was 2,609 ms with the simulator enabled, 11 tools and zero inferences. Keep this run separate from the earlier comparison.
- MCP SDK, external HTTP against the local build, concurrency, Genie, Phase 8 and Phase 9 context integrations passed across runs. One initial SDK run reported a generic error, a Phase 8 order read returned HTTP 500 and a Genie high-value interruption run ended before the expected placement event. Sequential reruns passed. The root causes remain unconfirmed. The MCP harness now distinguishes static assertion names from private SDK errors. No timeout was increased, failed case dropped or purchase retried automatically.
- The browser suite passed live Groq ordering, double click protection, tracking navigation with one peak active listener and zero after leaving, a simulated quota error, interrupted placement with one order, stale preflight, cancellation, isolation, voice, mobile selection and network counts. The first run passed seven of eight scenarios. The history assertion matched three “Preview order” chat messages while opening Orders because Playwright used substring matching. The test now requires the exact “View order” link.
- The comparison covers discovery and refinement only. It cannot predict arbitrary conversation accuracy or external assistant behavior. The Phase 9B external AI clients were not recertified. A native model error and intermittent integration failures remain operational risks. The saved profile remains authoritative even when a higher temporary price is requested. Ambiguous numeric answers outside typed scope and ambiguous exclusions still need clarification. No official evaluation score was generated.

