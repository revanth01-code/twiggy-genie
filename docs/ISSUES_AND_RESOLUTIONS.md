# Issues and Resolutions

## Resolved

### Phase 4 concurrency and MCP coverage
- **Issue:** The prior report lacked automated checkout/cart/profile concurrency tests and exposed only `ping_twiggy`.
- **Root cause:** The Phase 4 implementation completed without the mandatory concurrency gate, and MCP registration remained limited to the transport spike.
- **Affected components:** Order confirmation, cart mutations, profile updates, MCP transport and tool discovery.
- **Permanent solution:** Added serializable database race coverage using isolated sandbox users and real catalogue fixtures, plus the ten-tool MCP registration reusing existing services.
- **Regression test:** `pnpm test:concurrency` and `pnpm test:mcp`.
- **Verification:** Concurrency script passed same/different confirmation, cart/profile/budget races, concurrent budget additions and cross-restaurant mixing; official MCP client passed tool discovery and commerce workflow.
- **Status:** Resolved.

### MCP update_cart union schema
- **Issue:** MCP Inspector exposed `update_cart` with an empty input schema because a Zod discriminated union was registered as the SDK input shape.
- **Root cause:** MCP SDK JSON-schema conversion did not expand the union for the tool-discovery representation.
- **Affected components:** `update_cart` MCP input schema.
- **Permanent solution:** Expose explicit operation fields in the tool input and validate them with the existing discriminated union in the callback.
- **Regression test:** MCP Inspector tool discovery and official MCP client tests.
- **Verification:** Inspector showed `operation`, `dish_id`, `quantity`, `old_dish_id` and `new_dish_id` fields.
- **Status:** Resolved.

### MCP/internal conflict mapper syntax
- **Issue:** A new recognized Prisma conflict mapping block produced a TypeScript/esbuild syntax failure.
- **Root cause:** The conflict block was inserted inside the Zod branch instead of as a sibling branch.
- **Affected components:** MCP error mapping and MCP integration tests.
- **Permanent solution:** Corrected branch structure and added recognized `P2034`/`P2028` mappings to stable validation responses.
- **Regression test:** MCP official client suite and lint/typecheck.
- **Verification:** MCP suite passed after correction; lint passed.
- **Status:** Resolved.

### Neon cold-start verification contention
- **Issue:** Parallel integration processes could expose Neon cold-start and interactive transaction timeout symptoms.
- **Root cause:** Concurrent cold database processes competed during compute resume; no permanent timeout increase was used.
- **Affected components:** Concurrency script and MCP integration script.
- **Permanent solution:** Warmed pool with a read-only query, stopped stale processes and ran database/MCP/concurrency gates sequentially.
- **Regression test:** `pnpm db:verify`, `pnpm test:concurrency`, `pnpm test:mcp`.
- **Verification:** Final sequential runs passed after stale process cleanup and database warm-up.
- **Status:** Resolved.

### Shared package declarations were emitted under the wrong directory
- **Issue:** API imports could not resolve `@twiggy/shared` declaration files.
- **Root cause:** The shared package `tsconfig.json` used an output layout without a matching package declaration entry.
- **Affected components:** Shared package build, API typecheck.
- **Permanent solution:** Set `rootDir` to `src` and preserve `dist/index.d.ts`/`dist/index.js` exports.
- **Regression test:** Shared package Vitest suite and workspace typecheck.
- **Verification:** Workspace typecheck passed.
- **Status:** Resolved.

### Neon verification could encounter cold-start connection timeouts
- **Issue:** Database verification and migration commands occasionally timed out while Neon resumed compute.
- **Root cause:** Provider cold-start/network timing, not a destructive database state or migration reset.
- **Affected components:** Neon-backed scripts and live verification.
- **Permanent solution:** Retain direct URLs for migrations, pooled URLs for application traffic, and retry verification only after connectivity recovers. No timeout or retry count was increased to hide application failures.
- **Regression test:** Live `db:verify` and migration deploy checks.
- **Verification:** Migration deploy and database verification passed after compute recovery.
- **Status:** Resolved.

### Phase 4 concurrency and MCP coverage were incomplete
- **Issue:** Prior reports did not execute automated checkout/cart/profile concurrency tests or expose MCP commerce tools.
- **Root cause:** Phase 4 implementation completed before the concurrency gate and MCP registration was skipped.
- **Affected components:** Order placement, cart mutations, profile updates, MCP server.
- **Permanent solution:** Keep serializable transactions and add isolated database race tests before completing MCP registration. Register all Phase 5 tools through shared REST/service implementations.
- **Regression test:** Concurrency script and official MCP client workflow.
- **Verification:** Pending until tests execute.
- **Status:** Unresolved until verification.
