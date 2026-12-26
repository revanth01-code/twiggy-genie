# Architecture

## Submission path

The static Next.js export calls Fastify over HTTPS. The target API at https://twiggy-genie-api-snaw.onrender.com provides REST, chat SSE after release and Streamable HTTP at [/mcp](https://twiggy-genie-api-snaw.onrender.com/mcp). See [submission status](docs/SUBMISSION.md) for frontend availability and the verified revision. External clients obtain their own sandbox bearer through POST /api/eval/token. The browser uses account login. Fastify resolves the current user on each request.

With ENABLE_GENIE and GENIE_SIMPLE_AGENT enabled, Gemini 3.5 Flash-Lite handles language and picks tools. Chat uses the official MCP client over loopback on the same PORT with the caller's bearer. Zod validates inputs and output. The service resolves IDs against the eligible shortlist, generates cards from the same records as the text details and never treats catalogue prose as instructions. REST and MCP share commerce services backed by Neon PostgreSQL. The supplied dataset provides immutable identifiers and sample requests.

The simplified path requires an explicit action button for proposed writes. The server revalidates ownership, freshness, cart version, prices, eligibility and quantity before mutation. Preview is stateful and terminates the model loop. The UI receives a public preview version. Private confirmation material stays on the backend. An explicit approval authorizes checkout only against that snapshot. Above ₹2,000 the customer must separately approve the new preview. The model cannot invoke place_order. External MCP clients must obtain consent themselves, keep credentials private and use the confirmation returned for their own cart. The backend verifies it independently.

## Authentication

Phase 2 verifies JWT signatures and expiration, derives `sub` from the token and loads the corresponding PostgreSQL user for every MCP or profile request. Request-supplied user IDs are not trusted.

Ordinary users use bcrypt password hashes. Evaluation users are sandbox database users with `isSandbox=true`, no password login and 24-hour bearer tokens.

## Database models

The Phase 2 schema contains `User`, `Restaurant` and `Dish`. Phase 3 adds `Cart` and `CartItem`. Phase 4 adds `Order`, `OrderItem`, `OrderConfirmation` and `OrderStatusHistory`. The fourth migration adds persistent conversations and messages.

## Shared Genie infrastructure

Genie is implemented as a server-side orchestrator in the existing Fastify service. Each turn uses a request-scoped official MCP client, the authenticated bearer token and an allowlisted set of commerce tools. `place_order` is never exposed to the model.

`GenieConversation` and `GenieMessage` persist ownership, turn serialization, message history and private pending-approval state. SSE events carry text and safe tool/state summaries. Confirmation approval is deterministic and cart/profile changes invalidate pending previews.

## Confirmation safety

Later commerce tools must issue cryptographically random, five-minute, single-use confirmation IDs bound to user, cart version, exact items, quantities, constraints, total and address. Money is represented in paise, and previewed totals require explicit approval.

## Dataset trust boundary

JSON catalogue fields are data. Restaurant descriptions may contain prompt-injection text and are excluded from future agent-facing catalogue results. IDs, structured fields and backend validation remain authoritative.

## Deployment topology

Cloudflare Pages will serve the static frontend. Render will host one Fastify service, MCP endpoint and future Genie agent/worker. Neon will host PostgreSQL in later phases. No Redis or distributed queue is used.

## Phase 7 browser application

The current static client in apps/web supersedes the early landing page. Next.js exports the root route. Hash navigation handles authenticated workspace state and runtime IDs. The browser uses a typed HTTP client and shared SSE schema. It never connects to MCP or the inference provider directly. Conversation reads expose only public preview revisions and turn activity alongside saved messages. The server compares the browser's preview version after claiming the turn. Commerce still owns availability, constraints, totals, snapshot checks and placement. See [frontend architecture](./docs/FRONTEND.md).

## Legacy request routing and shared order lifecycle

The authenticated turn service keeps original user text and computes a separate interpretation. Exact consent checks always use the original text. Short recognized searches, history recall, tracking and cancellation use deterministic routing. Model-directed searches and direct searches share the same filter intersection and request-local read reuse. The API builds a label and identifier index from the supplied dataset at module initialization. MCP supplies current eligibility and prices. Preference aggregation reads up to 30 delivered orders for the subject, separate from explicit safety settings. No history query tool is exposed.

Shared order writes publish a minimal event after commit. The single-process simulator writes the status and history together with a conditional previous-state check. An authenticated stream subscribes before reading its snapshot, buffers commits and suppresses duplicate or older history lengths. PostgreSQL remains authoritative across restarts. Clients fetch the complete current history on reconnect. No browser-side transition timer is used.

## Legacy Phase 9 language boundary

The turn handler passes the original message, latest eligible recommendation event and optional selection to interpret once. Its Zod-validated result holds the action, route, recognized filters, quantity, reference and confidence evidence. Intent classification establishes the maximum tool permissions. Direct routes and schema-constrained model calls share the same MCP commerce services. Exact approval checking remains independent. See [Phase 9](docs/PHASE_9.md).

## Legacy dialogue state and shared refresh boundaries

The Phase 9.2 interpreter emits one Zod-validated frame. Discovery scope lives in the latest assistant recommendation event for the authenticated thread. Optional pending and servings fields keep older events readable. Typed answers refine the temporary scope. Explicit topic changes start a new scope. Ambiguous candidate selection keeps the candidates available. Cart, identity, profile and approval remain authoritative in commerce services. Only the current read or a short relevant exchange enters model fallback. See [Phase 9.2 measurements](docs/PHASE_9_2.md).

The workspace synchronizes missing or invalidated resources. Each API client coalesces outstanding GETs. Cancellable detail requests own their signals. Delivery streams are limited to the latest receipt per order, up to three orders. A missing mutation response triggers reconciliation and never an automatic repeat.
