# Issues and Resolutions

## Resolved

### Phase 10.4 · Chat tracking after a disconnect

Chat previously replaced the last known state with a pause message and required leaving the chat to recover. A client now shares one stream per order, retains the latest snapshot during bounded retries and provides an inline reconnect button. Cancellation ends the timeline. Controlled stream tests cover session isolation and retry cleanup. Chrome verified reload with duplicate receipts.

### Phase 10.3 · Search scope and recommendation recovery

A live switch to dessert inherited a previous spice restriction. A later ranking request lost its spending limit when Gemini marked the same catalogue query as new. The local tool schema now requests scope, and re-ranking the same structured target retains limits unless corrected. Profile and active cart restrictions are always applied by commerce. A selected card binds the add proposal to its verified ID. The first live run stopped before a write. The next completed a ₹148 order after independent cart and checkout approvals. The last read-only check retained the ₹300 limit. A model can still choose a different target or misinterpret a preference.

Repeated unsupported numeric claims previously discarded valid choices. A bounded retry can now retain validated cards and safe sentences without forwarding unverified prices. If no sentence survives, the verified details may appear alone. Private proposal versions remain available for revalidation and are omitted from public chat and history.

### Genie real-Groq loopback verification
- **Issue:** Phase 6 required real MCP-loopback and direct Groq evidence.
- **Root cause:** The agent was not yet implemented or verified.
- **Affected components:** Genie service, loopback MCP client, Groq provider and SSE usage reporting.
- **Permanent solution:** Added direct Groq provider, request-scoped MCP client, safe usage SSE events and a repeatable `test:genie` script.
- **Regression test:** `pnpm test:genie` with deterministic and optional real-Groq execution.
- **Verification:** Real run used `openai/gpt-oss-20b`, 4,225 input tokens, 525 output tokens, 1 MCP tool call and 3,064 ms latency.
- **Status:** Resolved.

### Genie implementation dependency mismatch
- **Issue:** The repository had no AI SDK or Groq provider dependencies and no Genie persistence.
- **Root cause:** Phase 6 had not yet been implemented.
- **Affected components:** Agent API, MCP loopback, streaming and conversation state.
- **Permanent solution:** Added stable AI SDK 7.1.18 and direct Groq provider 4.0.101, additive conversation models and server-side confirmation logic.
- **Regression test:** Deterministic Genie unit tests and real-Groq test script.
- **Verification:** Pending final rerun.
- **Status:** Implemented and verified with deterministic tests plus one real Groq run.

### Concurrent Genie test and Prisma generation
- **Issue:** The Genie test could not resolve the generated Prisma `client.js` while the deploy build simultaneously cleaned and regenerated it.
- **Root cause:** Parallel commands mutated the same generated output directory.
- **Affected components:** `pnpm test:genie`, Prisma generation and deploy build.
- **Permanent solution:** Root `test:genie` generates and builds shared dependencies before starting the API test; quality gates remain sequential.
- **Regression test:** `pnpm test:genie`.
- **Verification:** Pending rerun after sequential generation.
- **Status:** Resolved pending verification.

### Startup recovery database unavailability
- **Issue:** Simulator startup could fail during a temporary database outage and leave recovery dependent on a later order event.
- **Root cause:** Startup recovery had no bounded retry after the HTTP listener started.
- **Affected components:** Order simulator startup.
- **Permanent solution:** Added three bounded startup recovery retries at five-second intervals, with a stop guard and no continuous idle polling.
- **Regression test:** Simulator unit tests and deployment startup verification.
- **Verification:** Local production startup, readiness and simulator recovery passed after bounded recovery was added. A forced Neon outage was not injected.
- **Status:** Implemented and startup-verified; outage recovery is not fault-injection-verified.

