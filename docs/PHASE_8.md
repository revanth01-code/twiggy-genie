# Phase 8 local acceptance

## Evidence for the reported failure

The saved assistant turn corresponding to “noeth indian” contained three successful search_restaurants results followed by GENIE_RATE_LIMITED. In the streaming execution path that code maps to a provider HTTP 429. Local concurrency rejection happens before streaming. The recorded failure was not a failed MCP result or a step-limit error. The old trace did not retain search arguments, result counts, the response body or quota class. It cannot establish whether those searches were identical, why the model requested each of them, or which request or token bucket was exhausted.

The previous implementation forwarded the raw typo to the model and allowed another search at each step. It had neither turn-local duplicate detection nor a direct catalogue path. The old UI used one busy message for both forms of throttling.

| Same input | Restaurant calls | Reported model tokens | Turn latency | Outcome |
| --- | ---: | ---: | ---: | --- |
| Saved original turn | 3 | 3,870 | 7,594 ms | Rate limited |
| Local acceptance | 1 | 0 | 635 ms | Three eligible options |

The new run used a fresh Bengaluru vegetarian sandbox profile excluding peanuts with a ₹600 budget. The normalized arguments included city Bengaluru, cuisine north indian, diet veg, excluded_allergens [peanut], max_price 600, open_only true, sort rating, page 1 and limit 3. The search took 224 ms, with five matching restaurants overall and R073, R049, R097 on the first page. The assistant displayed “Assuming you meant North Indian.” followed by Aloo Paratha ₹272 (D1803), Jeera Rice ₹184 (D1201) and Chole Bhature ₹228 (D2401). The separate ₹300 test verified the explicit ceiling, original user text and empty cart. These are individual observations with different account and runtime conditions. Turn latency excludes initial authentication, acquisition and final persistence. Provider counts cover completed steps only.

## Interpretation and safeguards

- The checked-in vocabulary comes from the restaurant and dish JSON. A parity test detects catalogue changes. Remove branch numbers and portion suffixes for matching only. Names, prices, availability and IDs in recommendations come from fresh MCP results.
- Collapse whitespace and case, normalize selected Hindi expressions, numerals and currency forms, and look up explicit aliases before fuzzy matching. Use edit distance with adjacent transpositions for short catalogue phrases up to 45 characters. Require a unique closest label, no fuzzy edits below five characters, one edit through 13 and at most two thereafter. The preferred readings include South Indian for south indain, Chinese for chiness, Biryani for biriyani, Paneer Tikka for panner tikka and Masala Dosa for masala dosaa. A dish phrase can match a longer actual menu item. A tie, partial branch family or unknown short dish prompts for clarification.
- Restriction parsing precedes matching. Recognized allergen exclusions accumulate. Budget, ETA and spice ranges intersect active limits and saved diet and allergens remain enforced. Near-miss restrictions such as vegitarian and unclear peanut spellings ask for clarification. Quantity, negation, consent and restriction values are never inferred by catalogue edit distance. These are bounded language rules, so unfamiliar constructions can still require clarification.
- Each turn owns a map of normalized search_restaurants and get_menu promises, including in-flight calls. Different parameters remain distinct. Cart reads bypass it and mutations invalidate it. A model step with no new execution stops the loop. Compact summaries and a shorter history reduce prompt size. Deterministic searches avoid inference entirely.
- Correlate tool names, argument metadata, elapsed time, success, totals and IDs by toolCallId. Mutation secrets and raw provider bodies are excluded. A provider failure after an eligible restaurant search can return a labeled partial result. An error records the HTTP status and recognized quota abbreviation when available. Only eligible reads offer manual retry. No automatic mutation retry was added.

## Preference and delivery evidence

Two delivered Rava Upma orders (D2107, ₹272 each) produced a South Indian preference and a current ₹272 match for “Mera usual order batao.” “Order my usual” added one serving and produced a preview. “Isko do kar do” changed the cart to two. A combined edit and confirmation did not place an order. A new gluten exclusion and then a ₹200 budget each blocked the earlier choice. A separate user had no inferred history. A cancelled order did not create a preference. Closed restaurant rejection also has a deterministic policy test.

Preferences read at most 30 delivered orders belonging to the authenticated user. Signals include frequency by dish, restaurant and cuisine, latest repeat, recent order count and the middle half of spend. Ties favor recent selections. A usual needs a repeat. Last-time answers are historical. The previous dinner shortcut uses the latest delivery as a disclosed proxy. Current restaurant, city, cart restaurant, remaining spend and menu eligibility must permit a usual. There is no model-facing history query or separate preference store.

The integration run opened an authenticated stream, rejected a foreign subscription, disconnected, checked listener cleanup, reconnected and observed PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. A new terminal subscription returned DELIVERED and ended. A separate high-value ₹2,045 checkout required both “Order confirm kar do” and “ऑर्डर कन्फर्म कर दो”. Track my order and Cancel my order executed track_order and cancel_order. Foreign cancellation was rejected. CANCELLED ended the stream.

