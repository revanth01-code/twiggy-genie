# Twiggy Genie

Twiggy Genie is an AI-powered food delivery prototype for six Indian cities. The static Next.js frontend integrates authenticated Genie chat, the dish catalogue, live cart and simulated order tracking. [Frontend guide](./docs/FRONTEND.md) · [Desktop preview](./docs/screenshots/landing-1440.png) · [Mobile preview](./docs/screenshots/chat-mobile.png)

## Submission endpoints

- [Public API](https://twiggy-genie-api-snaw.onrender.com/api/health) and [database readiness](https://twiggy-genie-api-snaw.onrender.com/api/ready)
- Streamable HTTP at `https://twiggy-genie-api-snaw.onrender.com/mcp`
- Frontend publication pending. Use [local web](http://localhost:3000) with the matching local API until release. The public API currently serves an earlier MCP build without chat.
- [Compliance and live results](docs/SUBMISSION.md) · [Deployment](docs/DEPLOYMENT.md) · [Architecture](ARCHITECTURE.md)

### Evaluation identity and MCP

Send an unauthenticated `POST /api/eval/token` with Content-Type `application/json`. Each success creates a new isolated sandbox user and returns HTTP 200 with exactly `{"token":"..."}`. Keep that identity for the whole scenario. Diet is one of `veg`, `jain`, `eggetarian`, `nonveg`. Use a catalogue city, an array of allergens and a positive integer budget in rupees. For example, in PowerShell

```powershell
$api = "https://twiggy-genie-api-snaw.onrender.com"
$identity = Invoke-RestMethod -Uri "$api/api/eval/token" -Method Post -ContentType "application/json" -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
```

Configure an MCP client with Streamable HTTP, the URL above and `Authorization: Bearer <token>` on every request using the returned token in its private credential field. Use a server-side client or Inspector proxy without a browser Origin. Initialize, list tools and call `view_cart` with `{}`. Never put tokens in URLs or repository files. Remove the variable after testing. The token expires after 24 hours.

The required tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`. Two additional tools update the cart and set constraints. Obtain customer consent before placement. Use the confirmation from that user's current preview and follow any second approval challenge. Orders are simulated. The official SDK smoke test below creates a separate sandbox user and places a simulated order.

```powershell
pnpm smoke:mcp https://twiggy-genie-api-snaw.onrender.com
```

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

Set `ENABLE_GENIE=true`, `GENIE_SIMPLE_AGENT=true`, `GEMINI_MODEL=gemini-3.5-flash-lite`, server-only `GEMINI_API_KEY`, `ENABLE_EVAL_TOKEN=true` and `ENABLE_ORDER_SIMULATOR=true`. Keep the two Gemini provider orders and disabled Sarvam setting from .env.example. For an empty local PostgreSQL database run the following. For an existing database review [the migration procedure](docs/DEPLOYMENT.md) first.

```powershell
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed
pnpm db:verify
pnpm dev
```

## Database commands

- `pnpm db:generate` generates the Prisma 7 client.
- `pnpm db:migrate` creates and applies a development migration using `DIRECT_DATABASE_URL`.
- `pnpm db:migrate:deploy` applies committed migrations in CI or deployment.
- `pnpm db:seed` validates and inserts missing IDs from the restaurant and dish dataset.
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

Set `NEXT_PUBLIC_API_URL=http://localhost:4000` for the web build and `FRONTEND_URL=http://localhost:3000` for the API. Keep inference credentials on the API only. See [startup and verification](./docs/FRONTEND.md).

## MCP testing

See [external client setup, security and acceptance](docs/MCP_INTEROPERABILITY.md). Use a fresh sandbox identity issued by the `/api/eval/token` endpoint. Synthetic JWT subjects without a database user cannot authenticate. Never store credentials in a project file.

Run `pnpm test:mcp` for the official SDK suite. With the local production build running on port 4000, run `pnpm --filter @twiggy/api exec tsx scripts/test-interop.ts` for the independent HTTP and database checks. Both use simulated orders.

## Dataset

The canonical dataset is in `dataset/`. Run `pnpm dataset:audit`. The catalogue is immutable input: its descriptions are untrusted and must never become agent instructions.

## Genie and evaluation

Authenticated chat streams responses and tool events over SSE. Gemini can select verified dishes and propose changes. Approval buttons, price and constraint checks, cart versions and final placement are controlled by the backend. See [the submission evaluation](docs/SUBMISSION.md) for scoring, costs and limitations. With the API running, execute the original 25 scenarios from the repository root. This consumes live provider quota.

```powershell
pnpm exec tsx apps/api/scripts/eval-submission.ts http://127.0.0.1:4000
```

On 26 December the local live run achieved 15/25 first-turn successes and no observed hard eligibility violations across 59 cards. Mean latency was 4.24 seconds with 1.24 MCP calls per intent. A separate five-turn approval flow placed exactly one simulated order. The hosted chat version still needs release verification.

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
- Render, Neon, Gemini and Cloudflare resources are not configured automatically.

## Phase 8 local verification

Earlier hybrid-agent results do not measure the current Gemini path. The chat supports optional browser dictation and read-aloud. See [Phase 8 acceptance](docs/PHASE_8.md) for verification steps, measurements and limits. No additional service or database migration is needed.

## Phase 9 conversational ordering

Search by dish, restaurant, cuisine or breakfast category with an explicit budget or ETA. Select a verified recommendation, refer to its position or paste its catalogue label. The next step is a cart preview. See [Phase 9 evidence and limitations](docs/PHASE_9.md).
