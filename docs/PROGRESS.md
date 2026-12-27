# Release status

The application is hosted. The owner confirmed Sarvam visibility after [the authorization change](../apps/api/src/routes/speech.ts) at source revision `5440135`. The owner reports 2/2 targeted speech tests, typecheck and lint passed. Exact deployed SHAs and a complete hosted retest are unverified. [Acceptance](SUBMISSION.md) and [evaluation results](EVALUATION.md) distinguish older runs from the hotfix.

## Dependency security verification

The local Prisma 7.10.1 overrides resolve Effect 3.22.6 and mysql2 3.27.0. [Zod remains open](ISSUES_AND_RESOLUTIONS.md#dependency-exposure-at-candidate-verification). Node 24.24.0 and pnpm 10.30.0 passed frozen installation, typecheck, lint, production builds, isolated database checks, MCP, preferences, concurrency and five browser tests. All 268 tests passed serially after one parallel WAV test timed out.

## Multilingual text branch

The bonus branch keeps Gemini native tool calling. It adds catalogue vocabulary, canonical exclusion arrays, structured follow-up corrections and preview-bound simplified checkout. The browser supplies the preview version. Unversioned chat cannot approve a simplified checkout.

Live verification used 30 provider requests across two iterations (estimated US$0.0173049). The initial Telugu search omitted a peanut exclusion. Its retest sent the exclusion to discovery and menu validation. One approved portion of D2101 was present after checkout was declined, with zero orders. The last Hindi response was interrupted by the test cap. Final local schema enforcement and pending-limit recovery have controlled coverage. This is separate from the release evaluation.

## Conversational reorder branch

Live checks used 25 Gemini requests and an estimated US$0.0157278 across iterations. A Hindi history lookup and mixed-language edit selected only two portions of D2114 from a two-line delivery. Explicit checkout for ₹544 created one new simulated order. Replay left the order count unchanged. A separate Telugu refusal preserved the approved cart. All six cheaper, milder alternatives matched the checked catalogue constraints. A date miss originally led to repeated lookups and INVALID_TOOL_ARGUMENTS. The corrected run stopped at the requested date and answered without mutation. This verification is separate from M6.

## Voice-assisted ordering branch

Browser recognition and read-aloud use the existing text conversation. Controlled adapter tests are separate from live Gemini checks of reviewed text. The latter used nine requests, 16,305 input and 534 output tokens (estimated US$0.0062265). Telugu discovery and a Hindi/Hinglish reorder used live tools. One approved simulated checkout was idempotent on replay. No paid speech recognition or acoustic accuracy measurement was performed.
## Unified preference and release checks

The local candidate revalidates existing carts, shares saved preferences across REST, MCP and approved Genie changes, and selects authorized Sarvam first. A disposable PostgreSQL 18 cluster passed all five migrations, the official SDK suite and 25 preference integration checks. The new suite uses controlled model responses with real authenticated HTTP, SSE, database and MCP. Seven additional API unit tests cover multilingual approval, weaker diet rejection and superseded reset. Workspace tests passed (238 API, 19 web and 11 shared). See [release gates](DEPLOYMENT.md) and [evaluation evidence](EVALUATION.md).

### Local acceptance checklist

| Area | Verification and remaining scope |
|---|---|
| Conversation | Controlled tests cover social turns, discovery, corrections, language switching, ambiguity, bounded recovery and empty results. No new full conversational score. |
| Profile | Real local MCP and SSE checked explicit approval, version conflicts, taste reset, isolation, temporary budget, saved allergies and city changes. Focused live English, Hindi, Hinglish, Telugu and mixed requests exercised proposals. Verify exact wording manually. |
| Cart | D0088, stricter stored diet, removal, quantity, swap, stale approvals and newly ineligible items covered through service, browser and SDK tests. |
| Checkout | SDK and race tests exercise expiry, ownership, replay, cancellation and high-value steps. Browser checkout used a controlled preview call with real commerce. |
| Bonus | Controlled tests exercise history, delivered-order preferences, time hints, multilingual reorder and tracking. Browser tests verify reconnect, cancellation, integrations, capture and provider selection. Live microphone quality and hosted provider access require human checks. |
| Hosting | Existing frontend, health and readiness returned HTTP 200. Private dashboard settings, pending migration approval, release branch and post-deploy checks remain manual. |

## Submission freeze

[Local acceptance and owner gates](SUBMISSION.md) cover code `baefb52`. The six selected browser tests include live device color-scheme changes. The live original-intent run stopped at task 6 on HTTP 429. Neither production data nor deployments changed.
