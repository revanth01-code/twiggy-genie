# Phase 1 Progress

## Status

### Phase 10.4 · 26 December 2026

Chat and order details share authenticated delivery streams and a five-stage timeline. Simplified Genie can request a read-only summary from the last 30 deliveries. Current requests and commerce checks take priority over inferred favorites, unit prices, spice and the Asia/Kolkata meal period. The public static route `/integrations/` documents Streamable HTTP, private bearer setup and isolated evaluation users.

Local checks passed across API (195 tests), shared (11) and web (10), plus two controlled Chrome scenarios. Typecheck, lint and production builds passed. No deployment or paid evaluation ran.

### Phase 10.3 · 26 December 2026

The simplified Genie path uses four exchanges of structured task references, scoped discovery, validated selection and bounded tool recovery. Profile and cart enforcement remain in commerce. API, shared and web suites passed 192, four and seven tests respectively. Live Gemini and authenticated loopback MCP verified no tool use for social chat or food discussion, an explicit correction, an unrelated request and one approved simulated checkout. A subsequent read-only verification retained the ₹300 budget and spice range after re-ranking. These regressions are independent of M6.

### Phase 7 local frontend acceptance on 23 December 2026

The static frontend is integrated with the latest local backend. See the [frontend guide](./FRONTEND.md), [desktop landing page](./screenshots/landing-1440.png), [chat preview](./screenshots/preview.png), [mobile cart](./screenshots/cart-mobile.png) and [tracking](./screenshots/tracking.png).

- Implemented authentication, profile setup and editing, conversation history, streaming chat and tool activity, catalogue cards, cart editing, version-bound approval, order status and cancellation.
- Node 24.24.0 and pnpm 10.30.0. Frozen installation, Prisma generation, typecheck, lint, 38 source tests (4 shared, 28 API, 6 web), MCP, Genie, concurrency, API production build and static export passed.
- Five Chrome workflows passed across two Playwright runs. A fresh browser user placed a live Groq-assisted simulated order through authenticated Genie and MCP. One D2114 at ₹272 became two at ₹544. A double click sent one preflight, one order appeared, and the timeline reached ACCEPTED.
- The deterministic browser runs covered a ₹2,744 cart with separate approvals, stale-tab rejection, manual edits, authenticated session restoration, logout, cross-user cleanup, cancellation, deletion, mobile navigation, injected provider errors and recovery after a truncated placement response. The session-expiry test used a controlled 401.
- The static export was served on localhost. The browser checked landing and active chat widths of 375, 768, 1024 and 1440 pixels. No frontend or API deployment, payment, migration or dataset reset occurred.
- Direct swap spice limits now run in the shared cart service. The Phase 6.1 record below remains historical. Broad language testing, the earlier intermittent evaluation-token HTTP 500, conversational tracking and cancellation, and public deployment remain follow-ups.

### Phase 6.1 acceptance on 23 December 2026

Phase 7 frontend work can begin against the tested local API. See [coverage, transcript, safety cases and token measurements](./PHASE_6_1.md). Earlier entries below are historical.

- Node 24.24.0, pnpm 10.30.0, existing Neon and Groq configuration. No frontend change or deployment.
- Database verification, typecheck, lint, unit, concurrency, MCP, Genie and production build passed sequentially. Source-only counts are 4 shared and 28 API tests. Integration scripts are separate.
- The live recommendation made one search call and used 3,026 tokens in 6,115 ms.
- The compiled local production backend passed health, readiness, token creation, authenticated SSE, MCP discovery, provider failure isolation and disabled mode.
- Groq selected D2114 from R085 and edited one portion to two. Rs 272 became Rs 544 at 19 minutes. Order counts were 0, 0, 1. The simulator advanced the confirmed sandbox order to ACCEPTED.
- The deterministic suite covered the 25 requested scenarios, including a Rs 2,045 Jain order, first approval replay, interruption and persistence. No real payment was processed.
- Follow-ups include broader language coverage, the direct commerce spice-limit gap on swaps and Phase 8 evaluations.

Phase 6 implementation and deterministic/real-Groq verification are complete for the implemented scope.

## Completed

