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
- **Branch:** existing production branch `main`. Only promote an approved revision. Compare the deployed Git SHA on both hosts.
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
FRONTEND_URL=https://twiggy-genie-two-lime.vercel.app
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

Confirm the direct and pooled URLs point to the same intended branch. The submission database used four migrations. This branch requires a fifth, 20261227100000_saved_tastes. Review the SQL, confirm a recovery point and run `pnpm exec prisma migrate status` against the approved target. After approval, run `pnpm db:migrate:deploy` before starting the new API. Verify existing counts with `pnpm db:verify`. Never reseed the existing deployment. The full sequence below is for a new database only.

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

Use the deployed Render origin for the simulated order check.

```powershell
pnpm smoke:mcp https://twiggy-genie-api-snaw.onrender.com
```

The script does not print bearer tokens. It:

1. Waits for health with a bounded cold-start window (default 60 seconds; configure `PUBLIC_MCP_READINESS_TIMEOUT_MS`, from 1 to 300000).
2. Creates a fresh evaluation user.
3. Performs an unauthorized MCP rejection check.
4. Initializes the official MCP client.
5. Checks the eight mandatory tools plus `update_cart` and `set_order_constraints`. Separately check the three preference tools with `tools/list`. Production registers 13 tools. The non-production diagnostic `ping_twiggy` brings the local total to 14.
6. Searches, opens a menu, adds D2114, previews, places and tracks.

The result reports `coldStartLatencyMs` separately from the later health request latency. The readiness deadline also bounds each individual health request.

After release approval, check auto-deploy settings before pushing. Deploy the approved SHA on Render first. Check health, readiness and the SDK smoke, then publish the same revision to Vercel. Verify the public integrations page, sign-in, streaming, preview approval and terminal tracking. If verification fails, restore the previous known-good deployments on both hosts. The previous release can ignore the additive taste columns. Preserve data on rollback.

## MCP Inspector

Create an evaluation token in PowerShell, then pass it as `Authorization: Bearer <token>` to the Inspector HTTP transport:

```powershell
$response = Invoke-RestMethod `
  -Method Post `
  -Uri "https://twiggy-genie-api-snaw.onrender.com/api/eval/token" `
  -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
```

Use `http://localhost:4000/mcp` locally or `https://twiggy-genie-api-snaw.onrender.com/mcp` publicly.

## Cold starts and restart recovery

Render Free and Neon scale-to-zero may introduce startup latency. The API starts its HTTP listener without waiting for database readiness, while `/api/ready` reports database availability.

The simulator recovers unfinished orders after startup. It schedules persisted `nextTransitionAt` timestamps and does not continuously poll when idle. Database operations use a bounded pool and one process-local simulator instance.

Set `MCP_DIAGNOSTICS=true` temporarily when diagnosing MCP or simulator latency. It emits correlated request IDs, operation names, safe error types and elapsed times without recording request bodies, tokens or user identifiers.

## Vercel frontend

The [live static export](https://twiggy-genie-two-lime.vercel.app) uses the existing [Render API](https://twiggy-genie-api-snaw.onrender.com). Keep FRONTEND_URL=https://twiggy-genie-two-lime.vercel.app on Render. Check the linked branch and service settings before any approved release.

- Framework preset Other, repository root as working directory, Node 24.x and pnpm 10.30.0.
- Install with `pnpm install --frozen-lockfile`. Build with `pnpm --filter @twiggy/shared build && pnpm build:web`.
- Publish `apps/web/out`. No server functions, dynamic redirects or Next.js runtime are needed.
- Set `NEXT_PUBLIC_API_URL=https://twiggy-genie-api-snaw.onrender.com` in the Vercel build environment. Rebuild after changing it. Do not place server credentials on Vercel.
- Configure the API FRONTEND_URL with the exact deployed HTTPS origin, without a path or trailing slash. Enable Genie and its existing provider configuration only on the backend.
- Verify health, readiness, authenticated chat, CORS, history and checkout on the deployed pair before release. See [frontend guide](./FRONTEND.md) for local checks.

## Streaming requirements

Keep the API and simulator on one instance and enable response streaming through the proxy. Preserve the frontend origin, Authorization header and text/event-stream responses. A restart drops in-memory listeners. The simulator resumes from persisted state and reconnecting clients receive a new snapshot. No heartbeat traffic is necessary. Static hosting still requires the public API base and HTTPS for browser speech when supported.

### Optional speech authorization

Set `VOICE_PROVIDERS=sarvam` or `VOICE_PROVIDERS=sarvam,groq` on Render. Supply `SARVAM_API_KEY` and, for Groq, `GROQ_API_KEY` as private service secrets.

- **Restricted by default.** Keep `VOICE_ALLOW_ALL_AUTHENTICATED=false` or omit it. Set `VOICE_USER_IDS` to comma-separated authorized account IDs. An empty list permits no paid use.
- **All authenticated accounts.** Explicitly set `VOICE_ALLOW_ALL_AUTHENTICATED=true` only with billing approval. This skips the user list for signed-in callers. It preserves authentication, provider selection, credential checks, size limits and throttling.

Verify `GET /api/speech` with an authenticated account. A visible provider indicates authorization, not transcription quality. Verify microphone permission, provider quota, editable drafts and playback separately.

## Catalogue packaging

Keep dataset/dishes.json and dataset/restaurants.json at the repository root when starting the API from source or apps/api/dist. The immutable catalogue index loads on process startup and must match the seeded catalogue. A deployment that copies dist alone will lack these files. The existing root-based build and start commands need no new environment settings.
## Recovery drill

Before approving the migration, record the current API and frontend deployment IDs, Git SHAs and Neon branch. Create a recovery branch at the pre-migration point and verify it opens with the expected counts. If application checks fail, stop new traffic and restore both previous deployments. Leave the additive columns in place. For suspected data damage, isolate writes, restore into a separate branch, reconcile later orders and validate counts and ownership there. Only switch both database URLs after explicit approval. Never overwrite the live branch during the drill.

## Bonus release gates

- [ ] Confirm the public repository creation time against the official unlock and review the approved commit. Verify Vercel and Render Git linkage, production branch and auto-deploy controls. Keep main protected until approval.
- [ ] Review the fifth migration on a staging branch and verify the production database recovery point. Apply only approved pending migrations. Check catalogue counts without seeding.
- [ ] Check Render server secrets, Gemini quota and flags, exact CORS origin, simulator, speech keys and intended access mode. Do not expose credentials to the frontend.
- [ ] Confirm Vercel root, build and export paths above. Set NEXT_PUBLIC_API_URL for Production and Preview separately. An unmatched preview origin needs a separate matching API origin configuration.
- [ ] After a separately approved deployment, verify health, readiness, evaluation identity, all mandatory tools, current preferences, authenticated streaming, voice fallback, stale preview rejection, second confirmation and tracking on the actual hosts.
