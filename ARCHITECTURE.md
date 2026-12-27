# Architecture

## Request flow

```mermaid
flowchart LR
    Web[Next.js on Vercel] -->|HTTPS and SSE| API[Fastify on Render]
    Web -->|Optional WAV| Speech[Authenticated speech route]
    Speech -->|Selected vendor| STT[Sarvam or Groq]
    API --> Genie[Genie orchestrator]
    Genie <-->|Tool calls and compact results| Gemini[Gemini]
    Genie -->|Official client| MCP[Streamable HTTP MCP]
    External[External assistant] -->|Per-user bearer| MCP
    API --> Services[Commerce and preferences]
    MCP --> Services
    Services --> DB[(Neon PostgreSQL)]
    Simulator[Order simulator] --> DB
    Simulator -->|Status events| API
```

## Submission path

The [Vercel frontend](https://twiggy-genie-two-lime.vercel.app) calls Fastify over HTTPS. The Render API at https://twiggy-genie-api-snaw.onrender.com provides REST, chat SSE and Streamable HTTP at [/mcp](https://twiggy-genie-api-snaw.onrender.com/mcp). See [submission status](docs/SUBMISSION.md) for frontend availability and the verified revision. External clients obtain their own sandbox bearer through POST /api/eval/token. The browser uses account login. Fastify resolves the current user on each request.

With ENABLE_GENIE and GENIE_SIMPLE_AGENT enabled, Gemini 3.5 Flash-Lite handles language and picks tools. Chat uses the official MCP client over loopback on the same PORT with the caller's bearer. Zod validates inputs and output. The service resolves IDs against the eligible shortlist, generates cards from the same records as the text details and never treats catalogue prose as instructions. REST and MCP share commerce services backed by Neon PostgreSQL. The supplied dataset provides immutable identifiers and sample requests.

The simplified path requires an explicit action button for proposed writes. The server revalidates ownership, freshness, cart version, prices, eligibility and quantity before mutation. Preview is stateful and terminates the model loop. The UI receives a public preview version. Private confirmation material stays on the backend. An explicit approval authorizes checkout only against that snapshot. Above ₹2,000 the customer must separately approve the new preview. The model cannot invoke place_order. External MCP clients must obtain consent themselves, keep credentials private and use the confirmation returned for their own cart. The backend verifies it independently.

## Authentication

Fastify verifies JWT signatures and expiration, derives `sub` from the token and loads the corresponding PostgreSQL user for every MCP or profile request. Request-supplied user IDs are not trusted.

Ordinary users use bcrypt password hashes. Evaluation users are sandbox database users with `isSandbox=true`, no password login and 24-hour bearer tokens.

## Database models

User owns one optional Cart, many Orders and private GenieConversations. A Restaurant has many Dishes. CartItem references a live dish and quantity. OrderItem snapshots the confirmed purchase. OrderConfirmation binds a cart and profile revision to a user. OrderStatusHistory records simulator and cancellation transitions. GenieMessage holds turn events, with private approval data stripped on public reads.

## Persistent and temporary preferences

The User row stores city, diet, allergens and defaultBudgetPaise. Migration 20261227100000_saved_tastes adds preferredSpiceLevel, preferredCuisines and dislikedIngredients. No separate memory database is used. The REST profile handler and the three authenticated MCP tools use the same preference service. Updates compare the current profile revision and increment it only for real changes. Concurrent stale writes fail. City changes drop obsolete coordinates.

Each Genie turn receives current saved limits and optional tastes as data. A transient request uses discovery filters or cart constraints. An explicit lasting request creates a private action proposal. A matching, unexpired control on the next turn calls the MCP write with the original profile revision. A read-only tool can verify the resulting state. External MCP clients collect their own consent. Allergies accumulate, diet changes only tighten and reset clears soft tastes alone. Delivered-order hints have lower priority than explicit preferences.

A cart's original profile revision is historical. The cart response names conflicting lines, and add, quantity and swap validate the resulting contents against the authenticated current profile inside serializable transactions. Removal can resolve conflicts incrementally. Changes never auto-clear the basket. A fresh preview rechecks all constraints. Prior approvals remain bound to the original revision.

## Shared Genie infrastructure

Genie is implemented as a server-side orchestrator in the existing Fastify service. Each turn uses a request-scoped official MCP client, the authenticated bearer token and an allowlisted set of commerce tools. `place_order` is never exposed to the model.

`GenieConversation` and `GenieMessage` persist ownership, turn serialization, message history and private pending-approval state. SSE events carry text and safe tool/state summaries. Confirmation approval is deterministic and cart/profile changes invalidate pending previews.

## Confirmation safety

Commerce issues cryptographically random, five-minute, single-use confirmation IDs bound to user, cart version, exact items, quantities, constraints, total and address. Money is represented in paise, and previewed totals require explicit approval.

## Dataset trust boundary

JSON catalogue fields are data. Restaurant descriptions may contain prompt-injection text and are excluded from agent-facing catalogue results. IDs, structured fields and backend validation remain authoritative.

## Deployment topology

Vercel serves the static frontend. One Render process runs Fastify, MCP, Genie and the simulator with Neon PostgreSQL. No distributed queue is used.

The [M6 runner](docs/EVALUATION.md) starts a separate local API process context with production settings. Its customer driver uses HTTP and SSE. The scorer compares verified state and original catalogue records after the interaction. Neither expected outcomes nor scorer output enter the agent.

## Conversation and tracking

The static client streams authenticated chat with public tool summaries and refreshes cart state after edits. The simplified agent preserves bounded task state and resolves selections against owned recommendations. It uses a small delivered-order preference summary and Asia/Kolkata meal period as optional context. The customer's current request takes priority. Neither signal authorizes an edit or relaxes mandatory restrictions. Legacy routing remains available for rollback.

A unique internal reply key binds a duplicate request to its own persisted response. If the response is missing, reconcile cart and order state before initiating any new action. A database failure after an MCP write can leave that write committed. This is not an atomic transaction across services.

The browser reconnects to authenticated order SSE for a fresh status snapshot after interruptions. The simulator persists transitions through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Delivery and cancellation end tracking. See [event contracts](docs/GENIE_API.md) and [operations](docs/ISSUES_AND_RESOLUTIONS.md).

## Conversational reorder

The simplified agent can read up to five owned orders per lookup by dish, cuisine, status, recency or placement day in Asia/Kolkata. It defaults to deliveries. A miss stops the lookup. A match permits one more lookup for details. The service projects at most eight lines per order and excludes addresses and confirmation material. A truncated order cannot be proposed.

History references are scoped to the signed-in customer. A fresh read must match the selected delivery and dish IDs. The optional comparison reads current spice and price for ranking alternatives. Only live discovery supplies eligible alternatives. Repeating a meal uses the existing authenticated cart and menu tools to check the selection, show changes from historical unit prices and calculate the combined total. Each line requires separate approval and revalidation. Stopping midway leaves approved lines in the cart. Checkout requires a new version-bound preview and retains the second approval above ₹2,000.

On a direct reply to a preview or cart receipt, removal and clearing are available through cart controls. A refusal cannot generate those proposals. History and reorder are local Genie capabilities. The external MCP tool list is unchanged.

The local discovery schema accepts a serving count. A menu read caps each unit by the smaller of the saved and requested total budgets divided by servings. The proposal carries total limits and commerce rechecks the live cart. Empty searches for recognized dish names no longer offer unrelated names as spelling corrections. For unfamiliar tool labels only close catalogue spellings qualify for the single refinement. These fields stay local to Genie.

## Voice-assisted chat

Authorized browsers prefer Sarvam. Unsupported or unavailable Sarvam falls back to browser recognition where possible, with a visible notice. Upstream failure requires another recording and never triggers a second paid submission. A shared speech adapter owns a single finite recognition session. Interim, duplicate, cancelled, empty and oversized results cannot submit chat. The client preserves final text for editing, blocks dictated approval phrases and uses existing cart and preview controls. The standard authenticated SSE path processes reviewed messages, including history and reorder requests. Recognition and read-aloud playback interrupt one another. Navigation, hiding the page and unmounting stop active speech. No speech-specific commerce path exists.

Authenticated GET /api/speech returns only the account’s enabled providers. MediaRecorder captures locally with a Web Audio level meter. POST /api/speech accepts a canonical 16 kHz mono PCM WAV up to 960,044 bytes and 30 seconds. Fastify checks identity and provider authorization before body parsing. With `VOICE_ALLOW_ALL_AUTHENTICATED=true`, all signed-in accounts qualify. Otherwise the caller must appear in `VOICE_USER_IDS`. Both modes require `VOICE_PROVIDERS` and the corresponding server credentials. A one-minute in-process window allows eight submissions per account and forty globally, deduplicated by account, provider and audio digest. Multiple replicas would need shared limits. Sarvam Saaras v4 uses transcription for English and code-mixed mode for Hindi and Telugu. Groq Whisper large v3 turbo receives the language hint. Both have a 15-second upstream timeout. Disconnects abort pending work. Only validated text and timing return to the browser. No audio or transcripts enter application logs.
