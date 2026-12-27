# Twiggy Genie

Twiggy Genie is an AI-powered food delivery prototype for six Indian cities. The static Next.js frontend integrates authenticated Genie chat, the dish catalogue, live cart and simulated order tracking. [Frontend guide](./docs/FRONTEND.md) · [Desktop preview](./docs/screenshots/landing-1440.png) · [Mobile preview](./docs/screenshots/chat-mobile.png)

## Submission endpoints

- [Public API](https://twiggy-genie-api-snaw.onrender.com/api/health) and [database readiness](https://twiggy-genie-api-snaw.onrender.com/api/ready)
- Streamable HTTP at `https://twiggy-genie-api-snaw.onrender.com/mcp`
- [Live Genie frontend](https://twiggy-genie-two-lime.vercel.app) on Vercel connects to [Render](https://twiggy-genie-api-snaw.onrender.com).

The endpoints above serve an earlier deployment. This candidate has not been published.

[Compliance and live results](docs/SUBMISSION.md) · [Deployment](docs/DEPLOYMENT.md) · [Architecture](ARCHITECTURE.md)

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

Fastify serves REST, authenticated chat SSE and the official MCP transport over shared PostgreSQL commerce services. Gemini chooses tools and verified catalogue IDs. The browser displays matching cards, tool progress, a live cart and five-stage order tracking. Server-side checks bind approved edits and checkout to the current customer and preview. External clients must obtain consent before placement.

The local candidate adds reconnecting chat tracking, optional preferences from up to 30 delivered orders, Asia/Kolkata meal context and a public `/integrations/` guide. Current requests override inferred preferences. Safety rules always apply.

**Local bonus branch** — The unchanged original suite improved from 17/25 to 19/25 (76%) with zero detected constraint violations. Average calls fell from 2.68 to 2.12, but latency increased from 9.942 to 11.250 seconds. Final estimated inference cost was US$0.037581 plus US$0.010316 reserved for missing usage. One incomplete HTTP 500 trace counts as a failure. See [evaluation details](docs/EVALUATION.md) for evidence and limitations.

**Earlier submission release** — 16/25 tasks passed (64%). The scorer detected **0 constraint violations**. Mean per task was **2.44 MCP calls** and **10.034 seconds** end to end. Estimated inference cost was **US$0.0321032 total**. The [25 live original tasks](docs/EVALUATION.md) on `a32fd6d` used 75 Gemini requests and produced three approved simulated orders. The earlier hosted MCP simulation passed 15/15 categories. It tested backend controls separately.

After setup, use a unique run name and an unused port for a paid reproduction. The runner starts its own API.

```powershell
$env:PORT='4356'
$env:NODE_ENV='production'
node --env-file=.env --import tsx apps/api/scripts/eval-m6.ts originals release-105 120 0.15
```

## Commerce REST endpoints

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

## Order endpoints

Authenticated endpoints:

- `POST /api/orders/preview`
- `POST /api/orders/place`
- `GET /api/orders`
- `GET /api/orders/:orderId`
- `POST /api/orders/:orderId/cancel`

Preview tokens are cryptographically random, stored as SHA-256 hashes and expire after `CONFIRMATION_TTL_SECONDS`. Totals strictly above `HIGH_VALUE_THRESHOLD_PAISE` require separate challenge and final-preview confirmations. The simulator is accelerated: 5, 10, 25 and 45 seconds for accepted, preparing, out-for-delivery and delivered transitions.

## Known limitations

- Nine tasks failed, including incomplete orders, clarification and relevance misses. Two original cases cannot fully demonstrate their guardrails. Read the [scoring limitations](docs/EVALUATION.md#failure-interpretation).
- Cold starts, model variability and quotas affect chat. One API process runs the simulator and limits sandbox issuance. Evaluation users persist.
- Review [security and dependency exposure](docs/ISSUES_AND_RESOLUTIONS.md) and [submission gates](docs/SUBMISSION.md) before release. No real payments or deliveries.

## Voice ordering on the local bonus branch

Use HTTPS or localhost. In Genie choose English (India), हिन्दी or తెలుగు. Tap Dictate to start and tap Stop to finish, or hold while speaking and release. Cancel or press Escape to discard a recording. Browser dictation stops after 30 seconds. Server capture stops at 28 seconds. Review the editable message carefully, especially quantities, prices, allergies and negations. Send it like any other chat message. Use the visible approval buttons for changes and checkout. Read aloud, stop and replay are optional.

Browser recognition and playback use the available system voices. Browser vendors may process speech remotely. To enable dedicated transcription after cost approval, set server-only `VOICE_PROVIDERS=sarvam,groq` (or one provider), `VOICE_USER_IDS` to comma-separated authorized user IDs and the corresponding `SARVAM_API_KEY` or `GROQ_API_KEY`. Restart the API. Both allowlists default to empty. The authenticated provider selector appears only for eligible accounts on compatible browsers. Choose a provider before recording. Audio goes to the named third party on Stop. Cancel before Stop to discard. Cancelling an upload cannot retract a provider request. No automatic paid fallback occurs.

Select **Compare both** to send identical audio to both services. The panel shows transcripts, clip duration and server turnaround. The first available text opens as an editable draft. This order does not indicate an accuracy ranking. Reviewed messages use ordinary authenticated chat history. Twiggy does not save recordings. No provider has yet won a human speech comparison. Browser synthesis remains the playback path pending consent and quality evidence for hosted synthesis.

### Comparing recognition quality

With consent, record the same speakers and devices in quiet and noisy rooms. Keep clips and reference transcripts under ignored temporary/ only. Include Indian English, Hindi, Hinglish, Telugu and Telugu-English. Include catalogue names, amounts, quantities, allergy exclusions, approval and refusal. Mark the intended constraints before testing. After provider authorization and cost approval, compare identical files with [Sarvam transcription](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe) and [Groq Whisper](https://console.groq.com/docs/speech-to-text). For browser-only recognition, repeat the same utterances live and label that comparison separately. Record exact dish, amount, quantity, allergy and polarity matches, missed negations, latency to final text and estimated charge per clip. Review every safety mismatch before comparing overall word error or cost. No real microphone benchmark is claimed here.
