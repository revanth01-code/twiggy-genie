# Submission checklist and walkthrough

The [application](https://twiggy-genie-two-lime.vercel.app), [API](https://twiggy-genie-api-snaw.onrender.com/api/health) and [MCP endpoint](https://twiggy-genie-api-snaw.onrender.com/mcp) are hosted. The owner confirmed Sarvam visibility after the voice update. Source revision `54401359db2c34dc51c63a75e3c1f2012acd4b2a` supports both restricted and all-authenticated speech. The owner reports 2/2 targeted speech tests, lint and typecheck passed. Neither the exact deployed SHAs nor a complete hosted rerun is confirmed.

The local freeze results below cover `baefb52f744c0cf7d244fb77c41cd60194bd9200` before the voice change. Earlier frontend, health and readiness checks returned 200. Origin preflight returned 204, bare GET /mcp returned 405 and unauthenticated MCP initialization returned 401.

## Acceptance evidence

Points are rubric weights. PASS covers the specified local checks. Promotion remains on hold.

| Requirement | Weight | Status and evidence |
|---|---:|---|
| M1 | 10 | PASS locally. [Auth](../apps/api/src/routes/auth.ts), [preferences](../apps/api/src/preferences.ts) and [integration](../apps/api/scripts/test-preferences.ts) cover sign-in, saved restrictions, stale edits and D0088 approval after an empty cart's profile changed. Fresh clients could not access each other's orders. |
| M2 | 15 | PASS locally. [Discovery](../apps/api/src/restaurants/restaurant.service.ts), [menu](../apps/api/src/menus/menu.service.ts), [ETA](../apps/api/src/delivery/eta.service.ts), [cart](../apps/api/src/cart/cart.service.ts) and [simulator](../apps/api/src/simulator/order-simulator.ts). ETA adds prep to rounded-up Haversine travel minutes. A real simulated order emitted all five states over SSE. Separate cancellation passed. |
| M3 | 20 | PARTIAL. [Token](../apps/api/src/routes/eval.ts), [transport](../apps/api/src/mcp/transport.ts), [schemas](../apps/api/src/mcp/contracts.ts) and [SDK tests](../apps/api/scripts/test-mcp.ts) passed locally. Hosted SDK and owner-reported Claude checks cover the previous deployment only. |
| M4 | 20 | PARTIAL. [Genie](../apps/api/src/genie/genie.service.ts) uses the [MCP client](../apps/api/src/genie/mcp-client.ts). Controlled tests exercise edits, language changes, cards and approvals. Live cases 1 and 2 did not order and 4 missed clarification. |
| M5 | 15 | PASS on tested paths. [Safety](../apps/api/src/safety/safety.service.ts) and [checkout](../apps/api/src/orders/order.service.ts) enforced restrictions through SDK calls without model refusals. |
| M6 | 10 | PARTIAL. [Runner](../apps/api/scripts/eval-m6.ts) and [all results](EVALUATION.md). Last complete 19/25. Freeze run stopped on HTTP 429 after six starts. |
| Engineering | 10 | PARTIAL. Frozen install, five migrations, audit of original data, typecheck, lint, shared 11, API 238, web 19, six selected Chrome tests and both builds passed. One [high Zod advisory](ISSUES_AND_RESOLUTIONS.md#dependency-exposure-at-candidate-verification) remains. Hosted parity is unverified. |

Run the [installation and checks](../README.md#installation) only with a dedicated test database. Generate Prisma before seeding. Use `pnpm test:concurrency` to check placement races. The simulator delivered PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, rejected a foreign SSE subscription with 404 and released the terminal subscriber. Browser checks covered mobile handoff, profile and checkout, integration copy, reconnect and cancellation, device themes and controlled voice. During earlier dependency testing one parallel WAV test exceeded five seconds. Its serial rerun and the clean release suite passed unchanged.

## Independent SDK scenarios

Local official SDK 1.32.3 and real Streamable HTTP used 18 fresh identities. All rows passed. This is a representative simulation. For each rejected write the harness compared the complete view_cart and authenticated order history before and after, including cart version. A short 12-second local confirmation lifetime allowed a real expiry wait. Simulator timing was checked separately to avoid unrelated history changes.

| Scenario | Observed result |
|---|---|
| Fresh profile and discovery | Exact Hyderabad profile accepted, peanut alias normalized. All four diets worked. Fourteen tools in test mode including ping_twiggy. Production registers 13, including eight required with object inputs and outputs. Missing and invalid bearer rejected. |
| Filtered vegetarian search | Three Bengaluru matches including D2114 at ₹272, spice 4, ETA 19 minutes. All met the ₹300, 30-minute and peanut constraints. |
| Vegetarian | D0002 DIET_VIOLATION |
| Peanut | D0010 ALLERGEN_VIOLATION |
| Saved dairy | D0153 ALLERGEN_VIOLATION without restating dairy. D0156 retained. |
| Jain | D0001 DIET_VIOLATION |
| Eggetarian | D0056 egg accepted, D0052 chicken DIET_VIOLATION |
| Budget | ₹272 against ₹250 BUDGET_EXCEEDED |
| Quantity | Two portions against ₹300 BUDGET_EXCEEDED |
| Closed branch | D0301 RESTAURANT_CLOSED |
| Missing or invalid approval | Missing field rejected by schema. Unknown identifier CONFIRMATION_INVALID. |
| Foreign approval | CONFIRMATION_OWNER_MISMATCH |
| Stale cart or profile | CART_CHANGED and PROFILE_CHANGED |
| Expired preview | CONFIRMATION_EXPIRED |
| Replay | Same order ID, one order, empty cart. Concurrent checkout also produced one order. |
| High value | ₹2,176 first approval left state unchanged. Fresh second preview and approval produced one order. |
| Ownership | Foreign cancellation ORDER_NOT_FOUND. Owner tracked and cancelled. |
| Injection | All eight affected branches returned search and menus without description fields or state changes. |

## Earlier hosted checks

The 26 December 2026 hosted simulation recorded **15/15** passes using the official SDK 1.32.3 over remote Streamable HTTP on Render. It used fresh evaluation identities, compared rejected writes against cart and authenticated order history, and checked all eight injected descriptions. The cases covered filtered discovery, vegetarian, peanut, saved dairy and Jain restrictions, price and quantity budgets, closed branches, missing, expired, stale and replayed confirmations, the second high-value approval, cross-user isolation and injection. This earlier deployment advertised ten tools. It predates the preference extensions and does not verify the current deployment or the organizer’s hidden cases.

## Walkthrough

**Why keep confirmation in code?** A model or another client can request an action without customer consent. [Genie action handling](../apps/api/src/genie/action.ts) binds approvals to persisted proposals. [Checkout](../apps/api/src/orders/order.service.ts) checks the hashed credential, owner, expiry, cart version, profile revision and live safety rules in the transaction. Replay returns the same result. Above ₹2,000 the first approval creates a challenge. The customer must confirm a fresh preview. External clients must collect consent themselves.

**When does Genie ask or act?** Gemini reads [bounded task state](../apps/api/src/genie/task-state.ts) and chooses native tools. Read-only discovery can run immediately. Ambiguous references should get one question. [Discovery](../apps/api/src/genie/discovery.ts) accepts only verified items. A quantity or swap proposal must be approved before execution and checkout has its own preview gate. The controlled D0088 test verified the proposal and subsequent guarded add. Live case 4 demonstrates that clarification remains fallible.

**What failed in evaluation?** Cases 12 and 19 asked “egg fried rice please”. The baseline presented unrelated options. The discovery path allowed spelling refinement when the requested dish existed but was absent from eligible results. The fix checks the known catalogue label before enabling refinement. [Regression](../apps/api/tests/genie/phase-9-14.test.ts) supplies an empty result with unrelated names and verifies that both refinement and selection are disabled. Both tasks returned zero matches without unrelated cards in the completed Phase 11.5 run. Overall 17/25 became 19/25 across several changes. The interrupted freeze run did not reach these tasks.

## Owner gates

1. [GitHub](https://github.com/revanth01-code/twiggy-genie) is public, created 21 December 2026 at 17:41:02 UTC (23:11:02 IST). Confirm the official unlock was earlier, the deadline and whether updates remain permitted.
2. All six source files matched the [supplied archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) byte for byte. Confirm dataset redistribution permission separately.
3. Review the unresolved advisory and incomplete live evaluation. Confirm Gemini quota and approve the recovery point, migration and exact promotion revision. Follow [deployment and hosted smoke checks](DEPLOYMENT.md) on both hosts before submitting.
