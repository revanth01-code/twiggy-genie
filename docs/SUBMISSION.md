# Submission checklist

**Local candidate only.** Code and evaluation runner at `a32fd6d2b299a0c568df5d3df4dce200a6d02a33`. Documentation and ignore rules follow. The [frontend](https://twiggy-genie-two-lime.vercel.app), [API](https://twiggy-genie-api-snaw.onrender.com/api/health) and [remote MCP](https://twiggy-genie-api-snaw.onrender.com/mcp) are earlier deployments. Confirm the release SHA on both hosts after approval.

| Mandatory requirement | Evidence | Assessment |
|---|---|---|
| M1 · Auth and profile | Fresh synthetic signup 201, wrong password 401, login 200, budget PATCH and profile read 200. Saved peanut allergy and veg diet persisted. SDK checked isolation and auth rejection. | Passed exercised paths |
| M2 · Commerce | Dataset audit, SDK discovery, menu, cart, preview, order, tracking and closed-branch checks. Earlier seed verification matched 120 branches, 3,000 dishes and all four migrations. Earlier hosted tracking reached all five states and verified reconnection and cancellation separately. | Passed exercised paths |
| M3 · MCP | Official SDK and fresh bearer identities. Earlier hosted simulation passed 15/15 categories covering all eight tools, including invalid, expired, stale and replayed confirmation checks. Current SDK suite passed isolation, concurrent calls and high-value challenge. | Local pass and prior remote evidence |
| M4 · Genie | Real chat SSE and MCP traces, approved edits and placement in #2, #8 and #22. #1 and #15 did not complete checkout. #4 failed the clarification criterion. No blanket claim for arbitrary corrections. | Partial conversational reliability |
| M5 · Guardrails | Saved dairy, peanut, veg, Jain, budget, closed branch, ownership and two-step ₹2,176 approval exercised in previous hosted tests. Eight injected descriptions absent from remote discovery payloads. Current automated safety and SDK checks passed. No detected M6 violations. | Tested paths passed. #5 and #6 cannot establish these controls alone |
| M6 · Evaluation | [25 original tasks, five metrics and per-task evidence](EVALUATION.md). Live Gemini and authenticated MCP. All failures counted. | Complete, 16/25 successful |

## Reproducible verification

From a clean checkout with the [required environment](DEPLOYMENT.md), run the [README setup](../README.md#installation). The frozen candidate passed dataset audit, typecheck, lint, 199 API, 11 shared and 10 web tests, `pnpm deploy:build` and `pnpm build:web`. The SDK integration command `pnpm test:mcp` requires a configured database and creates simulated orders.

The static export passed two Chrome tests with controlled responses. Serve it via [frontend setup](FRONTEND.md), set PLAYWRIGHT_TEST_BASE_URL to the server origin and run `pnpm --filter @twiggy/web exec playwright test phase104.spec.ts`. Coverage includes public copy controls and layout, a single restored order stream and cancellation. Preference memory and local meal periods have controlled automated coverage. The paid run did not independently evaluate personalization, speech or browser rendering. Earlier browser tests exercised cart refresh. Repeat authenticated browser checks on the released pair.

## Outstanding submission gates

1. [GitHub](https://github.com/revanth01-code/twiggy-genie) was public at verification, created 21 December 2026 at 17:41:02 UTC (23:11:02 IST). Verify the official unlock was earlier. No exact unlock timestamp was supplied.
2. The brief requires seeding and a public repository. Six original files previously matched the [provided archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) byte for byte. All 40 intents remain. Neither the supplied brief nor dataset README states a separate redistribution licence. Confirm organizer terms for public inclusion. No licence is inferred.
3. Review [operational risks](ISSUES_AND_RESOLUTIONS.md), including three high dependency advisories, shared issuance limits and retention. Accept the documented task failures before release. Follow the [deployment checklist](DEPLOYMENT.md) only after explicit approval. No new migration, seed, provider or secret is required for the verified branch.