### Deployment live Neon verification blocker
- **Issue:** Earlier final-verification attempts timed out while opening Neon connections and running database-backed checks.
- **Root cause:** The failures were intermittent and consistent with cold-connection/provider availability, but the original MCP request timeout's cause was not established. Switching to Node 24 alone is not evidence of a database root cause.
- **Affected components:** Live database and MCP integration verification.
- **Permanent solution:** Database pool remains bounded, startup is liveness-first with readiness separation, and simulator startup recovery has bounded retries.
- **Regression test:** `pnpm db:verify`, `pnpm test:concurrency`, `pnpm test:mcp`, public smoke script.
- **Verification:** On Node 24.24.0, sequential `pnpm db:verify`, `pnpm test:concurrency` and two independent `pnpm test:mcp` runs passed. The original MCP timeout did not recur. No public Render URL was available for public smoke verification.
- **Status:** Local database/MCP verification passed; original timeout attribution and public verification remain unresolved.

### Production entry point mismatch
- **Issue:** The API `start` script referenced `dist/server.js`, but TypeScript emitted `dist/src/server.js`.
- **Root cause:** The API `tsconfig.json` preserves the package-relative `src` directory under `dist`.
- **Affected components:** Render and local production startup.
- **Permanent solution:** Updated `start` to `node dist/src/server.js` and added verified `deploy:build`/`deploy:start` scripts.
- **Regression test:** Local production health, readiness and evaluation-token checks.
- **Verification:** `pnpm deploy:build` and `pnpm deploy:start` passed.
- **Status:** Resolved.

### Prisma generated directory repeated-generation conflict
- **Issue:** Repeated `pnpm db:generate` and deploy builds produced an `EEXIST` conflict under `apps/api/src/generated/prisma/models`.
- **Root cause:** The generated Prisma output directory was retained between generations and had to be reconciled as a clean generated artifact.
- **Affected components:** Prisma generation and deployment build.
- **Permanent solution:** `db:generate` removes only `apps/api/src/generated/prisma` before running Prisma 7 generation; generated artifacts remain ignored and are never committed.
- **Regression test:** Repeated `pnpm deploy:build` and clean generation checks.
- **Verification:** Repeated Prisma generation during the Linux `pnpm deploy:build` and `pnpm test` sequence passed without `EEXIST`.
- **Status:** Resolved and verified.

### Phase 4 concurrency and MCP coverage
- **Issue:** The prior report lacked automated checkout/cart/profile concurrency tests and exposed only `ping_twiggy`.
- **Root cause:** The Phase 4 implementation completed without the mandatory concurrency gate, and MCP registration remained limited to the transport spike.
- **Affected components:** Order confirmation, cart mutations, profile updates, MCP transport and tool discovery.
- **Permanent solution:** Added serializable database race coverage using isolated sandbox users and real catalogue fixtures, plus the ten-tool MCP registration reusing existing services.
- **Regression test:** `pnpm test:concurrency` and `pnpm test:mcp`.
- **Verification:** Concurrency script passed same/different confirmation, cart/profile/budget races, concurrent budget additions and cross-restaurant mixing; official MCP client passed tool discovery and commerce workflow.
- **Status:** Resolved.

### MCP update_cart union schema
- **Issue:** MCP Inspector exposed `update_cart` with an empty input schema because a Zod discriminated union was registered as the SDK input shape.
- **Root cause:** MCP SDK JSON-schema conversion did not expand the union for the tool-discovery representation.
- **Affected components:** `update_cart` MCP input schema.
- **Permanent solution:** Expose explicit operation fields in the tool input and validate them with the existing discriminated union in the callback.
- **Regression test:** MCP Inspector tool discovery and official MCP client tests.
- **Verification:** Inspector showed `operation`, `dish_id`, `quantity`, `old_dish_id` and `new_dish_id` fields.
- **Status:** Resolved.

### MCP/internal conflict mapper syntax
- **Issue:** A new recognized Prisma conflict mapping block produced a TypeScript/esbuild syntax failure.
- **Root cause:** The conflict block was inserted inside the Zod branch instead of as a sibling branch.
- **Affected components:** MCP error mapping and MCP integration tests.
- **Permanent solution:** Corrected branch structure and added recognized `P2034`/`P2028` mappings to stable validation responses.
- **Regression test:** MCP official client suite and lint/typecheck.
- **Verification:** MCP suite passed after correction; lint passed.
- **Status:** Resolved.

