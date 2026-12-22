# MCP Transport Spike

## Implementation

The API exposes `POST /mcp` with a stateless official MCP Streamable HTTP transport. The temporary `ping_twiggy` tool accepts an optional `message` and returns `success`, the echoed message and the bearer-token subject.

## Authentication

Every MCP request must include `Authorization: Bearer <signed-token>`. The server verifies the JWT signature and expiration and uses only `sub` as the synthetic user identity. Stateless transport does not issue MCP session IDs.

## Protocol behavior

- Initialization: supported by the official SDK client.
- Protocol version: the installed SDK must be verified by an actual client test.
- Session IDs: not issued.
- Missing, invalid and expired tokens: rejected by Fastify middleware.
- Legacy initialization compatibility: intended through the official SDK transport; pending real Inspector verification.

## Commands

```powershell
pnpm --filter @twiggy/api test:mcp
npx @modelcontextprotocol/inspector
```

Generate a token only in a local shell:

```powershell
$env:JWT_SECRET="local-development-secret"
pnpm exec tsx apps/api/scripts/make-dev-token.ts --subject synthetic-user-a --expires 300
```

## Results

- SDK version: `@modelcontextprotocol/sdk` 1.32.3.
- Inspector version: 2.20.0.
- Transport: Streamable HTTP at `/mcp`.
- Supported behavior: official SDK client initialized and completed discovery and calls in the automated test.
- Session IDs: none (`sessionIdGenerator: undefined`).
- Automated client outcomes: passed discovery, ping, missing/invalid/expired-token rejection, user isolation and concurrent calls.
- MCP Inspector CLI outcomes: passed `tools/list` and `tools/call ping_twiggy` with a valid bearer token. The live response identified `synthetic-inspector`.
- Manual web Inspector UI: not run.
- Phase 5: all mandatory and supplementary commerce tools are registered on `/mcp`.
- MCP Inspector 2.20.0 CLI tool discovery passed for all 10 tool names.
- Inspector calls passed for search, menu, constraints, add, view, preview, place, replay-compatible place, track and cancel.
- The production server excludes `ping_twiggy`; test/development mode retains it for connectivity verification.
- Phase 2 database-backed verification: passed through official MCP client tests and MCP Inspector CLI with fresh `/api/eval/token` users.
