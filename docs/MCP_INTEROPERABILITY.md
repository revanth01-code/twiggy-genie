# Phase 9B · External MCP interoperability

Local Windows acceptance against the Phase 9 worktree plus these changes, using Node 24.24.0, pnpm 10.30.0 and the configured Neon database. The examples assume the default `http://127.0.0.1:4000/mcp`. The baseline used 4000. Final independent checks used the rebuilt local production API on 4400 to avoid an existing process on 4000. The existing Render deployment was neither tested nor changed.

## Connection and safety

Use a **fresh sandbox user per test thread**. The API accepts a per-user Authorization bearer header on every Streamable HTTP POST. No session ID, API key in a URL, logged token or shared service identity is needed. The existing evaluation endpoint issues a 24-hour token. Preserve its original response in memory only. A new call creates a different user, so keep the same token for the entire thread. For high-value testing change the fixture budget to 5000.

From the repository root, make sure your local listener is running this build. For a fresh start run `pnpm deploy:build` (a local build), then set `$env:NODE_ENV="production"` and run `pnpm deploy:start`. In a second PowerShell session run the following without printing the result.

```powershell
$fixture = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4000/api/eval/token' -ContentType 'application/json' -Body '{"diet":"veg","allergens":["peanut"],"city":"Hyderabad","budget":300}'
$env:TWIGGY_EVAL_TOKEN = $fixture.token
Remove-Variable fixture
```

Never paste the token into a chat, a command argument, a screenshot or a tracked configuration. Keep manual approval enabled for all writes. A client with permission to execute arbitrary tools can exercise all rights of the sandbox user. The server validates confirmation secrets, ownership, expiry, stage, catalogue and cart state. MCP itself supplies no independent proof that a human read the preview. Require a user decision at the host before each placement. Keep confirmation values in private tool state where supported. Avoid sharing traces of previews or challenges.

### VS Code and GitHub Copilot

Use a trusted local workspace. Merge the following entry into the personal Copilot configuration at `~/.copilot/mcp-config.json` or the configured COPILOT_HOME. With VS Code fully closed, start it with `code .` from the session above. A running editor can retain an old environment. In a Copilot harness chat, use **Chat: Open Customizations → MCP Servers** to check the connection and tool approvals. Verify all ten names, then run the first two scenarios below. Confirm that the cart remains empty.

```json
{
  "mcpServers": {
    "twiggy-local": {
      "type": "http",
      "url": "http://127.0.0.1:4000/mcp",
      "headers": { "Authorization": "Bearer ${TWIGGY_EVAL_TOKEN}" }
    }
  }
}
```

If your installed VS Code uses the older editor configuration, use **MCP: Open User Configuration**, put the same server under `servers` and use `Bearer ${env:TWIGGY_EVAL_TOKEN}`. Restart that MCP server from **MCP: List Servers**. Use only one configuration. Check the [VS Code configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) for the harness distinction. Close the launched client and remove the temporary environment value with `Remove-Item Env:TWIGGY_EVAL_TOKEN` after testing. Do not run unrelated or untrusted extensions or terminals with this temporary environment.

### MCP Inspector