### Neon cold-start verification contention
- **Issue:** Parallel integration processes could expose Neon cold-start and interactive transaction timeout symptoms.
- **Root cause:** Concurrent cold database processes competed during compute resume; no permanent timeout increase was used.
- **Affected components:** Concurrency script and MCP integration script.
- **Permanent solution:** Warmed pool with a read-only query, stopped stale processes and ran database/MCP/concurrency gates sequentially.
- **Regression test:** `pnpm db:verify`, `pnpm test:concurrency`, `pnpm test:mcp`.
- **Verification:** Final sequential runs passed after stale process cleanup and database warm-up.
- **Status:** Resolved.

### Shared package declarations were emitted under the wrong directory
- **Issue:** API imports could not resolve `@twiggy/shared` declaration files.
- **Root cause:** The shared package `tsconfig.json` used an output layout without a matching package declaration entry.
- **Affected components:** Shared package build, API typecheck.
- **Permanent solution:** Set `rootDir` to `src` and preserve `dist/index.d.ts`/`dist/index.js` exports.
- **Regression test:** Shared package Vitest suite and workspace typecheck.
- **Verification:** Workspace typecheck passed.
- **Status:** Resolved.

### Neon verification could encounter cold-start connection timeouts
- **Issue:** Database verification and migration commands occasionally timed out while Neon resumed compute.
- **Root cause:** Provider cold-start/network timing, not a destructive database state or migration reset.
- **Affected components:** Neon-backed scripts and live verification.
- **Permanent solution:** Retain direct URLs for migrations, pooled URLs for application traffic, and retry verification only after connectivity recovers. No timeout or retry count was increased to hide application failures.
- **Regression test:** Live `db:verify` and migration deploy checks.
- **Verification:** Migration deploy and database verification passed after compute recovery.
- **Status:** Resolved.

### MCP order placement did not wake the simulator
- **Issue:** Orders placed through MCP could remain asleep until another event, unlike orders placed through REST.
- **Root cause:** Simulator wake-up was coupled to the REST route instead of the shared order-placement service.
- **Affected components:** MCP and REST order lifecycle.
- **Permanent solution:** Wake the simulator after a newly committed order in the shared order service; remove the route-specific duplicate wake-up.
- **Regression test:** Official MCP test asserts a newly placed order wakes the simulator.
- **Verification:** Two independent final `pnpm test:mcp` runs passed, including simulator-dependent order verification.
- **Status:** Resolved.

### Simulator recovery used a detached Fastify logger method
- **Issue:** Production startup recovery threw a `TypeError` before logging/scheduling recovered simulator work.
- **Root cause:** A logger method was detached from the Fastify logger instance and invoked without its receiver.
- **Affected components:** Production server startup and order simulator recovery.
- **Permanent solution:** Call `app.log.info` / `app.log.warn` through the logger instance.
- **Regression test:** Local `pnpm deploy:start` readiness/recovery check.
- **Verification:** Production startup and `/api/health`, `/api/ready` and authentication checks passed.
- **Status:** Resolved.

### Concurrent MCP test flows shared cart state
- **Issue:** Concurrent integration workflows could interfere through a shared user and cart, producing test-order dependence.
- **Root cause:** The test harness reused one identity for independent concurrent flows.
- **Affected components:** MCP integration test reliability.
- **Permanent solution:** Give concurrent MCP workflows separate users and isolated carts.
- **Regression test:** `pnpm test:mcp` concurrent client workflow.
- **Verification:** Both independent final MCP runs passed.
- **Status:** Resolved.

### Public MCP smoke script could not resolve the API-only MCP SDK
- **Issue:** The root-level public smoke script could not resolve the MCP SDK dependency during workspace execution.
- **Root cause:** The script ran outside the API package that owns the SDK dependency.
- **Affected components:** Public smoke test command.
- **Permanent solution:** Place the script under `apps/api/scripts` and delegate the root command to the API workspace package.
- **Regression test:** Workspace script/typecheck and CLI wiring.
- **Verification:** The public script builds with the API package. A live public run is pending a deployed URL.
- **Status:** Dependency-resolution defect resolved; public endpoint verification pending.

