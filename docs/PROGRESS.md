# Phase 1 Progress

## Status

Phase 5 implementation and verification are complete.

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
- Workspace unit suite passed 32 tests total (4 shared + 28 API).
- MCP conflict/error mapping and update_cart schema fixes passed lint, typecheck and integration reruns.
- Final cancellation-versus-transition concurrency race passed and ended only in `ACCEPTED` or `CANCELLED`.
- `pnpm db:verify`: passed on retry after one transient cold-connection timeout.
- `pnpm db:migrate:deploy`: passed with no pending migrations.
- `pnpm test:mcp`: passed MCP discovery/auth/isolation/concurrency.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm test`: 28 tests passed across shared and API packages.
- `pnpm build`: API and static web builds passed.

## Unresolved

- The host Node.js runtime is v26.15.1, while the target is Node.js 24 LTS; pin Node 24 for repeatable local and CI use.
- Manual MCP Inspector web UI verification remains pending.