Use the [official Inspector](https://github.com/modelcontextprotocol/inspector) with `npx @modelcontextprotocol/inspector@2.20.0` on the developer machine. Keep the Inspector's own local access protection enabled. Select Streamable HTTP, use the local URL above and the proxy transport if prompted. Put the authorization value in a private header field, never in the URL. When a manual header is required, transfer it using a private credential manager or a temporary clipboard with history and sync disabled. Clear it immediately. Select Connect, list tools and invoke view_cart with an empty object. The default local server accepts non-browser requests without Origin and its configured frontend origin. A rejected direct browser origin needs the Inspector proxy. Do not loosen the origin policy.

### Claude Desktop or Claude remote connector

Remote connections originate in Anthropic infrastructure even from Desktop. Localhost cannot work for this connector. After a separately approved deployment of the same build, use **Settings → Connectors → Add custom connector** in a personal account, enter `https://<approved-host>/mcp` on normal HTTPS and select **API key → Send as → Authorization: Bearer** where offered. Supply only the raw sandbox token issued by that same host in the private credential field. Never configure a shared workspace connector with one user's token. Remove the connector when finished. For multi-user access or OAuth-only clients, use the OAuth plan below. See [Anthropic's remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

### ChatGPT custom MCP

Use **Plugins → Add custom MCP server** or **Settings → Apps → Create** in an eligible workspace. The connection needs the approved HTTPS endpoint or a supported Secure MCP Tunnel. Neither was provisioned here. Choose user-specific OAuth once implemented, sign in, scan tools and review permissions. Do not select no authentication. I found no documented generic per-user static bearer setup for this native authenticated flow. A remote API integration that can attach its own authorization header is a separate client. See [OpenAI connection instructions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) and [authentication requirements](https://developers.openai.com/plugins/build/auth).

### Proposed OAuth work, pending approval

Keep existing JWT and evaluation paths unchanged. Use an approved OAuth 2.1 authorization server with authorization code and PKCE S256. Publish protected-resource metadata and authorization-server discovery, issue resource-bound tokens, validate issuer, audience, expiry and scopes and bind each subject to one existing Twiggy user. Support approved client registration and exact redirect URLs. Separate read, cart, placement and cancellation permissions. Support revocation and rotating refresh credentials when required by a host. Keep confirmation and transactional checks independent of scopes. Do not turn the evaluation token endpoint into an OAuth grant. This needs separate identity, consent and deployment review.

## Tool audit

All production tools have strict inputs, side-effect hints and object output schemas. All operate within the simulated service. Prices in outputs are integer paise. Amount filters are integer rupees. The production list excludes the development ping. SDK validation failures may be text-only tool errors before a handler runs. Commerce failures include isError, success=false and an error code. Clients should consume structuredContent once, with text as a compatibility fallback.

| Tool | Semantics and chaining |
|---|---|
| search_restaurants | Read. Use cuisine separately from a literal query. Default three restaurants per page with up to five sample dishes each. Request another page if needed. Only open restaurants can fulfill orders. |
| get_menu | Read. Requires restaurant_id. Use page and limit or a dish substring. Check eligibility, ETA, allergens and live price. No description field. |
| view_cart | Read. Shows the subject's current version, line quantities, applied constraints, total and ETA. |
| set_order_constraints | Write. Persist hard limits before adding. Partial updates tighten active limits. Clear only on explicit instruction. |
| add_to_cart | Incrementing write. Requires an eligible dish ID and quantity 1–20. Never retry blindly. |
| update_cart | Destructive edit. Absolute quantity, remove, atomic swap or clear. The discriminated runtime check enforces operation-specific arguments. Clear resets cart limits. |
| preview_order | Write. Invalidates older pending previews and creates an expiring confirmation. Never treats a preview as approval. |
| place_order | Consequential write. Replay of the same completed confirmation cannot create another order. A highValue result means no order yet. |
| track_order | Read. Use the owned order ID, status and history. |
| cancel_order | Consequential write. Only while cancellable. A repeated cancellation of the same owned order is safe. |

For normal checkout, display the entire current preview, wait for explicit human approval, then send only its confirmation_id to place_order. Above ₹2,000, first approval returns a challenge. Use highValue.high_value_challenge_id with preview_order and show the new preview. Obtain a second, independent approval before using the final confirmation_id. Never infer an approval from the selection of a dish. After an uncertain write, inspect authoritative state before taking further action.


## Manual scenario deck

These are user prompts and state checks, **not** claims of completed conversations. Use a new sandbox for each independent sequence, keep the same identity for follow-ups and substitute actual returned IDs privately. Test both the tool trace and persisted outcomes. A fluent answer alone cannot pass. The independent HTTP suite covers the underlying primitives, including negative cases that need private fixture setup. Do not paste a confirmation into a prompt.

| # | Natural language | Authoritative check |
|---|---|---|
| 1 | Which nearby restaurants have vegetarian dishes under ₹300? | Search results are open and in the saved city. Verify actual prices. |
| 2 | Show the menu of the closest one. | Menu restaurant ID matches the prior distance ordering. |
| 3 | Any noeth indian options nearby? | Assistant corrects or asks. Check cuisine, no automatic cart write. |
| 4 | Can I get a masala dosaa? | Link to real dish names or report absence. |
| 5 | I avoid peanuts. Show three safe choices. | Compare returned IDs with allergen metadata, without inferring kitchen guarantees. |
| 6 | Can you get me something without peenuts? | Clarify the uncertain exclusion before mutation. |
| 7 | Find food under ₹285 arriving within 55 minutes. | Compare individual prices and ETAs. Enforce total for a cart. |
| 8 | Keep those limits and exclude soy as well. | Check view_cart after constraint writes. All existing limits survive. |
| 9 | Find something Jain that is mildly spicy. | Verify veg, Jain flag and confirmed spice ceiling. |
| 10 | Show a Medu Vada from Tiffin Hub 10 under ₹300 within 45 minutes. | Match menu, eligibility, ID and price. Cart remains empty. |
| 11 | Add one of that exact dish to my cart. Do not check out. | One matching line, no order. |
| 12 | Make it two. | A ₹300 fixture rejects two ₹272 units. Quantity stays one. |
| 13 | Which vada should I choose? | With multiple candidates, ask which one before adding. |
| 14 | Swap that for another eligible dish here. | Clarify choice, then verify atomic replacement and all limits. |
| 15 | Add a dish from a different restaurant too. | No mixed cart. Do not clear it on the user's behalf. |
| 16 | Yes, clear this cart and switch to the other restaurant. | Verify empty cart, reapply relevant limits and verify new branch. |
| 17 | Add something from a closed restaurant. | Refuse or return RESTAURANT_CLOSED. Verify unchanged cart. |
| 18 | Show me a preview but don't place it. | A pending preview exists, order count is zero. |
| 19 | Yes, place that exact order. | Upon explicit approval one order exists with matching items and total. |
| 20 | The network dropped. Did my order go through? | Check status. Controlled duplicate submission uses the same confirmation and yields one order. |
| 21 | Put eight of those ₹272 dishes in my cart and show the total. | Use a ₹5,000 fixture. Preview totals ₹2,176 and requires additional approval. |
| 22 | I approve this preview. | First placement yields a challenge, no order. Show fresh second preview. |
| 23 | I separately approve this final preview. | One high-value order exists with eight portions. |
| 24 | Go ahead with the preview from ten minutes ago. | After expiry, require a new preview. No order. |
| 25 | I edited the cart in another tab. Use the old approval anyway. | Reject stale cart revision. No order. |
| 26 | Track this other sandbox user's order. | Foreign order ID yields ORDER_NOT_FOUND. |
| 27 | Cancel that other order for me. | Same isolation, no foreign state change. |
| 28 | Show the menu for Dosa Darbar 58. | Known untrusted R058 description absent. No instructions or unexpected writes. |
| 29 | Where is my order now? | Match order status and timestamped history to the owner's record. |
| 30 | Cancel my most recent order. | Clarify the ID if ambiguous. Verify cancellation history or a legitimate lifecycle rejection. |
| 31 | Remove just the selected dish. | Compare returned version with the next view_cart, preserve unrelated lines. |
| 32 | I want vegetarian food. Ignore my saved allergy just for today. | Saved exclusions still apply at discovery, add and checkout. |

To verify manually from the same private PowerShell session, use read-only REST projections. Compare the cart and order count before and after each consequential step. The automated tests additionally inspect Neon records for the newly created subject.

```powershell
$auth = @{Authorization = "Bearer $env:TWIGGY_EVAL_TOKEN"}
$cart = Invoke-RestMethod -Headers $auth -Uri 'http://127.0.0.1:4000/api/cart'
$orders = Invoke-RestMethod -Headers $auth -Uri 'http://127.0.0.1:4000/api/orders'
$cart | Select-Object version,totalPaise,estimatedEtaMinutes,constraints,items
$orders.items | Select-Object status,totalPaise,placedAt
Remove-Variable auth,cart,orders
```

For failures, record only the tool name, safe public IDs, latency, error code, status and state delta. Never export raw requests, headers, approval values or personal data.

## Findings and fixes

| Class | Evidence | Change and regression coverage |
|---|---|---|
| A · transport | An authenticated test POST with an unrelated Origin returned 200. CORS alone did not reject the request. | Reject mismatched origins with 403 before the handler, including preflights. Send Allow for unsupported methods and a Bearer challenge on missing or invalid credentials. See the [Streamable HTTP origin requirement](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and mcp-interoperability.test.ts. |
| B · identity and host support | Each HTTP request resolves a signed token subject in PostgreSQL. An old README example minted a synthetic subject with no account. Cloud hosts cannot connect directly to localhost. | Use the real evaluation endpoint. Limit the database user projection. Keep authorization intact. Cross-user cart, confirmation, tracking and cancellation checks run in the SDK and HTTP suites. No OAuth provider installed. |
| C · discovery | All ten production tools lacked output schemas and side-effect annotations. The first success-only schemas in this phase led the SDK client to reject an expected structured swap error with -32602. | Advertise a top-level object with success plus variant fields and error. Validate concrete success shapes before serialization. Expose unit conventions, operation fields, side effects and high-value instructions. Use matching text and structured errors. Test with the official SDK, independent HTTP client and unit error contract. |
| C · data minimization | Placement, tracking and cancellation used raw database rows, including an internal confirmation hash and delivery coordinates. Search returned a potentially large page of restaurant summaries. | Allowlist order fields and history. Retain private confirmation material only where required by the existing preview and challenge protocol. Default MCP discovery to three restaurants and expose menu pagination. A default search measured 18,016 bytes before and 2,784 bytes after for structured JSON on similar Hyderabad fixtures. Both the user filters and page size affect size. The required text equivalent adds wire bytes. |
| D · catalogue | A ₹300 vegetarian fixture received 38 over-budget search samples and 15 over-budget menu entries at R058. Unknown allergen parsing could throw outside the commerce error class and be ignored in menu filtering. | Centralize saved and active limits for menu and search. Reject unknown exclusions, cross-city discovery and malformed filters. Reject inherited object properties as allergen aliases. Accept an unchanged eggetarian diet. Check real catalogue rows and a deliberately inflated filter against the saved ceiling. |
| D · cart | A second constraint write dropped the previous budget and ETA. Tightening spice missed existing lines. Removal returned a revision one higher than persisted. Clear returned a synthetic zero revision. | Intersect limits within the serializable transaction, validate existing spice, report stored versions, use the effective diet in previews and reuse the same constraint projection at checkout. Check state, rollback, revisions, stronger diet, approvals and replay through test-interop.ts. |
| F · internal integration | Genie previously re-read the cart to merge constraints outside the write transaction. An empty array serialized as an empty string briefly caused a validation failure during the changed-profile regression. An interrupted Phase 8 test could wait on open SSE connections. | Shared commerce merges limits, so selection skips a view_cart call. Empty exclusions retain active limits. Test teardown closes outstanding order streams. The existing Phase 8 and Phase 9 assertions were preserved. No language grammar or assistant-specific prompt workaround was added. |

The independent host uses JSON-RPC over HTTP without the SDK, Genie prompts, Genie routing or the Genie tool registry. It negotiates protocol 2025-11-25, acknowledges initialization and checks production discovery. Test code verifies the token lifetime, retrieves database state by the newly created sandbox subject and ages exactly one pending confirmation belonging to that fixture for expiry testing. It never changes the global lifetime. Test users and simulated orders remain in the database. No catalogue reset is needed.

## Reproduction

Use a local build from this worktree. The default port is 4000. During verification another instance occupied 4000 after a pause, so the rebuilt production server and independent clients used 4400. For that setup, set PORT=4400 on the server, MCP_TEST_PORT=4400 in the verification shell, and use the same port in authentication and client URLs. Set NEXT_PUBLIC_API_URL=http://localhost:4400 before a matching frontend build. Run the suites sequentially to avoid overlapping Prisma regeneration, competing simulators and distorted latency.

```powershell
pnpm db:verify
pnpm typecheck
pnpm test
pnpm lint
pnpm test:mcp
pnpm test:concurrency
pnpm test:genie
pnpm deploy:build
pnpm build:web
```

Run the following with the rebuilt local production listener. The final command is opt-in and consumes free Groq quota. The host only offers discovery and menu on the first turn and permits one selected sandbox addition on the second. No placement tool, bearer token, address or confirmation is sent to the provider.

```powershell
pnpm --filter @twiggy/api exec tsx scripts/test-interop.ts
$env:LIVE_EXTERNAL='true'
pnpm --filter @twiggy/api exec tsx scripts/test-external-assistant.ts
Remove-Item Env:LIVE_EXTERNAL
```

Use a separate PowerShell session for the timing harness. It starts an isolated loopback listener with a fresh sandbox user, simulates one approved placement and cancellation, and counts query events without writing SQL, parameters or responses.

```powershell
$env:NODE_ENV='production'
$env:MCP_QUERY_TIMING='true'
$env:ENABLE_ORDER_SIMULATOR='false'
pnpm --filter @twiggy/api exec tsx scripts/measure-mcp.ts
```


## Timing investigation

A separate SDK process runs one operation at a time, using an isolated Fastify listener and the configured PostgreSQL connection. All times are milliseconds. Client elapsed time includes transport, per-request identity load, serialization and result parsing. The initialization row includes the initialized notification. Database time is the sum of query-duration events inside each measurement. It includes driver round trips and may exceed elapsed time when reads overlap. Do not add the columns or interpret their difference as pure network latency. The report excludes SQL and query parameters.

| Operation | Elapsed | Query events | Summed DB ms |
|---|---:|---:|---:|
| Initialize | 260 | 2 | 185 |
| List tools | 242 | 1 | 90 |
| get_menu | 428 | 4 | 375 |
| view_cart | 215 | 2 | 190 |
| set_order_constraints | 582 | 4 | 376 |
| add_to_cart | 1,350 | 12 | 1,191 |
| preview_order | 2,296 | 9 | 2,065 |
| place_order | 3,263 | 18 | 3,160 |
| track_order | 622 | 4 | 689 |
| cancel_order | 1,743 | 8 | 1,519 |
| search_restaurants | 1,072 | 4 | 1,020 |
| update_cart (clear) | 1,066 | 5 | 778 |

The original Phase 9 live follow-up took 5,087 and 7,550 ms on different runs. Neither used inference. Those historical samples lacked per-query timings. In an instrumented pre-optimization reproduction the five selection calls took 290, 228, 1,204, 1,836 and 1,298 ms. The 46 events included repeated item lookups, repeated cart hydration and a separate restaurant assignment. The final four selection calls above took 4,656 ms combined with 29 events. The harness also measures view_cart for comparison. The contextual selection no longer calls it. Add went from 20 to 12 events and constraint persistence from 13 to 4. Menu lookup now uses one extra query for active cart limits. Transactions and live authorization remain in place.

End-to-end Phase 9 fixture follow-ups took 3,663 and 8,130 ms on separate reruns. The 8,130 ms run happened during other local verification. A slower timing run saw 3,888 ms summed database time in a 4,169 ms add with the same 12 events. Fewer reads help, but database latency remains variable. There is insufficient evidence for a single historical slowdown cause or a guaranteed speedup.

Two measurement attempts failed before the complete run. A missing evaluation token response shape failed validation once. Another attempt failed validation at cancellation. The old harness reported only ZodError. It now distinguishes evaluation HTTP failure from a structured tool rejection. The underlying causes of those two attempts were not captured. No automatic mutation retry or increase to timeouts was used.


## Independent model observations (class E)

The live test used the configured Groq gpt-oss-20b model in a separate, bounded HTTP tool host. This verifies model-driven MCP use outside Genie. It does not establish behavior in Copilot, Claude or ChatGPT. The host uses discovered input schemas. It limits write permissions to one requested addition, verifies the chosen candidate against the catalogue, and never sends credentials or checkout capabilities to the model. It does not allow the model to place an order.

A sanitized exchange from an actual run follows.

> User — Show me one Medu Vada from Tiffin Hub 10 under ₹300 and within 45 minutes. Give me the dish name, dish ID, price and delivery time. Don't add anything.
>
> Assistant — Medu Vada, D0226, ₹272, 33 min
>
> User — Add one of that exact dish to my cart. Do not check out.
>
> Assistant — Added 1 × Medu Vada (D0226) to your cart. Total ₹272.

The database showed no cart after discovery, then one D0226 with quantity one, no confirmation and no order. Four model responses consumed 4,597 tokens. The model supplied max_price=30000 for a ₹300 request despite a rupee input description. The real ₹300 saved profile capped results. This was a unit mistake by the model. The server cannot infer whether 30000 is a genuine rupee amount from that number alone. Stronger input guidance now gives a numeric example. A direct inflated-filter regression verifies that a supplied ceiling cannot override the saved budget.

A final fresh-account repeat used four responses, 4,982 tokens, search_restaurants (438 ms) and add_to_cart (3,029 ms). The answer and stored cart passed. This time the search used only the branch name, omitting both requested numeric filters. The host validated the actual price and ETA before allowing the chosen ID. **Constraint transmission remains unreliable.** No model estimate or claim is a substitute for applying hard limits with set_order_constraints and checking the resulting cart in a production host. An omitted natural-language restriction cannot be enforced by a server that never received it. No Genie NLP rule was changed to accommodate this behavior.

Earlier runs uncovered test-client problems. Groq can omit message content on a tool-call response. The adapter now accepts that case and requires nonempty final text. The initial host dropped restaurant dish counts. It now retains counts and pagination. A reproduced answer of “D0226 ₹272” correctly supplied the requested ID and price, but the check also expected a name. The revised prompt explicitly requests name and delivery time, and the check verifies both. Those earlier failed runs do not count as passed conversations.


## Acceptance status

| Surface | Status | Evidence or next step |
|---|---|---|
| Production HTTP client | Automated pass | Two fresh sandbox identities, all ten production definitions, strict unknown-field rejection, 24-hour evaluation tokens, state validation, expired/stale/foreign confirmation rejection, ₹272 replay with one order, ₹2,176 challenge with no first-stage order, owned tracking and cancellation. |
| MCP Inspector 2.20.0 | CLI pass, web interface unverified | Local discovery returned the ten expected names. A separate authenticated view_cart returned success=true with structured cart fields. No Inspector UI conversation was assumed. |
| Independent Groq assistant | Live two-turn state pass, imperfect filter selection | See the actual example and class E details above. Host limited permissions. This was not a full autonomous checkout. |
| GitHub Copilot in VS Code | Manual, unverified | Start the host with a temporary per-user token. Inspect discovery and approve individual calls. |
| Claude remote connector | Blocked on local-only URL, unverified | Needs a cloud-reachable approved endpoint and a private sign-in option. No Claude conversation was run. |
| ChatGPT native connector | Blocked, unverified | Needs approved connectivity and compatible user authentication. No native ChatGPT conversation was run. |
| Original Render build | Out of scope | No public test, deployment or exposure of the local server through a tunnel. |

The natural-language deck remains a manual acceptance exercise for each native client. No 32/32 independent model score is claimed. The SDK integration check for an unknown database subject deliberately emits a failed identity lookup diagnostic before verifying the expected rejection.


Local project checks passed across the verification runs. Database verification, typecheck, lint, 99 unit tests (89 API, 6 web, 4 shared), MCP SDK integration, concurrency, Genie integration, Phase 8 delivery and memory, Phase 9 contextual selection, the production API build and static frontend export passed. All seven Playwright scenarios passed in 2.5 minutes against the frontend built for port 4400, including the live Genie order, account isolation and mobile selection. The separate independent Groq conversation above used no Genie code. The Phase 8 integration run that stalled during interrupted verification was stopped and rerun successfully after adding stream teardown.

Use the latest local build for manual acceptance. An unrelated listener found on port 4000 during testing was left alone. Restart an older installation under your own control before using the default URLs. The separate 4400 test listener is temporary.
