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

## Deployment

Cloudflare Pages serves static frontend assets. Render hosts one Fastify instance. Neon hosts PostgreSQL. Groq is a later optional inference provider. MCP commerce functionality must not depend on Groq availability.
