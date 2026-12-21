# Phase 1 Progress

## Status

Phase 2 implementation and verification are complete.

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

## Unresolved

- The host Node.js runtime is v26.15.1, while the target is Node.js 24 LTS; pin Node 24 for repeatable local and CI use.
- Manual MCP Inspector web UI verification remains pending.
