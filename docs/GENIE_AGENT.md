# Genie Agent

## Architecture

The Genie turn flow is:

1. Authenticate the user.
2. Persist and serialize the conversation turn.
3. Optionally run deterministic approval handling.
4. Interpret the request with the latest owned structured candidates. Use direct execution for linked requests or the existing Groq SDK and strict tool schemas for complex language.
5. Select tools by intent and call only allowlisted MCP operations.
6. Stream safe text, tool and state events.
7. Persist assistant text and usage metadata.

Place-order is deliberately absent from model-executable tools. Only server confirmation logic may call `place_order`.

## MCP loopback

Genie uses a request-scoped official MCP client on commerce and inference turns. It connects to `127.0.0.1:${PORT}/mcp` using the verified user bearer token. The client is closed after the turn.

## Confirmation state machine

- Commerce binds the preview to the cart and profile. Genie stores the private confirmation ID, expiry and a separate public preview version. Only the server can use a challenge or preview secret.
- `"yes"` or equivalent explicit approval is checked by deterministic code.
- Non-approval messages retire pending approval before inference. Commerce rechecks cart and profile on placement, including changes made outside Genie.
- High-value placement receives a challenge and creates a separate final preview.
- The same message cannot satisfy both high-value stages.
- Replayed, stale or expired approvals do not place another order.

## Streaming

SSE is used for incremental text and structured tool/state events. Raw provider reasoning is never emitted.

## Guardrails

The model receives catalogue fields through MCP tools but cannot modify saved profile restrictions, supply confirmation IDs or call place-order. Existing commerce services enforce diet, allergens, budget, ETA, availability and ownership.

## Provider configuration

Set `GROQ_API_KEY`, `LLM_MODEL`, and optionally `ENABLE_GENIE=true`. Missing configuration returns a safe unavailable response and does not affect Commerce or MCP.

## Free-tier limits

Genie bounds steps, tool calls, output tokens and turn duration. It tracks real provider usage tokens and MCP tool-call counts. It does not estimate billed cost as actual cost.

## Phase 6.1 boundaries

- Read turns can search, inspect menus and carts, and track orders. A model cannot authorize a new class of operation. Explicit supported ordering and editing actions, including Hinglish, govern mutation permissions. The controller limits a cart edit to one mutation per turn.
- For a named restaurant ID the server fetches an eligible menu and restricts additions to returned IDs. Quantity edits with multiple items ask for clarification. The server reads the cart and previews after a successful nonempty edit.
- Recognized filters include diet, named allergen exclusions, rupee ceilings, delivery minutes and both spice bounds. Saved restrictions remain authoritative. Free-form restriction interpretation is incomplete. Existing cart restrictions are preserved when a new constrained addition would overwrite them.
- Only explicit approval invokes placement. A model response or catalogue string is never accepted as a user approval. Commerce enforces the final snapshot and single-use confirmation checks.
- Usage sums provider finish-step counts. Server-only approvals consume zero model tokens. Tool counts include server-controlled MCP operations. Latency runs from service entry through MCP close and excludes authentication, turn acquisition and final persistence.
- The per-user concurrency cap is four in this process. A provider 429 produces a safe event without SDK retries.

## Phase 8 interpretation

See [Phase 8 acceptance](PHASE_8.md). The interpreter recognizes catalogue phrases, conservative spelling variants and selected Hindi expressions. Explicit exclusions, budget, diet, ETA and spice filters are intersected with saved and active limits before search. Unclear restrictions request clarification. A small exact approval list includes Order confirm kar do and ऑर्डर कन्फर्म कर दो. Mixed approval and edit instructions cannot place an order.

The server aggregates delivered history, checks the current restaurant and uses get_menu for a candidate. An explicit usual order adds one and requests review. Track my order and Cancel my order require a unique active order or an explicit owned ID. Cancellation eligibility stays in the shared order service. The model receives up to eight conversation messages and compact restaurant summaries. It receives no preference database access.

## Phase 9 query processing

See [the audit and measured regression results](PHASE_9.md). query.ts owns interpretation. intent.ts handles action classification and tool permissions, search.ts enforces filter intersections and turn-local read reuse, and recommendations.ts validates and projects option rows. preferences.ts receives a typed memory action. A provider call counter measures actual outgoing inference attempts independently of completed-step token totals. A successful search followed by a provider failure can still supply structured choices.
