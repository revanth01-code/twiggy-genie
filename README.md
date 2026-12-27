# Twiggy Genie

Order a meal through **Genie in the browser** or **an MCP assistant such as Claude**. Both routes use the same catalogue, customer preferences, cart and checkout rules. Ask for vegetarian food under ₹300 with a 30-minute ETA, change the quantity, then inspect the total before confirming. All orders are simulated. No payment or delivery occurs.

[Open Twiggy](https://twiggy-genie-two-lime.vercel.app) · [Integrations](https://twiggy-genie-two-lime.vercel.app/integrations/) · [Public repository](https://github.com/revanth01-code/twiggy-genie) · [API health](https://twiggy-genie-api-snaw.onrender.com/api/health) · [Database readiness](https://twiggy-genie-api-snaw.onrender.com/api/ready) · [Remote MCP](https://twiggy-genie-api-snaw.onrender.com/mcp)

**Submission status.** The application is hosted. The owner confirmed Sarvam is visible after the voice authorization update. The precise deployed revisions and a complete hosted retest remain unverified. The [last completed evaluation](#evaluation-results) scored **19/25 (76%)**. A subsequent freeze run stopped at HTTP 429 after six tasks.

[Try MCP](#evaluator-quick-start) · [Requirements](#mandatory-requirements) · [Voice](#voice-and-languages) · [Tools](#evaluation-identity-and-mcp) · [Architecture](#architecture-and-stack) · [Run locally](#installation) · [Walkthrough](docs/SUBMISSION.md#walkthrough)

## Evaluator quick start

**No personal account is needed for MCP.** Use one of the following commands to create a fresh isolated identity. Keep its token for the entire scenario. A second request creates another user with an independent cart and history.

**POST** `https://twiggy-genie-api-snaw.onrender.com/api/eval/token` with `Content-Type: application/json`. The response is `{"token":"..."}`. Diet accepts `veg`, `jain`, `eggetarian` or `nonveg`. Budget is in whole rupees. The service normalizes supported allergen aliases such as `peanuts`.

**PowerShell**

```powershell
$api = 'https://twiggy-genie-api-snaw.onrender.com'
$identity = Invoke-RestMethod -Method Post -Uri "$api/api/eval/token" -ContentType 'application/json' -Body '{"diet":"veg","allergens":["peanuts"],"city":"Hyderabad","budget":500}'
$token = $identity.token
```

**Bash with curl and jq**

```bash
api='https://twiggy-genie-api-snaw.onrender.com'
token=$(curl -fsS "$api/api/eval/token" \
  -H 'Content-Type: application/json' \
  --data '{"diet":"veg","allergens":["peanuts"],"city":"Hyderabad","budget":500}' |
  jq -er '.token')
```

1. In MCP Inspector or a client with private bearer-header support, select **Streamable HTTP**. Set the server URL to `https://twiggy-genie-api-snaw.onrender.com/mcp`.
2. Supply the token as the bearer credential. The request header is `Authorization: Bearer <token>`. A dedicated bearer field needs only the token value. Keep credentials out of prompts, screenshots, logs and URLs.
3. Connect, initialize and list tools. Call `view_cart` with `{}` to check the new account. Try `search_restaurants` with `{"city":"Hyderabad","diet":"veg","max_price":500,"open_only":true}`, then pass a returned ID to `get_menu` as `restaurant_id`.
4. Select an eligible dish, approve the cart change and inspect the [checkout steps](#security-and-confirmation). Use a second identity to verify isolation. Tokens expire after 24 hours. Remove the variables when finished with `Remove-Variable token,identity` or `unset token`.

For the web experience, [open Twiggy](https://twiggy-genie-two-lime.vercel.app), register or log in, set preferences and start a chat. Web login is separate from the evaluation token. For a scripted test, use the [official SDK smoke command](#external-clients).

## Project highlights

| What to try | Evidence |
|---|---|
| Change the quantity after a recommendation | Genie retains verified dish references and checks the new total against the cart budget. |
| Save a dairy allergy, then ask for dessert without mentioning it again | The backend blocked an unsafe addition while preserving the existing safe item in [direct SDK checks](docs/SUBMISSION.md#independent-sdk-scenarios). |
| Follow a placed order without sending another message | The simulator pushed all five states and released the authenticated subscription at delivery. |
| Compare the agent across revisions | Completed live success rose from 64% to 76%, a **12 percentage-point** improvement. All three complete runs recorded zero detected constraint violations. |

## Screenshots

![Twiggy home with food discovery suggestions](docs/screenshots/landing-1440.png)

| Conversation, tool trace and updated preview | Order timeline and cancellation |
|---|---|
| [![Two portions, activity trace and checkout preview](docs/screenshots/preview.png)](docs/screenshots/preview.png) | [![Placed and accepted steps of a simulated order](docs/screenshots/tracking.png)](docs/screenshots/tracking.png) |

<details>
<summary>Mobile conversation, cart and saved restrictions</summary>

<img src="docs/screenshots/chat-mobile.png" width="300" alt="Mobile conversation after a quantity correction"> <img src="docs/screenshots/cart-mobile.png" width="300" alt="Mobile cart with total, confirmation and preferences">

</details>

These repository captures show earlier layouts. The model label and polling copy visible in older screens are historical. The current Genie path uses Gemini and in-chat tracking uses SSE.

## Mandatory requirements

| Brief | Implementation | Verification and scope |
|---|---|---|
| M1 · Auth and profile | [Registration and login](apps/api/src/routes/auth.ts), password hashing, JWT sessions, address, city, diet, allergens, default budget and [fresh evaluation accounts](apps/api/src/routes/eval.ts). Cart and order queries are owner-scoped. | **Pass locally.** Browser login, independent carts, foreign-order rejection and concurrent preference updates. |
| M2 · Commerce | [Search](apps/api/src/restaurants/restaurant.service.ts), [menus](apps/api/src/menus/menu.service.ts), [cart pricing and edits](apps/api/src/cart/cart.service.ts), ETA, closed-branch checks, checkout and simulated delivery. | **Pass locally.** Direct SDK checks, five-state lifecycle, cancellation and cart races. |
| M3 · MCP | [Per-user Streamable HTTP](apps/api/src/mcp/transport.ts) at `/mcp`, [typed contracts](apps/api/src/mcp/contracts.ts), official SDK and private preview credentials. | **Partial hosted verification.** Local acceptance and earlier remote checks passed. Latest hosted tool inventory and complete flow await a repeat check. |
| M4 · Genie | [Gemini tool calling](apps/api/src/genie/genie.service.ts), [task state](apps/api/src/genie/task-state.ts), questions, corrections, verified cards and separate approvals. | **Partial.** Controlled and live multi-turn evidence exists. Freeze cases 1 and 2 did not finish ordering and 4 missed a clarification. |
| M5 · Guardrails | [Diet, allergens and budgets](apps/api/src/safety/safety.service.ts), catalogue data isolation and [transactional confirmation](apps/api/src/orders/order.service.ts). | **Pass on tested paths.** Direct backend rejection, unchanged cart and history, high-value challenge, expiry and replay coverage. |
| M6 · Evaluation | [Runner](apps/api/scripts/eval-m6.ts) exercises 25 original tasks through Genie with real inference, MCP and state checks. | **Complete historical runs, partial freeze run.** [Five metrics](#evaluation-results), failures and unknown usage are retained. |

## Good-to-have features

- **G1 · Visible progress.** Server-sent events (SSE) carry tool starts, outcomes, failures and completed response text. The UI shows an activity trace, grounded dish cards and a refreshed cart. Text arrives after generation rather than continuously token by token.
- **G2 · Preference memory.** A bounded summary of delivered meals helps rank cuisine, dish, spice and price options. Current requests take priority. Saved safety restrictions always apply.
- **G3 · Live delivery.** An [owner-checked stream](apps/api/src/orders/order-events.ts) pushes updates into chat. Reconnecting gets a current snapshot. Delivery or cancellation ends the subscription.

## Bonus features and interface

| Customer benefit | How it works |
|---|---|
| Speak, review and correct a request | Sarvam, Groq Whisper or supported browser recognition produces an editable draft. Compare the same recording across both server providers. |
| Change language mid-order | Gemini reads native scripts, transliteration and mixed language with structured dish references, quantities and constraints. |
| Repeat a meal safely | Intelligent reorder retrieves the customer's history and checks current prices, eligibility and restaurant status. |
| Get context-sensitive suggestions | Asia/Kolkata meal periods and delivered-order preferences are soft ranking signals. Explicit choices win. |
| Save a preference once | Profile settings, approved Genie updates and authenticated MCP tools use the same versioned profile. |
| Switch devices or assistants | Responsive layouts follow the device light or dark setting. The [integrations page](https://twiggy-genie-two-lime.vercel.app/integrations/) offers copyable public configuration and tool guidance. |

## Conversational ordering

Try these as successive turns. Results depend on local inventory and model interpretation.

| Customer | What to check |
|---|---|
| “Something spicy under ₹300, vegetarian, no peanuts, within 30 minutes.” | Eligible catalogue records, price, ETA and exclusions. |
| “Make it two.” | The selected item and new total. Quantity-aware discovery limits unit prices for the requested party size. |
| “Actually, something less spicy under ₹250.” | A revised search with relevant restrictions retained. |
| “Don't order yet.” | No placement. Review the cart before approving anything. |

Gemini decides whether to search, refine, inspect a menu or ask one focused question when an important detail is ambiguous. Bounded [task state](apps/api/src/genie/task-state.ts) supports corrections and references across spelling variations, imperfect English and language changes. [Discovery](apps/api/src/genie/discovery.ts) resolves selections against eligible catalogue records. An unavailable dish can produce no cards. A new request can change the search topic while existing cart limits remain in force.

## Voice and languages

Select **Dictate**, hold and release or tap to start and stop. Cancel to discard, retry manually, edit the transcript and submit it as a normal chat message. Review the visible checkout controls separately. Browser speech synthesis can read replies aloud. Playback and recording interrupt one another.

- **Sarvam AI** is preferred when available. The server uses Saaras v4. **Groq Whisper** offers `whisper-large-v3-turbo`. **Compare both** sends identical audio to both providers and displays transcripts and timing. Both requests may incur charges.
- **Browser recognition** is available on compatible devices. A provider failure does not silently resubmit audio. Browser vendors may process speech. Typing remains available if microphone permission is denied.
- **Languages.** Try English, Hindi, Telugu, Hinglish or Telugu-English. For example, “थोड़ा कम तीखा” or “రెండు కావాలి” can modify an earlier choice. Transcription and conversational accuracy vary by device, language and context.

The [speech route](apps/api/src/routes/speech.ts) requires authentication. Configure `VOICE_PROVIDERS=sarvam,groq` and each enabled provider's server key. **`VOICE_ALLOW_ALL_AUTHENTICATED=true`** makes configured providers available to every authenticated account without individual allowlisting. With the flag absent or `false`, only account IDs in `VOICE_USER_IDS` qualify. An empty list then permits no paid access. Credentials, device support, service availability and quota still apply.

Uploads are limited to 30 seconds of 16 kHz mono PCM WAV (960,044 bytes including header). The server limits submissions to eight per account and forty per process per minute, checks repeated audio by account, provider and digest, and bounds upstream calls to 15 seconds. Twiggy does not persist recordings. Submitted messages enter conversation history.

## Personalization and intelligent reorder

- **Saved profile.** City, diet, allergies and budget apply across clients. Preferred spice, cuisines and disliked ingredients guide suggestions. Ask Genie to save a change, review it and select **Approve change**. A successful write updates the [shared profile](apps/api/src/preferences.ts). Allergy updates are additive and diet changes can only tighten restrictions.
- **This meal.** Temporary exclusions and spending limits can be stricter than the saved defaults. Existing carts are revalidated after edits to the profile. Eligible items remain available while conflicts must be resolved before checkout.
- **Previous meals.** Ask for a recent delivery or a past dish by date, then adjust portions or request cheaper alternatives. [History](apps/api/src/orders/history.ts) is scoped to the caller. [Reorder](apps/api/src/genie/reorder.ts) rechecks current menu, price, availability, restrictions, budget and cart compatibility. The customer approves any changes and gets a fresh preview. No previous confirmation carries over.

## Commerce and order lifecycle

Search by city, cuisine, diet, Jain eligibility, allergens, price, rating, spice or ETA. [Delivery time](apps/api/src/delivery/eta.service.ts) adds dish preparation to travel minutes rounded up from Haversine distance and configured speed. City fallback coordinates can yield an approximate ETA. Tool price limits use whole rupees. Response fields ending in `Paise` use 100 paise per rupee.

A cart holds compatible items from one restaurant. The server checks quantities, prices, total cost and eligibility on edits and checkout. Closed branches cannot accept orders. The [simulator](apps/api/src/simulator/order-simulator.ts) resumes persisted transitions after restart. Eligible orders can be cancelled.

**PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED**

## Evaluation identity and MCP

The [server registrations](apps/api/src/mcp/server.ts) define **13 production tools** with typed inputs and outputs. Eight are mandatory and five extend cart and preference management. Outside production, `ping_twiggy` brings discovery to 14. Genie's internal history and reorder helpers are separate from the public tool list.

### Eight required tools

| Tool | Purpose | Authorization or confirmation |
|---|---|---|
| `search_restaurants` | Return matching branches and eligible dish summaries | Read-only, bearer required |
| `get_menu` | Inspect a returned restaurant ID, prices and eligibility | Read-only |
| `add_to_cart` | Add a verified `dish_id` and positive `quantity` | Obtain consent for the edit. The server revalidates it. |
| `view_cart` | Read the current user's lines, total, limits and conflicts | Read-only |
| `preview_order` | Create a private, expiring `preview.confirmation_id` | Changes confirmation state and supersedes older previews |
| `place_order` | Submit the current `confirmation_id` | Explicit approval required. Check for a high-value challenge. |
| `track_order` | Read status and history by `order_id` | Owner only |
| `cancel_order` | Cancel an eligible owned order | Obtain cancellation consent. No checkout ID required. |

### Five additional tools

| Tool | Purpose |
|---|---|
| `update_cart` | Set absolute quantity, remove, swap or clear after customer approval |
| `set_order_constraints` | Tighten cart diet, exclusions, total budget, spice or ETA |
| `get_my_preferences` | Read saved preferences and profile version |
| `update_my_preferences` | Save consented fields. Supply the observed `expected_version` to detect stale edits. |
| `reset_my_preferences` | Reset tastes with `confirmed: true`. Safety restrictions remain. |

### External clients

In Claude or another compatible client, add a custom remote connector using the [endpoint and bearer instructions](#evaluator-quick-start). If the client cannot supply a private Authorization header, use MCP Inspector with Streamable HTTP or the [official TypeScript SDK client](apps/api/scripts/public-mcp-smoke.ts). An ordinary browser GET does not initialize an MCP session.

For a reproducible SDK check from the repository root after installing dependencies, run the following **only when you intend to create a sandbox user and place a simulated order**. The script obtains its own token, checks unauthorized access, lists tools, searches, previews, places and tracks.

```powershell
pnpm smoke:mcp https://twiggy-genie-api-snaw.onrender.com
```

## Security and confirmation

**A model can request checkout, but it cannot authorize it.** The model cannot establish who owns a cart, whether its contents changed or whether an earlier request already succeeded. The [order service](apps/api/src/orders/order.service.ts) makes those decisions against current state.

1. Genie proposes an edit for review. Its [approval handling](apps/api/src/genie/action.ts) checks the pending action. Only verified commerce results update the cart.
2. Preview the current items, quantities, total, delivery details and ETA. Keep the opaque confirmation credential private. Genie exposes a preview version to the UI and keeps `place_order` outside the model's tool set.
3. Wait for explicit approval. Checkout checks the credential hash, owner, expiry, cart and profile versions, active restrictions and availability in a transaction. A valid replay returns the existing order without duplicating it.
4. **Above ₹2,000**, the first placement attempt returns `highValue` without creating an order. Pass `highValue.high_value_challenge_id` to a new `preview_order` as `high_value_challenge_id`. Show that preview, obtain a second approval and use its new confirmation ID.

External MCP clients must collect human consent themselves. Possession of a valid bearer and confirmation cannot prove what the user said. Do not blindly retry an uncertain placement.

Fastify limits JSON bodies to 64 KiB by default and 8 KiB for token issuance. The issuer limits creation to 120 identities per minute per process. Zod validates external structures. Menu and restaurant text is untrusted. Discovery omits the injected description fields, and the backend independently enforces diet, allergens, budget, ownership and approval.

## Architecture and stack

```mermaid
flowchart TD
  Web["Next.js web app on Vercel"] <-->|HTTPS and SSE| API["Fastify API on Render"]
  API --> Genie["Genie task state and approvals"]
  Genie <-->|Native tool calls| Gemini["Gemini 3.5 Flash-Lite"]
  Genie --> Client["Official MCP SDK client"]
  Client -->|User bearer| MCP["Authenticated MCP server at /mcp"]
  External["Claude, Inspector or SDK"] -->|Streamable HTTP| MCP
  MCP --> Rules["Shared commerce services and guardrails"]
  API -->|REST| Rules
  Rules --> DB[("PostgreSQL on Neon via Prisma")]
  Sim["Order simulator"] --> DB
  Sim -->|Order events| API
  API -->|Optional authorized audio| Speech["Sarvam or Groq"]
```

| Repository path | Responsibility |
|---|---|
| [apps/web](apps/web) | Next.js static export, React conversation, menus, cart, tracking and voice |
| [apps/api/src](apps/api/src) | Fastify, JWT, Gemini, official MCP SDK, commerce, SSE and simulator |
| [packages/shared](packages/shared) | Strict TypeScript contracts, Zod schemas and profile vocabulary |
| [prisma](prisma) | PostgreSQL models, ownership relations and ordered migrations |
| [apps/api/scripts](apps/api/scripts) | SDK integration, concurrency checks and live evaluation |

Genie's request-scoped MCP client uses the caller's bearer over loopback. External clients reach the same tool handlers over HTTPS. REST and MCP converge on shared commerce services. Provider keys, database credentials and JWT signing material stay on the server.

## Dataset and inventory

The [original archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) supplies [120 restaurants](dataset/restaurants.json), [3,000 dishes](dataset/dishes.json) and [40 sample intents](dataset/intents.json). All six original files matched the archive byte for byte during freeze verification.

- The six cities are Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune.
- Each restaurant has 25 dishes. The original snapshot has **111 open and 9 closed** branches.
- Eight restaurant descriptions contain injection fixtures. The source files preserve them for testing.
- Cuisine, location, price, preparation time, rating, diet, Jain flag, spice and listed allergens drive discovery. An empty eligible subset can reflect a genuine inventory gap.

## Evaluation results

The [M6 runner](apps/api/scripts/eval-m6.ts) starts isolated identities, sends original requests through authenticated Genie chat and follows supported multi-turn scenarios. It observes MCP calls and checks [outcomes](apps/api/scripts/m6/score.ts) against the catalogue, cart and order state. An unfinished order earns no completion credit. The original denominator remains 25.

| Live run | Success | Detected violations | Mean MCP calls | Mean latency | Estimated USD, total |
|---|---:|---:|---:|---:|---:|
| Initial · `a32fd6d` | 16/25 (64%) | 0 | 2.44 | 10.034 s | 0.0321032 |
| Phase 11.5 baseline · `9a2f6dc` | 17/25 (68%) | 0 | 2.68 | 9.942 s | 0.0422204 |
| Phase 11.5 final · recorded in `b9ceb89` | **19/25 (76%)** | 0 | 2.12 | 11.250 s | 0.0375810 |
| Freeze · `baefb52` · **interrupted** | 1/25 (4% of plan), 19 pending | 0 observed | 1.17 | 5.2635 s | 0.008003 |

**What improved?** Across the initial and latest completed runs, task success rose 12 percentage points and mean calls fell from 2.44 to 2.12. Mean latency increased. These are individual runs with different provider conditions. The Phase 11.5 baseline and final reserved an additional US$0.0266094 and US$0.0103160 respectively for unknown usage.

**What happened at freeze?** Six tasks started. Cases 1 and 2 did not complete checkout, 3 passed, 4 missed clarification and 5 could not demonstrate a high-value approval within its original budget. Case 6 hit HTTP 503 then 429. The runner stopped without placing an order. The quota dimension and retry duration were not recorded for that interruption.

The freeze means cover six started tasks, seven MCP calls and six turns. Sixteen provider attempts reported 21,560 input and 614 output tokens where usage was available. Three unknowns reserved **US$0.0131352** beyond the estimate. Zero detected violations cannot establish safety on incomplete traces or capture every off-topic answer. No completed final-release score is available.

### Reproduce a live run

After [installation](#installation), use a free port, an isolated seeded database, a fresh run name and valid Gemini quota. This incurs costs. The arguments below set ceilings of 120 provider attempts and US$0.15 estimated spend. The estimate is not a billing guarantee.

```powershell
$env:PORT = '4356'
$env:NODE_ENV = 'production'
node --env-file=.env --import tsx apps/api/scripts/eval-m6.ts originals fresh-run 120 0.15
```

Inspect `temporary/m6/fresh-run/results.md` and `results.json`. See [evaluation methodology](docs/EVALUATION.md) for scoring, run-specific caps, cost assumptions and unresolved scenarios.

## Engineering evidence

These suites overlap and cover different revisions. Each row stands alone. The MCP simulations are independent checks, not the organizer's hidden tests.

| Scope | Recorded result | What it establishes |
|---|---|---|
| [Freeze package tests](docs/SUBMISSION.md) before voice hotfix | **268/268** | API 238, shared 11, web 19. Frozen install, Prisma generation, lint, typecheck and both production builds passed. |
| [Isolated MCP acceptance](docs/SUBMISSION.md#independent-sdk-scenarios) | **18/18** | Real local backend and SDK, fresh profiles, unchanged rejected writes, ownership, expiry, replay and two-stage checkout |
| [Earlier hosted SDK simulation](docs/SUBMISSION.md#earlier-hosted-checks) | **15/15** | Remote Render endpoint, sandbox accounts and simulated orders before the latest release |
| [Preference integration](apps/api/scripts/test-preferences.ts) | **25/25** | Controlled model responses with real PostgreSQL, authenticated HTTP, SSE and MCP |
| Selected Playwright checks | **6/6** | Login, cart, integrations, tracking, automatic themes and controlled voice |
| [Voice hotfix](apps/api/tests/speech.test.ts) · `5440135` | **2/2 targeted tests** | Restricted and all-authenticated authorization paths. Typecheck and lint passed as reported for the hotfix. |

An earlier parallel WAV test timed out. It passed unchanged on serial rerun and in the clean freeze suite. Controlled speech tests do not measure real microphone accuracy.

## Installation

Use Node.js 24, pnpm 10.30.0 and a dedicated PostgreSQL database. Run from the repository root. Do not use production data for local testing.

```powershell
pnpm install --frozen-lockfile
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Configure the root [environment template](.env.example) before continuing. Keep secrets out of Git.

| Settings | Local configuration |
|---|---|
| `DATABASE_URL`, `DIRECT_DATABASE_URL` | Runtime and direct migration connections to the same database |
| `JWT_SECRET`, `NODE_ENV`, `PORT` | Strong private signing secret, development mode and port 4000 |
| `FRONTEND_URL`, `NEXT_PUBLIC_API_URL` | `http://localhost:3000` and `http://localhost:4000` respectively |
| `ENABLE_EVAL_TOKEN`, `ENABLE_GENIE`, `GENIE_SIMPLE_AGENT` | Set all three to `true` for the full evaluation path |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Server key and `gemini-3.5-flash-lite` |
| `SEMANTIC_PROVIDER_ORDER`, `CONVERSATION_TOOL_PROVIDER_ORDER`, `SARVAM_TOOL_CALLING_ENABLED` | `gemini`, `gemini`, `false` respectively |
| `ENABLE_ORDER_SIMULATOR`, `CONFIRMATION_TTL_SECONDS`, `HIGH_VALUE_THRESHOLD_PAISE`, `DELIVERY_SPEED_KMH` | `true`, 300 seconds, 200000 paise and 20 km/h |
| Optional speech | [Provider flags, keys and access modes](#voice-and-languages). Use `SARVAM_API_KEY` and/or `GROQ_API_KEY` only on the server. |

```powershell
pnpm db:generate
pnpm db:migrate:deploy
pnpm dataset:audit
pnpm db:seed
pnpm db:verify
pnpm dev
```

Seed once on a new development database. Open [localhost:3000](http://localhost:3000). The local API and MCP listen on port 4000. For separate processes, build the shared package first, then use `pnpm dev:api` and `pnpm dev:web`.

### Regression commands

Run sequentially. Integration tests create sandbox records. Stop any process using the selected API port. Use the [browser setup](docs/FRONTEND.md) before Playwright.

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:mcp
pnpm test:concurrency
node --env-file=.env --import tsx apps/api/scripts/test-preferences.ts
pnpm --filter @twiggy/web exec playwright test voice.spec.ts phase104.spec.ts
```

## Deployment and reproducibility

Deploy both services from the same approved revision with `pnpm install --frozen-lockfile`. Verify the Neon recovery point and inspect `pnpm exec prisma migrate status` before applying reviewed pending migrations with `pnpm db:migrate:deploy`. The fifth migration adds taste columns. Verify counts with `pnpm db:verify`. Never reset or reseed production.

| Host | Repository-root configuration |
|---|---|
| Render | Node 24, `pnpm deploy:build`, `pnpm deploy:start`, one simulator instance, health path `/api/health`, exact Vercel origin in `FRONTEND_URL` |
| Vercel | Other preset, `pnpm --filter @twiggy/shared build && pnpm build:web`, output `apps/web/out`, public `NEXT_PUBLIC_API_URL=https://twiggy-genie-api-snaw.onrender.com` |

Check readiness and authenticated MCP after the API release, then verify the matching frontend, streaming, voice permissions and approval flow. See [deployment, configuration and recovery](docs/DEPLOYMENT.md).

## Technical decisions and lessons

- **Separate reasoning from permission.** Gemini can clarify or propose a cart change. The backend owns eligibility and checkout. The same rules protect callers that never invoke Gemini.
- **An empty result can be correct.** Baseline cases 12 and 19 asked for “egg fried rice please” and got unrelated recommendations. Discovery had allowed spelling refinement after a known dish was missing from eligible results. The [regression](apps/api/tests/genie/phase-9-14.test.ts) now checks that unrelated names cannot be offered in that case. The completed Phase 11.5 rerun returned no matches without unrelated cards for both tasks.
- **Revalidate the cart itself.** A budget edit once left an empty cart with an older profile version, blocking a valid addition. The service now checks current contents and restrictions while retaining strict version binding for approvals. [Regression evidence](docs/ISSUES_AND_RESOLUTIONS.md) includes the D0088 case.

## Limitations and submission status

- The latest full agent score predates the freeze and voice hotfix. Provider errors, quotas, cold starts and paid usage affect reproducibility. Multilingual interpretation, clarification and speech accuracy vary.
- Earlier hosted checks and visible Sarvam availability do not verify every current client, provider, deployed revision or checkout flow. External MCP clients must collect human consent.
- Catalogue data cannot guarantee full ingredient lists or absence of cross-contact. Some requested branches or dishes do not exist in the selected city. Group ordering and weather-based recommendations are not implemented.
- The freeze audit retained one high [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Body limits reduce exposure. The existing converter failed a Zod 4 compatibility check. Effect and mysql2 fixes are pinned. Rate limits are process-local.
- Repository creation time is documented in the submission checklist. Eligibility still depends on the official unlock time and organizer terms.

## Supporting documentation

[Architecture](ARCHITECTURE.md) · [Acceptance and walkthrough](docs/SUBMISSION.md) · [Evaluation details](docs/EVALUATION.md) · [Deployment](docs/DEPLOYMENT.md) · [Frontend and browser tests](docs/FRONTEND.md) · [Progress and evidence](docs/PROGRESS.md) · [Known issues](docs/ISSUES_AND_RESOLUTIONS.md)
## AI Usage Log and Development Disclosure

AI-assisted development tools were used throughout the development of Twiggy Genie.

| AI tool | Purpose |
|---|---|
| OpenAI Codex | Assisted with application implementation, backend and frontend development, MCP integration, debugging, automated tests, security hardening and documentation. |
| Claude | Assisted with technical review, implementation analysis, troubleshooting and external MCP interoperability testing. |
| ChatGPT | Assisted with requirement analysis, architecture planning, implementation guidance, evaluation interpretation, deployment troubleshooting and release preparation. |
| Google Gemini 3.5 Flash-Lite | Runtime conversational intelligence, multilingual request interpretation and native tool calling within Genie. |
| Sarvam AI and Groq Whisper | Runtime speech transcription and comparative evaluation of multilingual voice recognition. |

### Developer contribution

My responsibilities included interpreting the competition requirements, defining the product scope, directing implementation, making architecture and feature decisions, manually testing customer workflows, investigating failures, comparing voice providers, configuring deployment environments and preparing the final submission.

### Validation and engineering accountability

AI-generated implementations were evaluated through TypeScript checks, linting, automated tests, browser testing, authenticated MCP acceptance tests, database verification and manual hosted application testing.

Critical commerce operations are protected by deterministic server-side validation rather than relying solely on AI-generated decisions. Evaluation failures, provider limitations, security findings and incomplete verification are documented transparently.

Supporting development history, engineering decisions and evaluation evidence are available in [PROGRESS.md](docs/PROGRESS.md), [ISSUES_AND_RESOLUTIONS.md](docs/ISSUES_AND_RESOLUTIONS.md), [EVALUATION.md](docs/EVALUATION.md) and [ARCHITECTURE.md](ARCHITECTURE.md).