- pnpm workspace and TypeScript foundation created.
- Dataset copied to the canonical `dataset/` directory.
- Fastify app/server split, health route and environment configuration added.
- Shared Zod eval-token request schema and diet constants added.
- Static Next.js landing page added.
- MCP `ping_twiggy` implementation and bearer authentication route added.
- Automated dataset and MCP test entry points added.
- Persistent project documentation added.
- Prisma 7.10.1 schema, migration and generated client added.
- Neon PostgreSQL migration applied.
- 120 restaurants and 3,000 dishes seeded; seed rerun remained unchanged.
- Signup, login, profile retrieval/update and evaluation-token endpoints implemented.
- MCP authentication now loads database users by JWT subject.
- Phase 3 restaurant/dish search, menu retrieval, safety and cart services implemented.
- Phase 3 Cart and CartItem migration applied.
- Phase 4 order, item, confirmation and status-history migration applied.
- Phase 4 preview, placement, tracking, cancellation and simulator implemented.

## Verification

Commands planned:

- `pnpm install`
- `pnpm dataset:audit`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm test:mcp`
- `pnpm build:api`
- `pnpm build:web`

Actual results:

- `pnpm dataset:audit`: passed; 120 restaurants, 3,000 dishes and 40 intents verified.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm test`: passed 4 tests across shared and API packages.
- `pnpm test:mcp`: passed official SDK discovery, ping, auth rejection, isolation and concurrency checks.
- `pnpm build:api`: passed.
- `pnpm build:web`: passed and produced `apps/web/out`.
- Live backend health: HTTP 200 from `/api/health`.
- Live frontend: HTTP 200 on local Next.js server.
- MCP Inspector 2.20.0 CLI: passed tool discovery and `ping_twiggy` invocation.
- Prisma 7.10.1 migration applied to the linked Neon project.
- `pnpm db:seed`: passed twice; 120 restaurants and 3,000 dishes preserved.
- `pnpm db:verify`: passed with 111 open and 9 closed restaurants.
- Live signup, login, `GET /api/auth/me` and profile update passed.
- Live `/api/eval/token` passed.
- Official MCP client test passed with two fresh evaluation users.
- MCP Inspector 2.20.0 passed tool discovery and `ping_twiggy` with evaluation tokens.
- `pnpm test:mcp`: passed with fresh evaluation users, database identity resolution, auth rejection and concurrent calls.
- `pnpm db:migrate:deploy`: passed with no pending migrations.
- Phase 3 unit tests passed: Haversine/ETA and diet/allergen/budget/quantity safety.
- Live D2114 scenario passed: R085, Rs. 272 dish, 19-minute ETA, Rs. 300 budget.
- Live over-budget mutation rejected and existing cart preserved.
- Live unsafe diet and cross-restaurant mutations returned structured errors and preserved the cart.
- Final automated suite: 24 tests passed across shared and API packages.
- Live normal preview/place/replay scenario passed.
- Live high-value two-stage confirmation passed at Rs. 2,045.
- Live cancellation returned `CANCELLED` and recorded a cancellation reason.
- Live simulator reached `DELIVERED` with history `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`.
- Live cross-user cancellation returned ownership-safe `ORDER_NOT_FOUND`.
- Phase 5 MCP tool registration implemented for all eight mandatory and two supplementary tools.
- Official MCP client workflow passed for all ten tools, including direct guardrail calls.
- Phase 4 concurrency gate passed same/different confirmation, cart/profile/budget races, concurrent budget additions and cross-restaurant mixing.
- MCP Inspector 2.20.0 discovery passed all ten names; live menu, constraints, add, view, preview, place, track and cancel calls passed.
- Final sequential concurrency gate passed: same-confirmation one order, different-confirmation one order, cart/profile/budget races within invariants, concurrent additions within budget, cross-restaurant mixing prevented.
- Final sequential official MCP client suite passed after database warm-up.
- Workspace unit suite passed 24 tests total (4 shared + 20 API) after adding the deterministic Genie suite.
- MCP conflict/error mapping and update_cart schema fixes passed lint, typecheck and integration reruns.
- Final cancellation-versus-transition concurrency race passed and ended only in `ACCEPTED` or `CANCELLED`.
- Phase 6 dependencies: `ai` 7.1.18 and `@ai-sdk/groq` 4.0.101.
- Phase 6 deterministic Genie tests passed: approval classification, preview hashing and MCP tool allowlist.
- Real Groq verification executed one read-only recommendation conversation through the loopback MCP server.
- Real Groq usage: 4,225 input tokens, 525 output tokens, 4,750 total tokens, 1 MCP tool call, 3,064 ms latency.
- Disabled Genie chat verification passed without Groq credentials and returned a safe unavailable/disabled event.
- `pnpm deploy:build` passed and generated `apps/api/dist/src/server.js`.
- `pnpm deploy:start` passed locally: `/api/health` returned 200, `/api/ready` returned 200 after database recovery, and `/api/eval/token` passed on retry after a cold-start timeout.
- Render `render.yaml` created with one free Node web service, liveness `/api/health`, and dashboard-only secret variables.
- Final local production startup passed: `/api/health` 200, `/api/ready` 200 after database recovery, evaluation token 200 on cold-start retry.
- At an earlier checkpoint, live Neon-dependent reruns and public smoke were pending. The final local database, concurrency and MCP reruns later passed; the public smoke still requires a deployed URL.
- `pnpm db:verify`: passed on retry after one transient cold-connection timeout.
- `pnpm db:migrate:deploy`: passed with no pending migrations.
- `pnpm test:mcp`: passed MCP discovery/auth/isolation/concurrency.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm test`: 28 tests passed across shared and API packages.
- `pnpm build`: API and static web builds passed.

## Final Reliability Verification

### Environment and data

- Windows gates used Node.js 24.24.0, pnpm 10.30.0 and Prisma 7.10.1.
- A separate WSL Ubuntu x86_64 workspace also used Node.js 24.24.0 and pnpm 10.30.0; it had no copied `.env` or existing `node_modules`.
- `pnpm db:verify` passed: 120 restaurants, 3,000 dishes, 111 open, 9 closed and 25 dishes per restaurant.

### Required local gates

Ran sequentially on Windows: `pnpm db:verify`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:concurrency`, `pnpm test:mcp`, `pnpm deploy:build`, and `pnpm deploy:start`. All passed. The concurrency assertions passed, and two independent MCP test runs passed tool discovery, authentication rejection, cart/order guardrails, confirmation replay protection, high-value confirmation, ownership checks and simulator wake-up.

