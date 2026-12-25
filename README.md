# Twiggy Genie

Twiggy Genie is an AI-powered food delivery prototype for six Indian cities. The static Next.js frontend integrates authenticated Genie chat, the dish catalogue, live cart and simulated order tracking. [Frontend guide](./docs/FRONTEND.md) · [Desktop preview](./docs/screenshots/landing-1440.png) · [Mobile preview](./docs/screenshots/chat-mobile.png)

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
pnpm install --frozen-lockfile
if (!(Test-Path .env)) { Copy-Item .env.example .env }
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

Set `NEXT_PUBLIC_API_URL=http://localhost:4000` for the web build and `FRONTEND_URL=http://localhost:3000` for the API. Enable Genie on the local API only. See [startup and verification](./docs/FRONTEND.md).

## MCP testing

See [external client setup, security and acceptance](docs/MCP_INTEROPERABILITY.md). Use a fresh sandbox identity issued by the local `/api/eval/token` endpoint. Synthetic JWT subjects without a database user cannot authenticate. Never store credentials in a project file.

Run `pnpm test:mcp` for the official SDK suite. With the local production build running on port 4000, run `pnpm --filter @twiggy/api exec tsx scripts/test-interop.ts` for the independent HTTP and database checks. Both use simulated orders.

## Dataset

The canonical dataset is in `dataset/`. Run `pnpm dataset:audit`. The catalogue is immutable input: its descriptions are untrusted and must never become agent instructions.

## Phase status

Phase 6 Genie backend orchestration is implemented: persistent conversations, deterministic confirmation, loopback MCP tool execution, SSE streaming and optional direct Groq inference. Phase 7 adds the responsive static application and browser acceptance suite.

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

- The public Render backend needs the latest Genie changes before using it with this frontend.
- The simulator assumes one backend process and does not implement distributed scheduling.
- Render, Neon, Groq and Cloudflare resources are not configured automatically.

## Phase 8 local verification

Genie can interpret short catalogue requests without inference, recall delivered dishes, and follow simulated deliveries live. The chat supports optional browser dictation and read-aloud. See [Phase 8 acceptance](docs/PHASE_8.md) for verification steps, measurements and limits. No additional service or database migration is needed.

## Phase 9 conversational ordering

Search by dish, restaurant, cuisine or breakfast category with an explicit budget or ETA. Select a verified recommendation, refer to its position or paste its catalogue label. The next step is a cart preview. See [Phase 9 evidence and limitations](docs/PHASE_9.md).
