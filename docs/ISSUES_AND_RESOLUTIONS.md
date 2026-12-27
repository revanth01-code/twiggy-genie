# Operational and security notes

- **Disconnected turns.** Keep the original request ID. Duplicate lookup is bound to the specific reply. A missing or unsaved reply is unresolved even if a later turn succeeded. Refresh authoritative state before any new write. Read-only MCP work can be aborted. Failed connections close. A timeout cannot prove a mutation failed.
- **Profile edits.** Partial updates must leave omitted allergy and city fields untouched. A preview requires current profile and cart revisions. The first cart starts at version 1 and its first edit advances to 2.
- **Sandbox access.** Leave ENABLE_EVAL_TOKEN enabled for evaluation. Requests use at most 8 KiB for issuance and 64 KiB by default elsewhere. A process accepts 120 validated issuance attempts per rolling minute, then returns HTTP 429 with Retry-After. Successful responses should never be cached. This shared limit can affect legitimate bursts and resets on restart. There is no persistent quota, sandbox retention job or per-account inference budget. Monitor requests, database growth and provider spend.
- **Privacy.** The browser holds a 24-hour bearer in session storage. Keep credentials out of logs, screenshots, configuration and URLs. Private pending approval state can contain recoverable confirmation material. Authorized previews and history may include addresses. Limit database access and avoid typing sensitive data in chat. Disabling issuance does not revoke existing credentials.
- **Deployment.** A chat 404 can indicate disabled Genie. Check flags and exact frontend origin for CORS. A literal search miss or closed branch can yield no candidates. Never infer global inventory from a single search. Recover provider failures by reviewing current state first.

## Dependency exposure at candidate verification

Production audit reported zero critical and three high advisories. No major upgrade or forced transitive override was applied.

- [Zod 3.25.76](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) is directly exposed to public input. Body limits reduce oversized collection risk but are not a patch. Validate schema conversion and MCP compatibility before moving to the fixed 4.x line.
- [Effect 3.20.0](https://github.com/advisories/GHSA-7589-6fvf-x4pw) is transitive via Prisma configuration. No direct use of the affected TemplateLiteral path with attacker-controlled patterns was identified.
- [mysql2 3.24.4](https://github.com/advisories/GHSA-f763-mv98-7rv9) is transitive. The application uses PostgreSQL and does not execute queries in MySQL NO_BACKSLASH_ESCAPES mode.

Recheck with `pnpm audit --prod` on the frozen lockfile before future updates. Review compatible upstream Prisma updates and test together with generated client and migration tooling.

- **Eligible catalogue misses.** A real dish can be absent from the eligible subset because of allergies, location or budget. Do not offer an unrelated refinement for a known label. Enforce group affordability before presenting options and recheck the cart before applying an edit.
- **Intermittent SDK failures.** Five isolated runs and two concurrent read probes did not reproduce the high-value preview or minimum-spice swap failures. Preserve typed error codes and check cart versions before attributing these to timing, database conflicts or simulator activity.