Production checks returned HTTP 200 for `/api/health` and `/api/ready`; missing/invalid authentication was rejected with HTTP 401, and the evaluation-token and authenticated profile checks passed.

### Linux reproducibility check

In a temporary WSL source copy, with placeholder local database URLs only for Prisma configuration, the following passed in order:

1. `pnpm install --frozen-lockfile`
2. `pnpm ignored-builds` — no ignored builds; the approved `@prisma/engines`, `bcrypt`, `esbuild` and `prisma` scripts ran during installation.
3. `pnpm deploy:build` — Prisma 7.10.1 generation and shared/API TypeScript builds passed.
4. `pnpm test` — 4 shared and 15 API tests passed, including bcrypt hashing.

The temporary copy and runtime were removed. No Linux database connectivity or public service test was implied by this build/test-only check.

The Linux build-then-test sequence exposed generated `dist/tests` being included alongside source tests. The API Vitest command now excludes `**/dist/**`; the post-build run confirms only the 15 source API tests execute.

### Findings and deployment decision

- Confirmed defects and permanent fixes are recorded in [ISSUES_AND_RESOLUTIONS.md](./ISSUES_AND_RESOLUTIONS.md): simulator wake-up after MCP order placement, shared logger invocation during simulator recovery, test-flow isolation, and public smoke-script dependency resolution.
- The original MCP 60-second timeout did not recur in the instrumented Node 24 runs. Its specific cause remains unproven; diagnostics record operation timing and request correlation without logging credentials or personal data.
- The MCP test process exited successfully with its HTTP listener closed and zero active timeouts. TCP-related handles remained in a diagnostic snapshot and their ownership was not established.
- Graceful production shutdown under Windows remains unverified: the stop attempt exited with code 1 without graceful-shutdown logs, although the listener port was confirmed closed.
- No public Render URL was supplied; the public smoke test and post-deployment behavior remain unverified. No deployment was performed.
- **Readiness:** Local gates support proceeding with the first Render deployment after dashboard secrets and the existing migration state are confirmed. Treat the public MCP smoke test as a required post-deployment acceptance check.

## Phase 6 Verification

