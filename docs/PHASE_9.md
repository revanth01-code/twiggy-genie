# Phase 9 regression investigation

## Pre-implementation audit at 3491366

| Classification | Component and decision |
|---|---|
| KEEP | Shared commerce guardrails, user-scoped conversation reads, confirmation state machine, typed tool registry, Groq SDK streaming, delivery SSE and turn-local read deduplication. |
| REFACTOR | query.ts normalization and edit distance become stages in one validated interpretation. Preserve aliases and exact safety checks. Refactor menu projections and presentation to share structured results. |
| MERGE | Move action, reference and constraint decisions from genie.service.ts, intent.ts, searchPolicy and preference string checks into the interpretation pipeline. SearchPolicy takes parsed constraints. |
| REPLACE | Static vocabulary arrays, whole-string fuzzy ranking, generic short-query rejection, sentence-level selection and plain-text-only output. Link catalogue phrases and persist typed candidates with source turns. |
| REMOVE | Unconsumed pending-preview types, unreachable model cancellation branch and redundant parsing. Keep actual test coverage and runtime dependencies. jose is used in development and integration scripts. |

The old interpreter stripped time constraints but left the word food, then rejected the entire phrase before inference. The vocabulary contained Veg Manchurian without a standalone Manchurian entry. Neither tiffins nor the breakfast category linked to a catalogue family. The free currency check ran before identifiers. The route defaulted selection verbs to read and passed unstructured prose back to Groq. Restaurant IDs alone could not identify a displayed dish. React printed literal text. No Markdown renderer or actionable candidate payload existed.

Only matching user messages and sanitized assistant event metadata were inspected. The supplied workspace contains the immutable 40-row dataset and historical Phase 8 measurements. No separately named Phase 9 baseline report or evaluator was found. Keep new evidence separate.


## Implementation and boundaries

1. The original message stays in history. query.ts builds a separate Zod-validated frame with normalized text, route, intent, explicit action, entities, constraints, quantity, references and decision evidence. NFKC, punctuation, spacing, Devanagari digits, Hindi and Hinglish aliases are handled before stripping request fillers. The intent module supplies action evidence and permission scopes. It does not extract competing constraints.
2. vocabulary.ts validates dataset labels at startup and indexes IDs, named branches, cuisines, dish names and contiguous phrases. Descriptions never enter the index. Exact matches, aliases and inflections precede unique adjacent-transposition edit matching. The bounded approach reuses the local implementation and avoids a dependency or network call. Very short terms require exact evidence. Ties and uncertain restrictions prompt clarification. Tiffin and breakfast use a disclosed South Indian cuisine approximation because the dataset lacks a meal-period field.
3. Typed IDs and complete display labels are recognized separately. Dish and restaurant names must agree with a pasted ID. Display price is ignored for authorization. Budget, ETA and quantity require separate cues. Unknown negations, suspect restrictions and ambiguous quantities cannot create consent. Exact approval uses the existing confirmation controller.
4. A confident search uses the live restaurant or menu tool. Structured recommendations persist the originating clientMessageId, ordered dish and restaurant IDs and names, price in paise, ETA, filters and explicit constraints. Read only recent assistant events in the owned conversation. Empty results, previews and mutations invalidate previous choices. A card submits a validated source and dish ID. Named, ordinal and cheapest references use these same candidates. Ambiguity, including a tie, requires a choice. Recheck referenced dishes on the current menu and apply cart limits before adding. Standalone ID adds use the existing transactional cart checks. Selection stops at a preview. A quantity edit needs one cart line.
5. Refinements inherit the search and intersect limits. An unrelated discovery starts its own turn filters. Saved profile and active cart restrictions remain in force. The model receives only scoped, schema-validated tools for complex requests. It cannot grant itself authorization. Identical normalized reads share work for one turn. Provider failures can retain eligible results. No uncertain mutation is automatically retried.
6. The web client renders supported text, emphasis, lists, tables and line breaks as React elements, with scrollable tables on mobile. HTML stays inert. Cards use the authenticated chat route. Older text-only history cannot authorize a card.

Removed genie.types.ts after checking consumers. Its two preview and stage placeholders were unused and the stream event type now lives with its consumer. Removed stale literal vocabulary, duplicate constraint parsing, the unreachable model cancellation dispatch and redundant edit guard. Cancellation remains deterministic. No dependency or configuration variable was found unused by all consumers. No package, lockfile, database schema or infrastructure change was required.

### Complexity

Across intent, query, vocabulary, search, preferences, recommendations and genie.service, nonblank lines including comments went from 1,135 to 1,483. Vocabulary shrank from 142 to 47 and intent from 55 to 38. The orchestrator grew from 463 to 518, while direct message and normalized-text pattern checks there fell from five to zero. Typed linkage, validation and context increase overall code size. These counts measure structure, not cyclomatic complexity.

## Evidence

Historical matching assistant events from the existing database are separate from fresh authenticated fixture runs. Values below are tools / recorded tokens / elapsed ms. A zero token counter on an error only means no completed usage was recorded. New deterministic turns made zero inference requests.

