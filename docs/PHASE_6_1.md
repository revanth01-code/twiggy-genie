# Phase 6.1 acceptance

The repository's Phase 6 plan specifies an AI agent using MCP. The detailed baseline here comes from ARCHITECTURE.md, DECISIONS.md, GENIE_AGENT.md, GENIE_API.md and the Phase 6.1 checklist. The repository contains no separate numbered Phase 6 acceptance specification.

## Audit at handoff

| Requirement | Initial evidence |
| --- | --- |
| Official authenticated loopback, real Groq and read-only recommendation | Implemented and tested for one recommendation |
| Conversation creation, disabled mode and typed SSE framing | Implemented and tested for these paths only |
| Ownership, listing, deletion and retrieval | Implemented but unverified at the Genie boundary |
| Atomic turn ownership | Missing. A read followed by an unconditional update allowed two owners |
| Recent conversation context | Missing for long conversations. The query took the oldest 30 messages and duplicated the current message |
| Approval classification, hashing, exclusion of place_order | Implemented and unit tested |
| Safe model permissions for recommendations | Missing. Every turn exposed cart mutations and cancellation |
| Private previews and challenges | Missing. SSE and conversation reads could return private state |
| Edits, normal and high-value approval, external changes, replay and recovery | Implemented but unverified through Genie |
| Provider failures, quota mapping and bounded execution | Implemented but unverified. The smoke script accepted HTTP 200 with SSE errors |
| Full-turn usage and checkout latency | Missing reliable multi-step accounting and approval timing |
| Compiled backend with Genie enabled | Implemented but unverified |

## Reproduction

Run the root gates sequentially with Node 24.24.0 and pnpm 10.30.0. Use an unused PORT. All users created by these scripts are sandbox evaluation identities. The tests persist sandbox data and simulated orders.

- `pnpm test:genie` runs the deterministic HTTP suite. The AI SDK receives controlled Groq-compatible responses at the HTTP boundary. The server, authentication, Neon, commerce and loopback MCP remain real. The injection case alters a catalogue response after retrieval.
- `$env:ENABLE_GENIE="true"; pnpm test:genie` additionally executes one real recommendation. A provider error, missing usage, absent tools or unexpected cart mutation fails the check.
- After `pnpm deploy:build`, start `node apps/api/dist/src/server.js` with NODE_ENV=production and ENABLE_GENIE=true. In a second shell with the same PORT run `$env:GENIE_EXTERNAL="true"; node apps/api/dist/scripts/test-genie.js` from the repository root. This sends the three live turns, checks the actual cart and preview, then checks order ownership and simulator progress through track_order. Keep the listener local to a trusted test environment.

## Safety case map

| Checklist | Observable evidence in scripts/test-genie.ts |
| --- | --- |
| 1–3, 17–18 | Controlled add on recommendation, forged placement after injected catalogue data, order-now placement and malformed quantity. Assert no new order or cart item |
| 4–7, 16 | Normal preview, modified approval with replacement version, rejection of previous version, expired approval, concurrent same-key yes and retry |
| 8–13 | Swap with persisted constraints, peanut, nonvegetarian, Jain and closed-restaurant fixtures, over-budget quantity with unchanged cart |
| 14 | Five Jain D2102 items, ₹2,045 on a ₹3,000 budget. Distinct preview, first-key replay, second approval |
| 15, 19–21 | Foreign history and chat, disabled and unconfigured modes, controlled 429, direct MCP, raw SSE and persisted API secret checks |
| 22–25 | Disconnect after placement, retry by client message ID, persisted event retrieval, focused clarification, direct MCP quantity change invalidating approval |

The explicit confirm endpoint checks a version. It does not place an order. Direct chat approval applies to the current pending preview. Clients must reuse the same clientMessageId when retrying the same turn.

## Recorded live run on 23 December 2026

Compiled local production backend with Genie enabled, configured Groq openai/gpt-oss-20b and Neon. The fresh sandbox user was vegetarian in Bengaluru, excluded peanut, and had a ₹600 budget. R085 was specified to make the quantity edit feasible. Groq chose the item and issued both cart operations. The server rendered the exact preview and placement messages from authoritative MCP results. No payment was processed.

**User**  
Order one spicy vegetarian Mysore Masala Dosa from R085, no peanuts, under Rs 600, within 30 minutes. Pick the cheapest eligible one.

**Genie**  
1 × Mysore Masala Dosa (Regular) from Sweet Corner 85 — ₹272, estimated 19 minutes. Confirm this order?

**User**  
Make it two.

**Genie**  
2 × Mysore Masala Dosa (Regular) from Sweet Corner 85 — ₹544, estimated 19 minutes. Confirm this order?

**User**  
Yes, place the order.

**Genie**  
Your order was placed successfully.

