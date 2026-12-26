# Render Deployment

## Prerequisites

- Node.js 24 (pinned by `.nvmrc`)
- pnpm 10.30.0 (`packageManager`)
- Existing Neon project and linked branch
- Render account

## Render settings

Use one Free Web Service:

- **Name:** `twiggy-genie-api`
- **Runtime:** Node
- **Plan:** Free
- **Branch:** `main`
- **Root directory:** repository root (`.`)
- **Build command:** `pnpm install --frozen-lockfile && pnpm deploy:build`
- **Start command:** `pnpm deploy:start`
- **Health check path:** `/api/health`
- **Instance count:** one

The repository includes `render.yaml` as a blueprint. Credentials are dashboard-only and must not be committed.

## Required environment variables

Set in the Render dashboard:

```text
NODE_ENV=production
DATABASE_URL=<pooled Neon application URL with sslmode=verify-full>
DIRECT_DATABASE_URL=<direct Neon migration URL with sslmode=verify-full>
JWT_SECRET=<long random secret>
FRONTEND_URL=<deployed frontend URL>
ENABLE_EVAL_TOKEN=true
CONFIRMATION_TTL_SECONDS=300
HIGH_VALUE_THRESHOLD_PAISE=200000
DELIVERY_SPEED_KMH=20
ENABLE_ORDER_SIMULATOR=true
GEMINI_API_KEY=<dashboard-secret>
GEMINI_MODEL=gemini-3.5-flash-lite
ENABLE_GENIE=true
GENIE_SIMPLE_AGENT=true
SEMANTIC_PROVIDER_ORDER=gemini
CONVERSATION_TOOL_PROVIDER_ORDER=gemini
SARVAM_TOOL_CALLING_ENABLED=false
GENIE_MAX_TOOL_CALLS=8
GENIE_MAX_STEPS=8
GENIE_REQUEST_TIMEOUT_MS=90000
GENIE_MAX_OUTPUT_TOKENS=1024
SIMULATOR_ACCEPTED_AFTER_SECONDS=5
SIMULATOR_PREPARING_AFTER_SECONDS=10
SIMULATOR_OUT_FOR_DELIVERY_AFTER_SECONDS=25
SIMULATOR_DELIVERED_AFTER_SECONDS=45
```

Render supplies `PORT`. Do not set a local port value for production.

`GROQ_API_KEY` is not required.

Set `sslmode=verify-full` on both PostgreSQL connection URLs. Preserve all provider-supplied query parameters; replace an existing `sslmode` value rather than removing other options. This verifies both the certificate chain and server hostname.

## Neon and migrations

Reuse the existing Neon database and branch. Never run `prisma migrate reset` or seed destructively.

Compare the Render database branch with the verified branch privately. The checked branch already has all four migrations and the complete catalogue. Skip both writes on that branch. For a new database only, confirm the direct and pooled URLs point to the same intended branch. Run the following from the repository root with Node 24 and pnpm 10.30.0. Review pending migrations before applying them.

```powershell
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed
pnpm db:verify
```

Seeding inserts missing IDs with duplicate skipping. It does not repair an existing conflicting record. Never reset the database.

Free Render does not require migration execution during service startup. Normal startup does not seed the catalogue.

## Health and readiness

- `GET /api/health` is lightweight liveness.
- `GET /api/ready` performs one database readiness query.

Configure infrastructure health checks on `/api/health` only. Do not continuously poll `/api/ready` or another database-dependent endpoint.

## Public MCP smoke test

After a public URL is supplied:

```powershell
pnpm smoke:mcp https://your-service.onrender.com
```

The script does not print bearer tokens. It:

1. Waits for health with a bounded cold-start window (default 60 seconds; configure `PUBLIC_MCP_READINESS_TIMEOUT_MS`, from 1 to 300000).
2. Creates a fresh evaluation user.
3. Performs an unauthorized MCP rejection check.
4. Initializes the official MCP client.
5. Verifies all ten tools.
6. Searches, opens a menu, adds D2114, previews, places and tracks.

The result reports `coldStartLatencyMs` separately from the later health request latency. The readiness deadline also bounds each individual health request.

No public URL is assumed to be deployed by this repository.

## MCP Inspector

Create an evaluation token in PowerShell, then pass it as `Authorization: Bearer <token>` to the Inspector HTTP transport:

```powershell
$response = Invoke-RestMethod `
  -Method Post `
  -Uri "https://your-service.onrender.com/api/eval/token" `
  -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
```

Use `http://localhost:4000/mcp` locally or `https://your-service.onrender.com/mcp` publicly.

## Cold starts and restart recovery

Render Free and Neon scale-to-zero may introduce startup latency. The API starts its HTTP listener without waiting for database readiness, while `/api/ready` reports database availability.

The simulator recovers unfinished orders after startup. It schedules persisted `nextTransitionAt` timestamps and does not continuously poll when idle. Database operations use a bounded pool and one process-local simulator instance.

Set `MCP_DIAGNOSTICS=true` temporarily when diagnosing MCP or simulator latency. It emits correlated request IDs, operation names, safe error types and elapsed times without recording request bodies, tokens or user identifiers.

## Cloudflare Pages

For the fastest path, use [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) after approval. In Workers & Pages, choose Create application, Get started under Pages, then Drag and drop your files. Upload the static export with index.html at the archive root. A direct-upload project cannot switch to Git integration later. For a Git-connected build instead, use the settings below.

On the existing Render service, check the linked repository and branch, turn off automatic deployments before pushing and use the [Save only](https://render.com/docs/configure-environment-variables) option for environment edits. Do not create a second service. After release approval and Pages upload, set FRONTEND_URL to the actual HTTPS origin, save and manually deploy the approved revision. Do not assume that editing render.yaml updates an existing service. The previous hosted version had no chat route.

- Repository root as working directory, Node 24.24.0 and pnpm 10.30.0.
- Build with `pnpm install --frozen-lockfile && pnpm --filter @twiggy/shared build && pnpm build:web`.
- Publish `apps/web/out`. No server functions, dynamic redirects or Next.js runtime are needed.
- Set `NEXT_PUBLIC_API_URL=https://twiggy-genie-api-snaw.onrender.com` in the Pages build environment. Rebuild after changing it. Do not place server credentials on Pages.
- Configure the API FRONTEND_URL with the exact deployed HTTPS origin, without a path or trailing slash. Enable Genie and its existing provider configuration only on the backend.
- Verify health, readiness, authenticated chat, CORS, history and checkout on the deployed pair before release. See [frontend guide](./FRONTEND.md) for local checks.

## Phase 8 streaming requirements

Keep the API and simulator on one instance and enable response streaming through the proxy. Preserve the frontend origin, Authorization header and text/event-stream responses. A restart drops in-memory listeners. The simulator resumes from persisted state and reconnecting clients receive a new snapshot. No heartbeat traffic is necessary. Static hosting still requires the public API base and HTTPS for browser speech when supported. No new secrets, services or paid upgrades are required.

## Phase 9 catalogue packaging

Keep dataset/dishes.json and dataset/restaurants.json at the repository root when starting the API from source or apps/api/dist. The immutable catalogue index loads on process startup and must match the seeded catalogue. A deployment that copies dist alone will lack these files. The existing root-based build and start commands need no new environment settings.
