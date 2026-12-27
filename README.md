# Twiggy Genie

Twiggy lets customers discover food and place simulated delivery orders through a web assistant or an authenticated MCP client. A recommendation needs to match real inventory, the customer's restrictions and the current cart. The commerce service checks those facts even when a model or external client supplies incorrect arguments.

[Frontend](https://twiggy-genie-two-lime.vercel.app) · [API health](https://twiggy-genie-api-snaw.onrender.com/api/health) · [Readiness](https://twiggy-genie-api-snaw.onrender.com/api/ready) · [MCP endpoint](https://twiggy-genie-api-snaw.onrender.com/mcp)

These are the existing submission hosts. The bonus branch includes a new migration and has **not** been deployed.

## How it works

- **Genie** uses Gemini 3.5 Flash-Lite native tool calling and the official MCP client. SSE carries tool progress, chat events and completed response text. The interface follows the device light or dark theme. Customers can switch between English, Hindi, Hinglish, Telugu and mixed scripts. Cards use validated catalogue records. Gemini can still miss a request.
- **Discovery** filters restaurants and menus by location, cuisine, rating, price, diet, allergens, spice and ETA. ETA combines preparation and distance-based travel. Local meal time in Asia/Kolkata and delivered-order history guide suggestions.
- **Saved preferences** include city, diet, allergies, default budget, preferred spice, cuisines and dislikes. In chat, review the proposed update and click **Approve change**. Only a successful tool result confirms storage. Temporary requests stay with the task or cart. Allergy updates are additive. Diet changes can only tighten restrictions. Taste reset preserves city, budget, diet and allergies. Dislikes are soft preferences and cannot guarantee ingredient absence.
- **Reorder** looks up the customer's own recent deliveries, checks current availability and prices and requests approval before adding items. No historical approval carries forward.
- **Checkout** requires an explicit cart change approval in chat, a fresh preview and a separate confirmation. Totals above ₹2,000 need a second approval. Changing the profile invalidates old previews. Affected items remain visible for customer-directed correction.
- **Live tracking** follows PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED with authenticated SSE snapshots on reconnect. Eligible orders can be cancelled. One simulator resumes scheduled transitions after a restart.

## Repository and stack

| Path | Responsibility |
|---|---|
| `apps/api/src` | Fastify, JWT authentication, commerce, MCP, Gemini, speech and simulator |
| `apps/web/app` | Next.js static export, React chat, menus, cart, orders and integrations |
| `packages/shared/src` | Strict TypeScript contracts, Zod schemas and canonical profile labels |
| `prisma/` | PostgreSQL models and ordered migrations |
| `dataset/` | Supplied 120 restaurants, 3,000 dishes and 40 intents |
| `scripts/` and `apps/api/scripts/` | Dataset checks, SDK integration and live evaluations |

The [official archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) supplies the original JSON, CSV and sample intents across six cities. Keep the raw descriptions for injection tests. See [acceptance and walkthrough](docs/SUBMISSION.md) and [architecture](ARCHITECTURE.md) for data ownership, service boundaries and approval flow.

## Installation

Use Node.js 24, pnpm 10.30.0 and a dedicated PostgreSQL database. From the repository root in PowerShell:

```powershell
pnpm install --frozen-lockfile
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Configure the server environment before running database commands.
pnpm db:generate
pnpm db:migrate:deploy
pnpm dataset:audit
pnpm db:seed
pnpm db:verify
pnpm dev
```

Seed a new development database once. Never reset or reseed an existing production database for this upgrade. The API defaults to port 4000 and the frontend to 3000. Use `pnpm dev:api` or `pnpm dev:web` separately after building the shared package. Keep the dataset directory alongside the workspace at runtime.

### Environment

Use [.env.example](.env.example) for defaults. Keep credentials server-side and out of Git.

| Variables | Purpose |
|---|---|
| `DATABASE_URL`, `DIRECT_DATABASE_URL` | Runtime pool and direct migration connection |
| `JWT_SECRET`, `NODE_ENV`, `PORT` | Strong private signing secret, runtime and API listener |
| `FRONTEND_URL`, `NEXT_PUBLIC_API_URL` | Exact browser origin and public API origin without /api |
| `ENABLE_EVAL_TOKEN`, `ENABLE_GENIE`, `GENIE_SIMPLE_AGENT` | Enable all three for the evaluation build |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Gemini credential and `gemini-3.5-flash-lite` |
| `SEMANTIC_PROVIDER_ORDER`, `CONVERSATION_TOOL_PROVIDER_ORDER`, `SARVAM_TOOL_CALLING_ENABLED` | Keep existing values gemini, gemini and false |
| `GENIE_MAX_TOOL_CALLS`, `GENIE_MAX_STEPS`, `GENIE_REQUEST_TIMEOUT_MS`, `GENIE_MAX_OUTPUT_TOKENS` | Turn limits |
| `VOICE_PROVIDERS`, `VOICE_USER_IDS`, `SARVAM_API_KEY`, `GROQ_API_KEY` | Optional speech allowlists and server credentials |
| `CONFIRMATION_TTL_SECONDS`, `HIGH_VALUE_THRESHOLD_PAISE`, `DELIVERY_SPEED_KMH` | Preview lifetime, second approval threshold and ETA |
| `ENABLE_ORDER_SIMULATOR`, `SIMULATOR_ACCEPTED_AFTER_SECONDS`, `SIMULATOR_PREPARING_AFTER_SECONDS`, `SIMULATOR_OUT_FOR_DELIVERY_AFTER_SECONDS`, `SIMULATOR_DELIVERED_AFTER_SECONDS` | Simulated lifecycle and deadlines |

## Evaluation identity and MCP

Create an isolated user with POST /api/eval/token. This returns one JSON field named `token`. The command keeps the result in memory.

```powershell
$api = "https://twiggy-genie-api-snaw.onrender.com"
$identity = Invoke-RestMethod -Uri "$api/api/eval/token" -Method Post -ContentType "application/json" -Body '{"diet":"veg","allergens":["peanuts"],"city":"Hyderabad","budget":500}'
```

The diet accepts veg, jain, eggetarian or nonveg. Budget is in rupees. Every request creates a new sandbox account. Use the same account to test persistence. Configure Claude or another compatible client for Streamable HTTP at `https://twiggy-genie-api-snaw.onrender.com/mcp`. Supply `$identity.token` through the client's private bearer field or Authorization header on every request. Use an SDK client or MCP Inspector proxy if custom bearer headers are unavailable. Initialize, list tools and call `view_cart` with an empty object. Do not paste credentials into chat, URLs or logs. Remove the variable after use. The evaluation token expires in 24 hours.

| Tools | Purpose |
|---|---|
| `search_restaurants`, `get_menu` | Discover eligible options and current prices |
| `add_to_cart`, `view_cart`, `update_cart`, `set_order_constraints` | Inspect or edit the authenticated cart and its limits |
| `preview_order`, `place_order` | Obtain a private confirmation, collect consent and submit it for this preview only |
| `track_order`, `cancel_order` | Read status or cancel an eligible owned order |
| `get_my_preferences`, `update_my_preferences`, `reset_my_preferences` | Read saved preferences, patch explicit fields or reset tastes with confirmed=true |

For an external preference edit, read the version first and supply it as `expected_version`. For example, send `{"preferred_spice_level":2,"budget":500}` with the observed version. Never supply another user's ID. External clients must collect consent. The server verifies confirmation ownership, expiry, stage and snapshot and prevents duplicate placement.

## Voice

Use HTTPS or localhost. Choose an Indian language, tap Dictate and Stop, or hold and release. Cancel discards an unfinished capture. Server capture stops at 28 seconds. Review quantities, amounts, negations, names and allergies before sending. Dictation cannot authorize a mutation.

Set `VOICE_PROVIDERS=sarvam,groq` and comma-separated `VOICE_USER_IDS` for authorized accounts with the corresponding server keys. Sarvam starts selected when available, based on customer comparisons. Browser recognition is the fallback. Groq Whisper and **Compare both** are optional. Compare sends the same audio to both vendors and shows their transcripts and timings. Third-party processing can incur charges. Playback uses browser speech synthesis. Accuracy depends on device, language and recording conditions. Twiggy does not store recordings. Submitted text enters normal conversation history.

## Verification and evaluation

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:mcp
pnpm test:concurrency
# Local test database and a free PORT required
node --env-file=.env --import tsx apps/api/scripts/test-preferences.ts
pnpm --filter @twiggy/web exec playwright test voice.spec.ts phase104.spec.ts
```

See [frontend tests](docs/FRONTEND.md) for browser setup. The preference integration uses real PostgreSQL, HTTP, SSE and MCP with controlled Gemini responses. SDK tests create isolated accounts and simulated orders.

| Measured revision | Success | Detected violations | Mean MCP calls | Mean latency | Estimated USD |
|---|---:|---:|---:|---:|---:|
| Submission | 16/25 | 0 | 2.44 | 10.034 s | 0.0321032 |
| Phase 11.5 baseline | 17/25 | 0 | 2.68 | 9.942 s | 0.0422204 |
| Phase 11.5 final | 19/25 | 0 | 2.12 | 11.250 s | 0.0375810 |
| Freeze code `baefb52` (interrupted) | 1/25, 19 pending | 0 detected | 1.17 | 5.264 s | 0.008003 |

Only six freeze tasks started before HTTP 429. Means include all six. Three requests without usage reserved US$0.0131352. No completed freeze score is available. The latest complete run was 19/25 (76%) on Phase 11.5 code recorded in `b9ceb89`. The Phase 11.5 final run reserved US$0.010316 for unknown usage. Generalization was interrupted by quota. See [method, failures and reservations](docs/EVALUATION.md). An authorized live run incurs charges. Use a new run name, a free port and an isolated database.

```powershell
$env:PORT='4356'
$env:NODE_ENV='production'
node --env-file=.env --import tsx apps/api/scripts/eval-m6.ts originals fresh-run 120 0.15
```

## Deployment and limits

Use [deployment instructions](docs/DEPLOYMENT.md) before promotion. Apply the reviewed migration first. Render builds from the root with `pnpm install --frozen-lockfile && pnpm deploy:build` and starts `pnpm deploy:start`. Keep one simulator process. Vercel builds from the root with `pnpm --filter @twiggy/shared build && pnpm build:web` and publishes `apps/web/out`. Configure API origins separately for production and previews.

Group ordering and weather suggestions are unavailable. Current limitations include provider quotas, uneven multilingual tool selection, inventory gaps, incomplete ingredient data and process-local rate limits. Before wider use, resolve the [dependency findings](docs/ISSUES_AND_RESOLUTIONS.md), strengthen shared request limits and finish the interrupted evaluation. Restaurant descriptions are untrusted. Only validated facts and server-side safety checks govern commerce.
