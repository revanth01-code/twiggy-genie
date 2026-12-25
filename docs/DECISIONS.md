# Architectural Decisions

## Phase 1 decisions

- pnpm workspaces, strict TypeScript and Zod are used across the workspace.
- Fastify owns REST and MCP transport; application creation is separate from startup.
- The MCP spike uses a stateless official SDK `StreamableHTTPServerTransport`.
- JWT subjects are synthetic test identities in Phase 1. A database-backed identity system comes later.

## Phase 2 decisions

- Prisma 7.10.1 uses the PostgreSQL driver adapter and a small pooled `pg` pool.
- `DATABASE_URL` serves application traffic; `DIRECT_DATABASE_URL` serves migrations.
- The initial models are User, Restaurant and Dish. Future commerce models are introduced in later phases.
- Evaluation users are ordinary database users with `isSandbox=true`, no password and 24-hour tokens.
- Ordinary passwords use bcrypt and never appear in API responses.

## Cart cardinality

Each user has one active cart and one restaurant per cart. Different restaurants yield `CART_RESTAURANT_MISMATCH`.

## Phase 3 decisions

- Cart models use one cart per user and positive integer quantities.
- Cart constraints are persisted fields and `profileVersion` snapshots the user profile.
- Haversine ETA uses 20 km/h by default and rounds travel minutes upward.
- Search and menu safety use shared deterministic services.
- Cart mutations use serializable Prisma transactions with bounded retry handling.

## Safety

Saved diet and allergen restrictions cannot be weakened. Missing or malformed allergen metadata is not verified safe. Use structured fields, never catalogue descriptions, for eligibility decisions.

## Money and confirmation

Use integer paise. Confirmation IDs are cryptographically random, five-minute, single-use and bound to user, cart version, exact items, quantities, constraints, total and address. Totals above Rs. 2,000 require a second confirmation.

## Delivery and simulation

Use Haversine distance, 20 km/h initial delivery speed and maximum dish preparation time for parallel preparation. The future order lifecycle is `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`, with one in-process worker.

## Phase 4 decisions

- Confirmation secrets are cryptographically random and stored only as SHA-256 hashes.
- Previews bind the user, cart version, profile version, exact items, prices, total and delivery location.
- High-value totals strictly above Rs. 2,000 require separate challenge and final-preview stages.
- Placement and replay protection use serializable transactions and a unique confirmation/order relationship.
- The one-backend-instance simulator uses persisted `nextTransitionAt` timestamps and no external queue.

## Phase 6 decisions

- AI SDK 7.1.18 and direct `@ai-sdk/groq` 4.0.101 use Groq directly, not AI Gateway.
- Genie uses the existing official MCP client and loopback Streamable HTTP transport.
- `place_order` is excluded from model-executable tools.
- Conversations, messages and private pending approval state are persisted in Neon.
- Confirmation approval is deterministic and separate from model text classification.
- SSE is the server-to-client streaming contract.
- The shared order service wakes the simulator after a newly committed order so REST and MCP placements follow the same lifecycle.

## Deployment

Cloudflare Pages serves static frontend assets. Render hosts one Fastify instance. Neon hosts PostgreSQL. Groq is a later optional inference provider. MCP commerce functionality must not depend on Groq availability.

## Deployment reliability

- Production and local Neon PostgreSQL URLs use `sslmode=verify-full`; provider query parameters remain intact.
- pnpm build-script approval is limited to `@prisma/engines`, `bcrypt`, `esbuild` and `prisma`, the packages required for Prisma generation, native password hashing and TypeScript tooling.
- MCP request diagnostics are opt-in through `MCP_DIAGNOSTICS=true` and log only request IDs, operation names, safe error types and elapsed times.
- The public MCP smoke test uses a validated, bounded readiness deadline and reports cold-start latency separately from the post-readiness health probe.

## Final deployment verification

- Verified the pinned runtime combination: Node.js 24.24.0, pnpm 10.30.0 and Prisma 7.10.1.
- The required local Windows gate sequence passed, including database verification, typecheck, lint, unit, concurrency, MCP, production build and production startup. The MCP suite passed twice independently.
- A separate Linux x86_64 workspace passed frozen-lockfile installation, approved package build scripts, Prisma generation, production build and unit tests without copying environment files or Windows dependencies.
- API unit tests exclude generated `dist` output so test counts remain stable after a build.
- **Decision:** Local evidence supports proceeding with the first Render deployment once dashboard secrets and the existing migration state are confirmed. No deployment was performed. Public MCP smoke verification remains a post-deployment acceptance gate, and the original MCP timeout cause remains unknown.

## Phase 7 decisions

- A single static export and URL fragments support direct conversation and tracking links. The frontend requires no server runtime or hosting rewrite.
- Session-scoped bearer storage fits the existing authentication contract. Clear user-specific state on expiry and logout. The trade-offs are documented in FRONTEND.md.
- Native fetch streams use the existing shared Zod event schema. Render only actual events, plain text and structured catalogue fields.
- Confirmation preflight and execution carry the same public version and message ID. The server rechecks the version after claiming the chat turn. A high-value challenge cannot approve itself.
- Store the commerce-issued cart and profile revisions in the existing pending fields. This avoids relying on an earlier view_cart event for standalone previews.
- Shared cart logic applies identical minimum and maximum spice checks on additions and replacements. No MCP schema or migration changed.

## Phase 8 · bounded memory and local event delivery

Derive signals per request from recent delivered orders. Require a repeated dish for a usual, use recency to break ties and check eligibility again before adding one serving. Saved restrictions take precedence. The static catalogue is small enough for bounded edit distance and a source test verifies label parity. Reuse normalized search promises within a turn, never across accounts or mutations. Use authenticated fetch streams so credentials stay out of URLs. One process owns live notifications. Browser speech is optional and writes only to an editable draft.

## Phase 9 · one interpretation and explicit references

Use an immutable local label index and the existing edit-distance algorithm. Load identifiers from the dataset and perform fresh eligibility checks through commerce services. Persist bounded cards in existing assistant events. A button identifies a source turn and candidate ID, and the server verifies both within the authenticated conversation. New searches start a new set of search-specific restrictions. Explicit refinements and selection keep prior hard limits. Profile and active cart constraints always apply. Skip fuzzy matching for authorization and safety. Use the existing Groq structured tool inputs for complex requests. No additional dependencies or remote services were required.

## Phase 9B · external MCP clients

Retain per-request database-backed bearer authorization and the existing 24-hour evaluation token contract. Keep production discovery at ten tools. Advertise typed inputs, outputs and side-effect hints. Authorize and validate independently of hints. Restrict external order projections to public commerce fields. Persist only tighter cart constraints through the shared transactional service. Invalid origin requests are rejected before dispatch. External hosts must collect human consent, transmit hard limits and check actual outcomes. Native multi-user OAuth is a separate design decision. No OAuth proxy or service credential was added. See [the interoperability report](MCP_INTEROPERABILITY.md).

## Phase 9.2 · Reuse conversation events for pending discovery parameters

Adopt deterministic typed discovery and scoped model commands with existing commerce enforcement. Use latest assistant events as checkpoints and retain original messages. Native structured generation worked in the research harness but added provider dependence and failed one request. No additional runtime, database, package or OAuth change is required. Keep GET coalescing local to one session. Reconcile uncertain writes from server reads. See [comparison](PHASE_9_2.md).
