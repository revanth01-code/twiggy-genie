# Operational and security notes

- **Disconnected turns.** Keep the original request ID. Duplicate lookup is bound to the specific reply. A missing or unsaved reply is unresolved even if a later turn succeeded. Refresh authoritative state before any new write. Read-only MCP work can be aborted. Failed connections close. A timeout cannot prove a mutation failed.
- **Profile edits.** Partial updates must leave omitted allergy and city fields untouched. A preview requires current profile and cart revisions. The first cart starts at version 1 and its first edit advances to 2.
- **Sandbox access.** Leave ENABLE_EVAL_TOKEN enabled for evaluation. Requests use at most 8 KiB for issuance and 64 KiB by default elsewhere. A process accepts 120 validated issuance attempts per rolling minute, then returns HTTP 429 with Retry-After. Successful responses should never be cached. This shared limit can affect legitimate bursts and resets on restart. There is no persistent quota, sandbox retention job or per-account inference budget. Monitor requests, database growth and provider spend.
- **Privacy.** The browser holds a 24-hour bearer in session storage. Keep credentials out of logs, screenshots, configuration and URLs. Private pending approval state can contain recoverable confirmation material. Authorized previews and history may include addresses. Limit database access and avoid typing sensitive data in chat. Disabling issuance does not revoke existing credentials.
- **Deployment.** A chat 404 can indicate disabled Genie. Check flags and exact frontend origin for CORS. A literal search miss or closed branch can yield no candidates. Never infer global inventory from a single search. Recover provider failures by reviewing current state first.

## Dependency exposure at candidate verification

Full and production-only audits fell from three high advisories to one, with zero critical. Root pnpm overrides target only the two Prisma 7.10.1 parents. Recheck both pins when changing Prisma and remove them once upstream resolves patched versions.

- [Zod 3.25.76](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) remains open. Public signup and evaluation profiles accept arrays. The 64 KiB default and 8 KiB evaluation body limits reduce exposure. Check collection sizes before parsing and rate-limit public routes. The first listed fix is 4.6.6. With 4.6.7 the Genie converter emitted a string for a required dish ID and quantity object because it reads Zod 3 internals. Migrate the converter and compare Gemini declarations, MCP schemas and shared event validation before switching.
- [Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw) moved from 3.20.0 to 3.22.6 under `@prisma/config`. No use of the affected TemplateLiteral decoder with untrusted input was identified.
- [mysql2](https://github.com/advisories/GHSA-f763-mv98-7rv9) moved from 3.24.4 to 3.27.0 under `prisma`. Twiggy uses PostgreSQL and does not query MySQL in NO_BACKSLASH_ESCAPES mode.

Recheck with `pnpm audit --prod` on the frozen lockfile before future updates. Review compatible upstream Prisma updates and test together with generated client and migration tooling.

- **Eligible catalogue misses.** A real dish can be absent from the eligible subset because of allergies, location or budget. Do not offer an unrelated refinement for a known label. Enforce group affordability before presenting options and recheck the cart before applying an edit.
- **Intermittent SDK failures.** Five isolated runs and two concurrent read probes did not reproduce the high-value preview or minimum-spice swap failures. Preserve typed error codes and check cart versions before attributing these to timing, database conflicts or simulator activity.
## Cart and preference consistency

D0088 reproduced locally after an empty cart retained its old profile version. Raising the budget from ₹500 to ₹600 caused HTTP 409 CART_PROFILE_CHANGED on a valid add. Revalidate the cart against live restrictions instead of rejecting its creation revision. When a saved diet tightens, combine it with the older stored cart diet using the stricter restriction. A previously saved nonvegetarian limit must not block eligible vegetarian lines. Keep the approval and confirmation revision checks. Regression command from the repository root with a local test database and free PORT is `node --env-file=.env --import tsx apps/api/scripts/test-preferences.ts`.

A multilingual model reply can falsely acknowledge a saved change. Require a visible proposal, approval and successful write. The current profile is included as untrusted task data. Use get_my_preferences to verify persistence. A dislike is never equivalent to a verified allergen exclusion.