### Vitest rediscovered compiled tests after a production build
- **Issue:** Running the API test script after `deploy:build` executed the source tests and their generated `dist/tests` JavaScript copies.
- **Root cause:** The Vitest path filter included generated test files under `dist`.
- **Affected components:** API unit-test command and test-result counts.
- **Permanent solution:** Exclude `**/dist/**` from the API Vitest command.
- **Regression test:** Run `pnpm deploy:build` followed by `pnpm test`.
- **Verification:** Clean Linux build-then-test run passed 4 shared and 15 API tests; only source API test files were collected.
- **Status:** Resolved.

## Unresolved

### Original MCP 60-second timeout attribution
- **Issue:** An earlier `pnpm test:mcp` run failed with an MCP request timeout after 60 seconds.
- **Evidence:** Instrumented runs under Node.js 24.24.0 recorded operation timings and correlated server request IDs; two independent final MCP runs passed without reproducing the timeout. The earlier failure was not isolated to transport, auth, database acquisition, queries, simulator startup or cleanup.
- **Current action:** Keep opt-in safe diagnostics available via `MCP_DIAGNOSTICS=true`. Do not attribute the failure to the Node version change or increase timeouts without evidence.
- **Status:** Unresolved; cause unknown.

### Production shutdown and public smoke
- **Issue:** Graceful Windows production shutdown and public Render behavior have not been verified.
- **Evidence:** The local production stop attempt exited with code 1 and emitted no graceful-shutdown logs, though its listener port was confirmed closed. No public Render URL was supplied.
- **Next verification:** Confirm graceful shutdown with a supported process signal, then run `pnpm smoke:mcp <public-url>` after deployment.
- **Status:** Unresolved; no deployment was performed.

### Phase 4 concurrency and MCP coverage were incomplete
- **Issue:** Prior reports did not execute automated checkout/cart/profile concurrency tests or expose MCP commerce tools.
- **Root cause:** Phase 4 implementation completed before the concurrency gate and MCP registration was skipped.
- **Affected components:** Order placement, cart mutations, profile updates, MCP server.
- **Permanent solution:** Keep serializable transactions and add isolated database race tests before completing MCP registration. Register all Phase 5 tools through shared REST/service implementations.
- **Regression test:** Concurrency script and official MCP client workflow.
- **Verification:** Pending until tests execute.
- **Status:** Unresolved until verification.

## Phase 6.1 verification on 23 December 2026

### Private preview and unsafe model authority

Raw MCP previews contained a confirmation ID and order records contained a confirmation hash. The old turn handler forwarded these structures, and conversation endpoints returned private Prisma fields. A recommendation also had access to every mutation tool. Genie now projects public fields with Zod, stores only safe structured events in messages, excludes challenge and placement inputs from inference, and chooses tool permissions from the user's request. The integration suite checks SSE, history, list, injected tool output, invalid proposals, explicit approvals and replay. The external MCP contract and shared commerce implementation were unchanged.

### Duplicate chat races and interruption

The previous turn lock used separate read, update and message creation operations. The claim now compares the conversation version and creates the user message in the same transaction. Assistant persistence releases only its own turn. Duplicate IDs reuse saved text. The original interruption probe disconnected before the server necessarily submitted placement. The regression probe now disconnects after observing order_placed and verifies one order and recoverable history on retry. A disconnected client that never saw a placement event should retrieve conversation and commerce state before deciding how to proceed.

### Misleading smoke results and token accounting

The previous script accepted SSE error responses as successful HTTP 200 and ran its supposed disabled check under the caller's actual feature flag. It could spend quota twice. The suite now explicitly tests both disabled and unconfigured states, injects a 429 and validates provider usage and tool activity on the optional real recommendation. The handler uses the newest messages once, sums step usage and measures deterministic checkout. The explicit phrase “Yes, place the order.” now uses the trusted controller. See [Phase 6.1 evidence](./PHASE_6_1.md).

### Replacement spice limits