The simulator persists each transition and history entry atomically. REST, MCP and Genie share post-commit notifications. A listener buffers concurrent changes while fetching the owned snapshot. The server suppresses stale history lengths. Clients reconnect with fresh snapshots after one, two and four seconds, then offer manual recovery. No background polling, keep-alive requests or model calls drive status. The single-instance design does not distribute events across processes.

The profile already stored the address. Authentication projections, delivery location and the checkout reconstruction lost it. The test checked the same street address in the preview and persisted order and verified that an address change invalidated approval. ETA remains estimated and fallback coordinates do not imply street-level geocoding.

## Live language and browser verification

For “Bhai 300 ke andar kuch spicy veg mangwa do.” the first live turn searched and asked another question (3,713 tokens, 3,994 ms). Narrowing the menu alone still stopped short (1,312 tokens, 3,895 ms). The final path recognizes the explicit delegated selection, prefilters a small menu, exposes only add_to_cart for one serving and rejects any ID outside that menu. The model gets one selection step. This permission does not extend to checkout.

A fresh live request executed view_cart, set_order_constraints, search_restaurants, add_to_cart, view_cart and preview_order. Groq used 754 input and 437 output tokens, 1,191 total, with 6,936 ms measured turn latency. It selected Kadai Paneer (Regular), D1815 at R073, ₹272, vegetarian, spice 4, listed dairy. No placement occurred. The deterministic provider fixture also proposed D9999 and verified that MCP never received an add for it.

The first browser pass caught over-compression of selected menu data. The model asked to see spice and allergen information even though get_menu had filtered on those restrictions. The selected menu now retains that evidence. The general restaurant summaries remain compact. The rebuilt API and the local static app then completed the same browser flow. The ₹272 Mysore Masala Dosa preview used 837 input and 362 output tokens in 7,928 ms across six MCP calls. “Make it two” produced a ₹544 preview with 791 input and 62 output tokens in 3,529 ms across four calls. The separate approval made one place_order call, consumed zero model tokens and took 2,116 ms. The mobile chat receipt displayed the saved test address separately from the city-centre ETA estimate.

Voice controls detect browser recognition and synthesis separately. Dictation starts on activation, supports en-IN and hi-IN, stops on tab hiding or unmount and appends only to the draft. Users must explicitly send it. Read-aloud can be stopped. Recognition may use vendor services. The application stores no audio. The browser suite controls the recognition interface to verify denied access, language selection, editable consent text and manual submission of a corrected query. Actual microphone recognition, language accuracy and audio playback are unverified.

The time-of-day shortcuts use Asia/Kolkata and real Idli Sambar, Veg Thali, Pav Bhaji or Dal Makhani queries. They fill a draft and current eligibility is resolved only on submission.

## Reproduction

Use Node 24.24.0 and pnpm 10.30.0, the existing environment and a free loopback port. Run Prisma-generating commands sequentially. Stop other local simulators before lifecycle testing. The integration scripts use fresh sandbox users and simulated orders. The browser suite uses fresh application accounts and simulated checkout.

```powershell
pnpm db:verify
pnpm typecheck
pnpm lint
pnpm test
pnpm test:concurrency
pnpm test:mcp
$env:PORT = "4397"
$env:ENABLE_GENIE = "false"
pnpm test:genie
pnpm --filter @twiggy/api exec tsx scripts/test-phase8.ts
pnpm deploy:build
pnpm build:web
```

For opt-in live verification set LIVE_HINGLISH=true for a separate run of test-phase8.ts. Start the production API on port 4000 with Genie enabled, serve apps/web/out on localhost port 3000 and follow [the browser instructions](FRONTEND.md). LIVE_GROQ=true includes two real browser inference turns. Set SHOTS_DIR to ../../temporary/phase8-shots to keep Phase 7 screenshots intact.

## Final local results and scope

| Check | Outcome |
| --- | --- |
| Database verification, typecheck and lint | Passed |
| Source tests | 60 passed, comprising 50 API, 6 web and 4 shared, up from 38 |
| Concurrency, MCP and deterministic Genie suites | Passed, including provider 429 after a successful search and normalized duplicate proposals |
| Focused Phase 8 integration script | Passed with real database, MCP, simulator and controlled inference boundary |
| Live Hinglish verification | Passed on the revised selection flow |
| Production API build and web static export | Passed. Verified apps/web/out/index.html |
| Playwright on local Chrome | Final run passed all 6 workflows in 2.6 minutes, including live Groq and controlled speech tests |
| Whitespace check | git diff --check passed |

The changes span the Genie service, query and memory helpers, shared event schemas, authenticated user projections, order service and simulator, restaurant and menu filtering, chat and tracking UI, browser speech, fixtures and documentation. No package, lockfile, database migration, reseed, real payment or paid service change was needed.

Ready for a separate Phase 9 local evaluation. The 40-intent evaluation and public deployment were deliberately left out. Free-tier inference can still return 429 and hosting suspension can interrupt streams. A real Render restart and real speech services were not exercised. The prior isolated evaluation-token 500 did not recur during this verification and remains unattributed. Its public, unauthenticated, unthrottled fresh-user contract was left unchanged.
