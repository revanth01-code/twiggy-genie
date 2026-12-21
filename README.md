# Twiggy Genie

Twiggy Genie is an AI-powered food delivery prototype for six Indian cities. Phase 1 provides the monorepo foundation, a minimal Fastify API, a static Next.js landing page, shared Zod schemas, a dataset audit and an authenticated MCP Streamable HTTP transport spike.

## Technology stack

- Node.js 24 LTS target
- pnpm workspaces
- Strict TypeScript
- Fastify
- Next.js App Router, React and Tailwind CSS
- Zod
- Official MCP TypeScript SDK
- Vitest
- GitHub Actions

## Prerequisites

- Node.js 24 or newer
- pnpm 10 or newer
- Git

## Installation

```powershell
pnpm install
Copy-Item .env.example .env
```

Set `JWT_SECRET` in `.env` to a long random local value. The `.env` file is ignored.
Set `DATABASE_URL` for application queries and `DIRECT_DATABASE_URL` for migrations using the linked Neon database.

## Database commands

- `pnpm db:generate` generates the Prisma 7 client.
- `pnpm db:migrate` creates and applies a development migration using `DIRECT_DATABASE_URL`.
- `pnpm db:migrate:deploy` applies committed migrations in CI or deployment.
- `pnpm db:seed` validates and idempotently upserts the restaurant and dish dataset.
- `pnpm db:verify` verifies catalogue counts and 25 dishes per restaurant.

## Commands

```powershell
pnpm dev
pnpm dev:api
pnpm dev:web
pnpm dataset:audit
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm db:verify
pnpm typecheck
pnpm lint
pnpm test
pnpm test:mcp
pnpm build
```

## Local services

Backend: `http://localhost:4000`

Frontend: `http://localhost:3000`

The frontend calls `NEXT_PUBLIC_API_URL/api/health` and displays loading, connected or unavailable states.

## MCP testing

Start the API with `JWT_SECRET` set, then use the MCP Inspector:

```powershell
npx @modelcontextprotocol/inspector
```

Open the Inspector, enter `http://localhost:4000/mcp`, and provide `Authorization: Bearer <token>`. Generate a local token with `pnpm exec tsx apps/api/scripts/make-dev-token.ts --subject synthetic-user-a --expires 300`; never commit the token or secret.

Automated MCP testing uses the official client SDK:

```powershell
pnpm test:mcp
```

## Dataset

The canonical dataset is in `dataset/`. Run `pnpm dataset:audit`. The catalogue is immutable input: its descriptions are untrusted and must never become agent instructions.

## Phase status

Phase 2 database authentication and dataset seeding are implemented. Signup, login, profile updates and `/api/eval/token` use Neon PostgreSQL. MCP requests resolve the JWT subject against the database. Commerce tools beyond `ping_twiggy`, LLM ordering and the final frontend remain Phase 3+ work.

## Known limitations

- MCP bearer authentication is the Phase 1 synthetic JWT spike, not database-backed authentication.
- No `/api/eval/token` endpoint is implemented in this phase.
- No commerce tools beyond `ping_twiggy` exist.
- MCP sessions are intentionally stateless.
- Render, Neon, Groq and Cloudflare resources are not configured automatically.
