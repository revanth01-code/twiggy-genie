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

Phase 4 order functionality is implemented: confirmation-bound previews, transactional placement, replay protection, tracking, cancellation and the single-instance simulator. Commerce tools beyond `ping_twiggy` and the complete Genie frontend remain later phases.

## Phase 3 REST endpoints

Authenticated endpoints:

- `GET /api/restaurants`
- `GET /api/restaurants/:restaurantId`
- `GET /api/restaurants/:restaurantId/menu`
- `GET /api/dishes`
- `GET /api/dishes/:dishId`
- `GET /api/cart`
- `POST /api/cart/items`
- `PATCH /api/cart/items/:dishId`
- `DELETE /api/cart/items/:dishId`
- `DELETE /api/cart`
- `POST /api/cart/swap`
- `PATCH /api/cart/constraints`

Monetary values use integer paise. ETA uses Haversine distance, 20 km/h default travel speed and the maximum dish preparation time for cart items.

## Phase 4 order endpoints

Authenticated endpoints:

- `POST /api/orders/preview`
- `POST /api/orders/place`
- `GET /api/orders`
- `GET /api/orders/:orderId`
- `POST /api/orders/:orderId/cancel`

Preview tokens are cryptographically random, stored as SHA-256 hashes and expire after `CONFIRMATION_TTL_SECONDS`. Totals strictly above `HIGH_VALUE_THRESHOLD_PAISE` require separate challenge and final-preview confirmations. The simulator is accelerated: 5, 10, 25 and 45 seconds for accepted, preparing, out-for-delivery and delivered transitions.

## Known limitations

- MCP commerce tools beyond `ping_twiggy` remain later-phase work.
- The simulator assumes one backend process and does not implement distributed scheduling.
- Render, Neon, Groq and Cloudflare resources are not configured automatically.