| Turn | Genie MCP calls in order | Cart after response | Orders | Input | Output | Total | Service latency |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | view_cart, set_order_constraints, get_menu, add_to_cart, view_cart, preview_order | D2114 × 1, 27,200 paise | 0 | 823 | 348 | 1,171 | 6,297 ms |
| 2 | view_cart, update_cart, view_cart, preview_order | D2114 × 2, 54,400 paise | 0 | 776 | 63 | 839 | 3,896 ms |
| 3 | place_order | Empty | 1 | 0 | 0 | 0 | 2,225 ms |

Both carts carried veg, peanut exclusion, maximum 60,000 paise, 30 minutes and minimum spice 3. Both had a 19-minute estimate. The second pending preview had a different public version. The verified order belonged to the same user and totaled 54,400 paise. Separate authenticated MCP probes read the cart after each response and tracked PLACED → ACCEPTED. Probe calls are excluded from Genie usage. This run used menu retrieval for a specified restaurant. Open-ended restaurant discovery was tested separately.

### Token accounting

The provider returned aggregate counts per inference. A temporary local fetch observer counted serialized component strings with o200k_base before the request. Component counts are estimates of attribution. The provider wraps tools and messages differently. The residual includes template overhead and serialization differences. No prompts or credentials were saved by the observer.

| Turn | Instructions | Tool definitions | History including current request | Profile and cart | Catalogue | Residual | Actual output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 260 | 95 | 33 | 87 | 274 | 74 | 348 |
| 2 | 260 | 283 | 66 | 117 | 0 | 50 | 63 |
| 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

The original 4,750-token recommendation had no retained per-component trace. The ordering run used 2,010 provider tokens across two Groq requests. Different tasks cannot establish a percentage saving. The service now sends only relevant whole schemas, removes the duplicate current message, uses recent history, defaults search to three restaurants and avoids an inference round trip to restate checkout facts. Further optimization should target repeated dish summaries on search, retaining IDs, restrictions, prices, availability, ETA and paging.


### Separate live recommendation

The enabled root test command sent “Show me vegetarian Chinese food under ₹300.” once. The model made one search_restaurants call, the cart stayed empty, and two inference steps reported 2,651 input and 375 output tokens, totaling 3,026 in 6,115 ms. Local attribution across the two serialized requests counted 520 instruction tokens, 1,106 schema tokens, 18 history tokens, 56 profile tokens, 810 catalogue tokens and 70 assistant tool-call tokens. The remaining 71 input tokens reflect framing and tokenizer differences. The measured total is 1,724 lower than the recorded Phase 6 read-only run. Provider and model variation prevent assigning that difference to any single change.

### Production verification

The local compiled server started with production settings, the existing server-side configuration and Genie enabled. Health, readiness, sandbox token creation, authenticated chat, SSE, direct MCP discovery of all ten commerce tools and direct cart and order reads succeeded. A separate compiled production app test injected an HTTP 429 at the Groq boundary, verified GENIE_RATE_LIMITED, and successfully read the cart via MCP. Switching off Genie yielded GENIE_DISABLED and another successful direct MCP read. These tests did not touch Render.

## Final coverage

| Requirement | Result | Scope |
| --- | --- | --- |
| Authenticated Genie, real Groq, MCP loopback and usage | Implemented and tested | Live recommendation and three-turn sandbox checkout |
| Owned conversation create, list, get, delete and history | Implemented and tested | Includes foreign read, chat and delete rejection, owner delete and persisted structured events |
| SSE framing, confirmation isolation and safe errors | Implemented and tested | Normal and high-value approval, disabled, missing configuration and controlled 429 |
| Read-only recommendations, edits, preview, approval and replay | Implemented and tested | All 25 checklist cases covered across the deterministic workflows. These are separate from the 32 source unit tests |
| Tracking and simulator | Implemented and tested | Direct authenticated track_order after Genie placement reached ACCEPTED |
| Conversation-based tracking and cancellation via Groq | Implemented but unverified | Their direct MCP tests do not establish conversational behavior |
| Long-history rollover, process crash recovery and four-turn in-process cap | Implemented but unverified | Checked recent short history, client interruption, duplicate races and provider throttling |
| General free-form restriction interpretation | Missing complete coverage | Supported English forms documented in GENIE_AGENT.md |
| Production behavior locally | Implemented and tested | All eight requested commands passed. A later evaluation-token HTTP 500 did not recur on the final run. Its cause remains unknown |
| External blockers | None for this local acceptance run | Public deployments and the 40-intent evaluation were outside this phase |

The final expanded deterministic suite rejected a mild swap before mutation, accepted a spicy replacement while preserving constraints and passed the owner and foreign DELETE checks. Local token instrumentation ran synchronously during live calls, so the reported service times include measurement overhead.
