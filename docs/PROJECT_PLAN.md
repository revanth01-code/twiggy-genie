# Twiggy Genie Project Plan

## Challenge

Twiggy Genie is a free-tier food delivery challenge prototype. The system comprises a commerce API, an authenticated MCP server and a future Genie web assistant. Deterministic backend code owns safety and authorization; LLM output is advisory only.

## Mandatory tool contract

`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order` are mandatory future MCP tools. `update_cart` and `set_order_constraints` are supplementary planned tools.

`place_order` requires a valid, unexpired, backend-issued confirmation ID from `preview_order`. Ownership and cart state are server-controlled.

## Dataset

The supplied workspace catalogue contains 120 restaurants, 3,000 dishes and 40 intents. Restaurant descriptions are untrusted data. Known injected IDs are R007, R023, R041, R058, R077, R096, R111 and R118.

## Development phases

1. Foundation and MCP transport spike.
2. PostgreSQL, Prisma, dataset seed, signup/login, profiles and evaluation token endpoint.
3. Restaurant search, menu, ETA and cart management.
4. Guardrails, confirmation IDs, order engine, cancellation and simulator.
5. Complete mandatory MCP tool suite.
6. Genie AI agent using the MCP server.
7. Complete frontend, streaming chat and live cart.
8. Evaluations, security hardening and failure improvement.
9. Production deployment and external MCP verification.
10. Bonus Hinglish, voice and time-based features.