- Dependencies: `ai` 7.1.18 and `@ai-sdk/groq` 4.0.101.
- Migration: `20261223133517_phase_6_genie_conversations` applied with no pending migrations.
- Unit suite: 24 tests passed (4 shared, 20 API).
- MCP suite: passed discovery, authentication, guardrails, ordering, replay and isolation.
- Concurrency suite: passed.
- Deterministic Genie test: disabled mode returned a safe SSE unavailable event.
- Real Groq test: executed a read-only recommendation conversation through the loopback MCP server.
- Real Groq usage: 4,225 input tokens, 525 output tokens, 4,750 total tokens, 1 MCP tool call, 3,064 ms latency.
- Production build: passed.
- Production startup with Genie disabled: `/api/health` 200, `/api/ready` 200, evaluation token 200, conversation creation 200.

## Remaining Unresolved Items

- Exact cause of the originally reported MCP request timeout.
- Graceful production shutdown verification under Windows.
- Public Render smoke test and manual MCP Inspector web UI verification, pending a deployed URL.

## Phase 8 · local acceptance

Implemented delivered-history preferences, authenticated pushed order updates, Hinglish ordering, optional speech controls, local meal suggestions, preserved delivery addresses, catalogue spelling interpretation and turn-local search reuse. The original typo now returns three eligible options from one search and zero inference tokens. The [acceptance report](PHASE_8.md) contains measured timings, sandbox isolation checks and the real Groq results. Existing evaluation-token infrastructure is unchanged. No deployment or full evaluation was performed. Final local verification passed 60 source tests, 6 Chrome workflows, the focused integration runs, database checks, typecheck, lint, concurrency, MCP, Genie and both production builds.

## Phase 9 · local acceptance

Consolidated interpretation, linked live recommendations to the source conversation, added authenticated selection and safe formatting, and verified the reported failures. See the [investigation and measurements](PHASE_9.md) for the audit, sanitized provider evidence, replay coverage and limitations. All 90 source tests and seven browser workflows passed. The targeted replay passed 35 affected rows of the unchanged 40-row dataset with zero checked violations. No full official score was produced. Local changes remain uncommitted and undeployed.

## Phase 9B · local external MCP verification

Audited the ten tools, added input and output guidance and side-effect annotations, restricted order results, and fixed origin validation, catalogue filtering, transactional constraint retention and cart revision reporting. See [external client configurations, 32 manual scenarios, timing and defects](MCP_INTEROPERABILITY.md). A live Groq assistant using a separate HTTP client selected and added one eligible dish without checkout. Its handling of numeric filters was inconsistent. Inspector CLI discovery and view_cart passed. No native Copilot, Claude or ChatGPT acceptance is claimed.

Database verification, typecheck, lint, 99 unit tests, SDK integration, independent HTTP, concurrency, Genie, Phase 8 and Phase 9 integration, seven browser tests including a real Groq order, and local production builds passed. Earlier failed runs and remaining limitations are in the report. No deployment, database reset, paid service or change to the evaluation endpoint.

## Phase 9.2 · Stateful discovery and browser loading

[Local comparison and acceptance](PHASE_9_2.md) covers the compiled baseline, model command prototype and single production hybrid. Typed answers persist in the conversation, catalogue terms cover dessert requests and the workspace avoids unrelated reloads. The measured navigation flow fell from 13 to 5 GETs. Official evaluation data remains untouched.

## Phase 9.14 · Simplified Genie, 26 December 2026

The [implementation report](PHASE_9_14_SIMPLE_AGENT_IMPROVEMENTS.md) describes explicit approval for four mutations, a server-only private preview, verified recommendation IDs, compact discovery and per-attempt timing. Typecheck, lint, 176 unit tests, the local API and static web build, sandbox commerce, five controlled catalogue cases and three Chrome tests passed. Eighteen live Gemini requests informed two revisions. The last revision was verified with controlled provider responses. Live manual acceptance remains pending. No deployment.

## Phase 9.14.1 · Recommendation recovery

[Recovery and acceptance report](PHASE_9_14_1_RECOMMENDATION_RECOVERY.md) covers scoped empty results, one filtered retry, validated messages and IDs, and follow-up limits. All 180 tests and local builds passed. The last live retry found four branches but reached the test cap before final selection. Manual acceptance remains pending.

## Submission preparation · 26 December 2026

[Compliance and evaluation](SUBMISSION.md) records a public GitHub repository, verified seed and migration state, a public SDK smoke test, 25 live chat scenarios and a separate live confirmed order. The frozen submission build excludes local experiments. The old Render service still needs the new chat revision and exact frontend origin. Pages publication, hosted acceptance and unlock comparison remain pending.