The shared swap service validates diet, allergens, budget and ETA but does not check spice bounds. Genie now checks eligible menu spice levels before submitting a constrained swap. Direct commerce behavior was left unchanged per the phase scope. Direct MCP spice enforcement for swaps remains a separate commerce follow-up.

### Evaluation user creation during an additional integration rerun

One expanded integration rerun returned HTTP 500 at /api/eval/token. A subsequent db:verify and evaluation-user creation succeeded without changing timeouts, credentials or database state manually. There was no diagnostic establishing the cause of the HTTP 500. Previous cold-connection incidents alone do not establish this cause.

### Empty DELETE request in the verification client

The new ownership probe sent a JSON content type with an empty DELETE body. The fixture now sends a JSON content type only with a body. It expects a foreign delete to return 404 and an owner delete to remove only the new empty test conversation.

## Phase 7 resolutions

### Shared swap spice enforcement

Phase 6.1 identified that the direct swap service omitted minimum and maximum spice checks. Both add and swap now call the same validator before mutation. The Genie-specific menu lookup workaround was removed. The direct MCP suite rejects D2114 → D2101 with minimum spice 3, while the Genie suite also accepts an eligible replacement. Both suites passed.

### Browser checkout version race and standalone previews

The confirm endpoint and the follow-up approval are separate requests. A concurrent edit could replace the preview between them. Chat now accepts the displayed public version, compares it after turn acquisition and refuses a stale approval. A regression in test-genie.ts covers a preflight followed by a replacement preview. The browser also exposed that a standalone preview has no preceding view_cart event. Genie now populates its existing version fields from the authoritative confirmation record. The UI compares those revisions even after reload. No private confirmation is sent to the frontend.

### Static layout and stream recovery

An initial 768px check found that decorative rotation widened the page. Adjusted the hero geometry and centered the mobile action. Playwright checks 375, 768, 1024 and 1440px. A truncated placement response now triggers reads of the cart, conversation and recent order before further actions. The browser regression test verifies one placement request and persisted recovery. The earlier evaluation-token HTTP 500 remains unattributed.

## Phase 8 · rate limits, addresses and status delivery

The stored noeth indian turn recorded three successful restaurant calls followed by a streamed provider limit. Historical arguments and quota type are unavailable. See [the measured comparison](PHASE_8.md). Direct catalogue matching, per-turn read reuse and partial results reduce exposure to provider limits.

Both authenticated user projections omitted the address and deliveryLocation always set it to null. The checkout reconstruction also needed the saved address. Preserve it independently of fallback coordinates and bind it to the existing versioned snapshot. The integration suite verifies stale address rejection. Restaurant and menu queries now combine both spice bounds and restaurant summaries check ETA for each dish. The simulator now commits status and history together before publication. The historical evaluation-token 500 has no confirmed diagnosis. The endpoint and its timeouts are unchanged.

The first delegated Hinglish run asked for extra permission. A compact shortlist reduced token consumption but did not reliably produce the requested preview. The explicit single-serving grammar now allows a single model selection step over a server-checked eligible menu, with only add_to_cart available. A negative fixture verifies the tool restriction and an out-of-menu ID. A separate browser regression showed that stripping spice and allergen fields from a preselected menu caused unnecessary questions. Restoring the structured eligibility data allowed the real two-turn checkout to reach the expected preview.

## Phase 9 · language routing and selection

Three saved vada follow-ups had provider HTTP 400. The historical payload cannot identify a precise provider subtype. The legacy route classified the selection as read-only without ordered dish context. Structured selection now resolves before inference. Hyderabad has no noodle or Manchurian listings in the supplied catalogue, which was confirmed against Neon. No constraints were relaxed. See [the audit](PHASE_9.md) for before and after traces.

A regression test caught breakfast alias expansion obscuring numbered restaurant names. Resolve the branch first. Another run exposed view_cart emitting cart_updated on read, invalidating recommendation context. Emit that event for mutations only and check persisted cart contents. A live comparison produced duplicate-looking requests with different filters because a diet was sent as the dish name. Normalize that redundant value only when the diet is enforced, bound the shortlist and include distance and rating.

## Phase 9B · external client and commerce defects