| User turn | Historical | New | Observed result |
|---|---|---|---|
| Chinese food within 30 minutes | 0 / 0 / 232 | 1 / 0 / 748 | Chinese search with ETA ceiling |
| manchuryan | 0 / 0 / 133 | 1 / 0 / 724 | Manchurian assumption and search |
| noodles | 1 / 0 / 731 | 1 / 0 / 669 | Explained city absence |
| tiffins | 0 / 0 / 188 | 1 / 0 / 772 | Breakfast proxy search |
| lets go with vada | 0 / 0 / 1221, 1 / 1435 / 2523, 0 / 0 / 1050 | 5 / 0 / 4813 | No repeated discovery. Revalidated, added and previewed |
| Medu Vada · Rs 272 at Dosa Darbar 58 (D1431) | No matching trace | 2 / 0 / 2615 | Added and previewed without checkout |

All three historical selection failures recorded HTTP 400 and GENIE_PROVIDER_ERROR. One completed a search before failing. No historical subtype, rejected arguments, request count or raw provider body establishes a more specific upstream cause. There is no evidence of a 429, quota exhaustion or transport failure in these three traces. The read-only routing and missing structured choice were independently confirmed application defects. Current instrumentation counts actual fetches, records sanitized status, allowlisted category and quota where available, and reports tool names, normalized search arguments, result IDs and timing. Credentials and provider bodies stay out of logs.

For the noodles trace the saved profile was Hyderabad, vegetarian, excluding egg and shellfish, with a ₹1,200 budget. Both the live catalogue and dataset showed zero noodles, Manchurian or Chinese cuisine restaurants there even before user filters. The result count was correct. An explanatory message now distinguishes catalogue absence from eligibility filtering.

A fresh equivalent profile requested Medu Vada from Tiffin Hub 10 under ₹300 within 45 minutes. One menu read returned D0226 in 623 ms. The Vada follow-up used get_menu, view_cart, set_order_constraints, add_to_cart and preview_order. “Make it two” returned BUDGET_EXCEEDED and left quantity unchanged. Multiple matching Vadas prompted a choice. Foreign card selection failed. North Indian under Rs 500, spicy Jain food, breakfast without peanuts, nearby tiffin centres and nearby vegetarian restaurants each took one search with zero inference, in 710, 612, 635, 647 and 718 ms respectively.

### Live Groq comparison

Two engineering runs of “Could you compare nearby vegetarian restaurants for an evening meal and explain the differences?” used fresh accounts. These are within-phase measurements, separate from the historical baseline.

| Run | Search calls | Inference requests | Tokens | Elapsed ms | Follow-up ms |
|---|---|---|---|---|---|
| Initial hybrid | 3 | 4 | 5,344 | 3,925 | 5,087 |
| After refinement | 1 | 2 | 2,683 | 2,475 | 7,550 |

The first two searches used vegetarian as literal query text with different ETA or rating parameters. The third used Indian cuisine. Exact deduplication alone cannot collapse different requests. Normalize the diet slot when already enforced, supply distance and rating, bound the projection and discourage invented filters. “The first one” reached preview with five tools and zero inference in both runs. The second selection was slower. Single samples do not establish a latency distribution.

### Evaluation and reproduction

Keep dataset/intents.json and historical results unchanged. Run pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts for development regressions with the existing test database. Run separately with REPLAY_PHASE9=true for the affected subset or LIVE_PHASE9=true for the limited provider conversation. Use isolated fixture accounts and a free port. The replay uses supplied profiles and a ₹600 default where absent.

The replay covers original rows 3 and 7–40 including repeats. Rows 1, 2, 4, 5 and 6 involve broader actions or judgment outside this deterministic check. The initial run flagged five empty-cart reads emitting cart_updated, with zero checked data violations. After restricting the event to mutations and checking tools, server cart and order state, all 35 affected rows passed. Fifteen produced choices, fifteen had no results and five clarified an empty cart. There were 35 tools, zero inference requests, zero tokens and 22,154 ms combined (633 ms mean). Zero checked violations of city, open status, price, diet or listed exclusions were found. This is a targeted replay of 35 of 40 rows. No complete official baseline score or comparable delta can be claimed.

Node 24.24.0 and pnpm 10.30.0 passed typecheck, lint, 90 tests (80 API, 6 web, 4 shared), web export and backend production build. Controlled Genie integration covered duplicate reads, partial results on simulated 429, forged tools, ownership, replay and approval. Phase 8 integration covered preferences, high value, tracking through delivery and cancellation. All seven browser scenarios passed including a live Groq order and mobile safe rendering and selection without placement.

Remaining limits include a startup vocabulary snapshot that needs a restart on catalogue changes, bounded recent history, partial transliteration and Markdown support, and model variability for complex requests. Live eligibility remains authoritative. No paid service, deployment or automatic commit was used.


The separate MCP integration and concurrency suites passed. The rebuilt local API returned HTTP 200 at /api/ready.
