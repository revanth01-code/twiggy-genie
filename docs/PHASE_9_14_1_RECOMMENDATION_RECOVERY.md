# Phase 9.14.1 · Recommendation recovery

26 December 2026 · Local verification only · Manual acceptance pending

## Findings

The 11:50:14 Chennai turn sent `query=spicy`, `match=dish`, `cuisine=north indian`, veg, minimum spice 3, maximum ₹250, open only, rating sort, page 1 and limit 3. Search took 333 ms and returned zero. The old empty selector accepted syntactically plausible IDs before the availability check raised `ACTION_REJECTED`. The rejected raw ID was not logged.

Real MCP replay separated two causes. Removing just the literal query still found no open branch. Including closed branches exposed only R078. Removing only cuisine left a literal miss with 19 eligible names. Removing both returned eight branches. These were diagnostic comparisons. Production refinement never drops cuisine or changes the filters.

The previous selector discarded conversational text. The workspace hides the backend's dish lines when rendering cards, leaving no introduction. A live follow-up also omitted minimum spice after an empty turn and returned one spice-2 dish among six.

## Changes

- Restaurant search and MCP contracts distinguish no open branch in scope, no eligible dish and a literal miss. Only a literal miss can offer up to 20 eligible names. Gemini can retry once by key. MCP rechecks availability under the same filters. A scope miss alone cannot prove citywide unavailability.
- Discovery accepts a nonblank message and up to six distinct IDs from the current eligible page. Empty pages offer only a message. Invalid selections get one correction within the loop budget, then a factual zero-selection status without cards. The backend generates dish details and cards from the same ordered records. Approval, checkout and mutation rules are unchanged.
- The latest assistant turn supplies validated search limits even after zero results. Explicit new search fields can replace defaults. Profile and cart checks still apply. The immediate prior list is sent once in structured form, retaining the introduction. Search results carry eligible names once and the refinement schema uses short keys.

Changed API files include `src/genie/{discovery,genie.service,tool-loop}.ts`, `src/mcp/{contracts,server}.ts`, `src/restaurants/restaurant.service.ts` and `tests/genie/phase-9-14.test.ts`. No frontend, model, dependency or deployment changes in this phase.

## Gemini observations

Eleven live HTTP requests across five synthetic turns returned 200. Times are application turn measurements. The manual baseline is a similar request, not a controlled benchmark.

| Turn | Input | Output | Total | MCP searches | ms | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Manual North Indian baseline | 2444 | 136 | 2580 | 1 | 2536 | Rejection |
| Initial veg biryani | 1429 | 110 | 1539 | 1 | 3595 | Clarification |
| North Indian follow-up | 1376 | 88 | 1464 | 1 | 2579 | Clarification, no cards |
| Biryani follow-up before limit carryover | 1918 | 135 | 2053 | 1 | 3709 | Introduction and six cards, one below prior spice minimum |
| Schema-only name choices | 1471 | 112 | 1583 | 1 | 2445 | Clarification |
| Indexed alternatives | 2318 | 186 | 2504 | 2 | 2901 | Zero then four branches, test cap before completion |

Gemini reports request-level tokens. Serialized bytes measure components separately. The system instruction used 313 bytes. Initial tools used 3,436 bytes, with initial conversation contents of 99, 420 and 642 bytes across the first three turns. Final recovery tools shrank to 597 then 493 bytes. Function responses used 366 and 849 bytes. The last request retained both for protocol continuity. Recovery adds inference cost. These samples establish no latency improvement.

## Verification and release limits

Workspace typecheck, lint, 180 tests (169 API, 7 web, 4 shared) and local API and web builds passed. API typecheck and affected-file lint also passed after the final schema change.

Five controlled scenarios passed against real MCP with simulated Gemini. They covered the manual miss, typo correction to ₹228 Paneer Biryani D2676, invalid ID recovery, an empty Chennai sweet search and Bengaluru Fruit Custard D0753. A second run also forced an invalid ID after refinement and recovered on the fourth provider step. No live checkout or mutation was attempted.

The last live harness blocked requests beyond three and the application returned `GENIE_PROVIDER_ERROR` without publishing cards. The third response's raw arguments were not captured, so the reason for needing another step is unconfirmed. Verify the complete live refinement, follow-up spice limits and visible introductions in the browser before release. Natural prose still needs human review. The eligible name sample can omit alternatives, and defaults from an immediately preceding search can carry into a new topic. No new browser run in this phase.