The local baseline accepted an unrelated browser Origin, advertised no tool annotations or output schemas, and exposed internal order fields. The authenticated middleware now checks origins before dispatch. MCP projects public fields and advertises typed success and error fields. The first success-only schema caused SDK validation of expected cart errors to fail. The regression is covered by the SDK swap test and the unit contract test.

Direct catalogue requests could exceed the saved budget and disregard active limits. Invalid allergen metadata from client filters could be swallowed by menu filtering. Constraint updates replaced earlier ceilings and omitted spice checks on existing lines. Shared limits now intersect in the transaction and constrain discovery. Unsupported exclusions fail explicitly. Remove and clear report persisted versions and previews disclose the effective diet. The raw HTTP suite verifies independent database state, stale and expired confirmation handling, isolation and replay.

The changed-profile regression caught empty exclusions incorrectly becoming one blank allergen. Preserve empty arrays and validate real exclusions. Close test SSE connections on teardown so failed checks do not leave the listener waiting. A subsequent Phase 8 run passed. External assistants may still omit limits or confuse paise and rupees. See [measurements and manual scenarios](MCP_INTEROPERABILITY.md) for the observed model behavior and residual risk.

## Phase 9.2 · Lost refinements and repeated workspace reads

Unqualified numbers lost their expected units and a serving expression claimed contextual price changes. The latest persisted recommendation can now carry an unanswered parameter and temporary scope. Stop at the most recent assistant reply, including invalid state. Normalize food filler and dessert concepts before branch matching. Keep uncertain safety language on the clarification path.

Workspace refresh formerly mixed current ID, prior ID, user object, busy transitions and a global reload. New chat loaded the prior conversation. Separate invalidations now retain the visible stream until reconciliation and cancel superseded detail requests. Playwright tests gate creation and detail reads and count GETs. See [measurements and remaining limitations](PHASE_9_2.md).

The history test's substring locator for View order also matched Preview order in chat during navigation. It now selects the exact link. A rerun timed out on the login screen after logout. Access used the raw route as its React key, so the hash-change event could replace a login form already rendered by clearing the session. Logout now sets the route and session together and keys Access by form mode. The scenario verifies the login response before proceeding. The failed run did not record request status, so a server-side cause for that timeout cannot be excluded.

## Phase 9.14 · Blocked writes, private preview and divergent recommendation cards

The simple callback assigned a legacy variable before initialization. Replacing that assignment alone would have exposed unapproved writes. The new server-owned proposal requires a separate structured customer action, fresh checks and a version guard inside cart transactions. Preview ends the loop locally. The sandbox confirmed all four approved operations, checkout isolation, budget and allergen rejection and replay handling.

The first live pass exposed invalid IDs after repeated discovery. The second exposed free-form recommendations without cards and a savory fallback after empty dessert discovery. The final contract restricts follow-up tools and requires verified ordered IDs or an explicit empty selection. Five controlled cases passed against real MCP. The first high-value browser assertion expected legacy text. Path-specific wording plus a receipt-count assertion passed on rerun. See the [measurements and open live checks](PHASE_9_14_SIMPLE_AGENT_IMPROVEMENTS.md).

## Phase 9.14.1 · Empty search and missing introductions

Chennai's only North Indian branch was closed. A literal attribute query also missed eligible dishes outside that cuisine. MCP now distinguishes these outcomes and offers a bounded name correction only on literal misses. Empty pages cannot select IDs. Preserve the introduction separately from the generated lines that the workspace hides behind cards. See the [replay and remaining live check](PHASE_9_14_1_RECOMMENDATION_RECOVERY.md).

## Submission · Deployment configuration and verification

The existing host returned 404 for chat and advertised a local CORS origin. The blueprint had Genie disabled and the sandbox route ignored its flag. Updated the Gemini deployment settings and made explicit ENABLE_EVAL_TOKEN=false disable token creation while keeping the original default and submission setting enabled. Tests exercise both states. Dashboard changes require release approval. A clean test run requires a test JWT secret as configured in CI. See [submission evidence](SUBMISSION.md).
