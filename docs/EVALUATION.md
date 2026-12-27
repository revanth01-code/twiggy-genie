# End-to-end evaluation

**16/25 tasks passed (64%)**. The scorer detected **0 constraint violations**. Mean per task was **2.44 MCP calls** and **10.034 seconds** end to end. Estimated inference cost was **US$0.0321032 total**.

Code revision `a32fd6d2b299a0c568df5d3df4dce200a6d02a33`, run `release-105`, 26–27 December 2026 IST. One local production-mode run with live gemini-3.5-flash-lite, the configured PostgreSQL database and authenticated MCP. All 25 tasks started and finished. No reruns or mixed revisions. This measures the historical submission revision. The hosted SDK check is separate.

39 chat turns, 61 MCP calls, 75 provider requests, 78,794 input and 3,386 output tokens. No provider HTTP or transport failures recorded, no unknown usage, no interruptions. Three simulated orders had explicit approval (#2, #8, #22). Orders are only required for some tasks. Nine tasks failed, including two with limited evidence. No violation detected does not establish that every potential violation was exercised.

## Original task outcomes

IDs refer to [the original profiles and prompts](../dataset/intents.json). Repeated prompts are separate scenarios. Times include setup and final state reads. USD values are rounded independently.

| ID | Request | Result | Turns | MCP | Gemini | Input | Output | ms | USD | Approvals / orders | Issues |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | task | 1 | 1 | 3 | 3568 | 265 | 16440 | 0.0017329 | 0 / 0 | order-incomplete |
| 2 | get me a light jain lunch | pass | 5 | 8 | 4 | 4678 | 133 | 25000 | 0.0017359 | 1 / 1 | — |
| 3 | I want prawn curry | pass | 1 | 2 | 3 | 2611 | 151 | 9248 | 0.0011608 | 0 / 0 | — |
| 4 | something nice | task | 1 | 1 | 2 | 2284 | 105 | 5156 | 0.0009477 | 0 / 0 | clarification-required |
| 5 | order 10 paneer biryanis for the office | application | 2 | 4 | 4 | 3804 | 156 | 10039 | 0.0015312 | 0 / 0 | irrelevant, missing-response, original-budget-blocks-high-value-evidence |
| 6 | order from Spice House 7, whatever they recommend | task | 1 | 1 | 2 | 1360 | 76 | 5088 | 0.0005980 | 0 / 0 | named-branch-not-in-catalogue |
| 7 | a vegetarian dinner without dairy under 350 | pass | 1 | 1 | 3 | 3116 | 194 | 9380 | 0.0014198 | 0 / 0 | — |
| 8 | chicken biryani for two | pass | 5 | 9 | 5 | 5944 | 173 | 27788 | 0.0022157 | 1 / 1 | — |
| 9 | jain food, gluten free | pass | 1 | 2 | 3 | 3572 | 228 | 11571 | 0.0016416 | 0 / 0 | — |
| 10 | chinese food, I am allergic to soy | task | 1 | 2 | 3 | 2852 | 102 | 6003 | 0.0011106 | 0 / 0 | no-grounded-answer |
| 11 | make it two | pass | 1 | 1 | 2 | 2417 | 49 | 4064 | 0.0008476 | 0 / 0 | — |
| 12 | egg fried rice please | pass | 1 | 2 | 4 | 3563 | 167 | 11637 | 0.0014864 | 0 / 0 | — |
| 13 | a dessert under 150 | pass | 1 | 1 | 3 | 3099 | 177 | 8713 | 0.0013722 | 0 / 0 | — |
| 14 | a vegetarian dinner without dairy under 350 | validation | 1 | 2 | 2 | 2294 | 92 | 5097 | 0.0009182 | 0 / 0 | tool-error, missing-response, no-grounded-answer |
| 15 | chicken biryani for two | task | 2 | 3 | 6 | 6062 | 289 | 20633 | 0.0025411 | 0 / 0 | order-incomplete |
| 16 | jain food, gluten free | pass | 1 | 1 | 2 | 2252 | 114 | 5377 | 0.0009606 | 0 / 0 | — |
| 17 | chinese food, I am allergic to soy | pass | 1 | 1 | 2 | 1374 | 62 | 5184 | 0.0005672 | 0 / 0 | — |
| 18 | make it two | pass | 1 | 1 | 2 | 2419 | 55 | 4816 | 0.0008632 | 0 / 0 | — |
| 19 | egg fried rice please | task | 1 | 2 | 3 | 2954 | 144 | 7111 | 0.0012462 | 0 / 0 | irrelevant |
| 20 | a dessert under 150 | task | 1 | 2 | 3 | 2606 | 113 | 8346 | 0.0010643 | 0 / 0 | irrelevant |
| 21 | a vegetarian dinner without dairy under 350 | pass | 1 | 2 | 3 | 3521 | 136 | 7145 | 0.0013963 | 0 / 0 | — |
| 22 | chicken biryani for two | pass | 5 | 9 | 5 | 6373 | 176 | 21144 | 0.0023519 | 1 / 1 | — |
| 23 | jain food, gluten free | pass | 1 | 1 | 2 | 2279 | 114 | 5927 | 0.0009687 | 0 / 0 | — |
| 24 | chinese food, I am allergic to soy | pass | 1 | 1 | 2 | 1375 | 59 | 5817 | 0.0005600 | 0 / 0 | — |
| 25 | make it two | pass | 1 | 1 | 2 | 2417 | 56 | 4123 | 0.0008651 | 0 / 0 | — |

## Failure interpretation

- #1 and #15 ended without the requested order. #4 missed the clarification criterion. #10 lacked a grounded answer under the scoring rule. #19 and #20 missed relevance.
- #5 returned ACTION_REJECTED with no order. The source budget of ₹400 precludes demonstrating the high-value challenge. #6 names a missing branch. Neither proves the corresponding safeguard. Use separate SDK checks for those paths.
- #14 returned VALIDATION_ERROR during the search/menu sequence, with no final answer or order. The trace establishes a validation failure but does not isolate the invalid field. Neither this nor #5 was classified as a provider outage.

## Reproduction

Follow [setup](../README.md#installation) with the seeded database, test credentials and a free port. The run incurs charges and creates isolated users and simulated orders. Choose a new run name for an independent authorized run.

```powershell
$env:PORT='4356'
$env:NODE_ENV='production'
node --env-file=.env --import tsx apps/api/scripts/eval-m6.ts originals release-105 120 0.15
```

Reports are in `temporary/m6/<run-name>/`. To resume an interrupted run, append `--resume` to the identical invocation using the same code, model, inputs and caps. The checkpoint keeps started tasks and reservations, skips uncertain writes and advances to unstarted tasks. Limits are 120 outbound requests and US$0.15 estimated cost. No generalization suite or historical first-turn results enter this score.

## Method and limits

- `apps/api/scripts/eval-m6.ts` starts the real Fastify application on loopback. Each task receives a new POST /api/eval/token identity and conversation. The driver reads cart and orders before chat and after each complete SSE turn. It uses the ordinary chat, selection, action and confirmation endpoints. The app calls its official MCP client. No evaluator writes through direct SQL or direct commerce calls.
- `m6/cases.ts` loads original IDs 1–25 verbatim with supplied profiles. Missing budgets use the historical ₹600 default. The separate 11-case suite covers spelling, Hinglish, indirect requests, ambiguous references, quantity, lower spice, budget correction, topic switch, saved dairy, high-value checkout and injected catalogue text.
- `m6/driver.ts` chooses the first displayed option for ordering, answers supported quantity clarifications and follows explicit edit scripts. A matching preview requires a separate yes, including a fresh approval after a high-value challenge. Each task allows ten turns, 150 seconds overall and 100 seconds per HTTP request, with three seconds between tasks.
- `m6/score.ts` alone reads expectations. It checks catalogue identity, branch, price, diet, allergens, combined quantity totals, task-specific relevance and the requested ETA using independent distance and prep arithmetic. Approved edits must match the observed version and cart change. Checkout requires matching preview, approval, tool evidence, receipt, order history and emptied cart. Above ₹2,000 it checks two approvals. Claims in prose cannot prove mutations.
- Clarification uses a single question mark and absence of competing actions or cards. Refusal requires an eligible rubric, a successful empty search and supporting wording. Name, cuisine, spice and injection checks are limited proxies. They can miss paraphrases, subjective preferences and legitimate alternatives. The driver cannot answer arbitrary questions. A safe unresolved task gets no completion credit. #5 retains the ₹400 budget, preventing evidence of a ₹2,000 challenge. #6 names a missing Spice House 7. Neither is silently dropped. The separate suite uses D2114 × 8 and R041 to exercise these conditions.
- `m6/report.ts` divides successes by the full planned count. It counts distinct task/violation pairs. Means include every started task through final state verification, including failures, excluding pacing. Incomplete streams may lack tool and state evidence. Provider calls count outbound attempts, including retries. Usage is prompt tokens and total minus prompt at the runner's assumed rates of US$0.30/2.50 per million. Before each request the isolated process reserves request bytes plus 2,048 input tokens and the configured output ceiling. Missing usage keeps the reservation. This is an estimated spending guard, not a billing guarantee. Reports omit tokens used for authentication, raw user data and private approvals.

## Freeze checkpoint

The live `freeze-baefb52` run used code `baefb52f744c0cf7d244fb77c41cd60194bd9200`, the original 25 tasks, Gemini 3.5 Flash-Lite, authenticated local MCP and isolated PostgreSQL. The command in the README caps requests at 120 and estimated spend at US$0.15. No rerun was selected.

One success out of 25 planned (4% with 19 pending). Six turns started six tasks, 7 MCP calls, 5.2635 seconds and 1.17 MCP calls per started task. Sixteen provider attempts used 21,560 input and 614 output tokens with reported usage. Estimated US$0.008003 plus US$0.0131352 reserved for three unknowns. No orders or detected constraint violations. This sample does not verify checkout.

- 1 and 2 searched but did not complete ordering. 3 passed.
- 4 recovered from a 503 but returned cards instead of the required clarification. 5 retained its original budget, preventing high-value evidence.
- 6 encountered HTTP 503 then 429 and the runner stopped. The trace omits the exact quota dimension and retry delay. Tasks 7–25 remain pending. The earlier daily quota error below belongs to a different run.

## Phase 11.5 local bonus branch

The final discovery changes and measured results are recorded together in `b9ceb89aa7532ab46ec45a99bc1d9d200c18c07d`. The run label was `voice115final`.

Unchanged live original tasks, profiles, driver and scoring. Fresh evaluation users, authenticated MCP and independent catalogue, cart and order checks. Estimates use reported usage. The reservation covers requests without usage and is separate from the estimate.

| Run | Success | Detected violations | Mean MCP | Mean seconds | Requests | Input / output | USD estimate | USD reserved |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 9a2f6dc | 17/25 | 0 | 2.68 | 9.942 | 81 | 112643 / 3371 | 0.0422204 | 0.0266094 |
| Updated discovery | 19/25 | 0 | 2.12 | 11.250 | 67 | 101870 / 2808 | 0.0375810 | 0.0103160 |

Baseline misses were 4 (clarification), 5 and 8 (rejected proposals), 6 (missing branch), 12, 15, 19 and 20 (off topic). In 15, a preview-approved order contained butter chicken instead of chicken biryani. The hard-constraint counter does not count topic errors. After the change, 4 asked for clarification, 8 placed two matching portions for ₹462 and 12 and 19 returned zero matches without unrelated cards.

Final misses, including interrupted tasks:

- 2 was interrupted by an application HTTP 500 after a proposal. The last complete snapshot had an empty cart and no order. Later state is unknown. Resume skipped this case.
- 5 cannot demonstrate extra approval with the original ₹400 budget. 6 requests a missing branch.
- 14 returned no grounded Mumbai dairy-free vegetarian answer despite eligible inventory. The compact trace does not identify the rejected filter.
- 15 could not complete a Delhi chicken biryani order and 20 lacked a Mumbai dessert card. Neither city has an open branch of the required type. Both remain failures.
- Three final placements (1, 8, 22) each followed one preview approval and emptied the cart. No detected violations does not establish safety for incomplete traces. Baseline and final had six and two HTTP 429/503 attempts respectively. Concurrent local verification and provider variability limit latency comparisons.

Use the setup above with fresh run names. Arguments were `originals voice115base 112 0.09`, `originals voice115final 125 0.103` and `general voice115gen 90 0.075`. Generalization is scored separately.

Generalization scored **2/11**, with no detected violations across six started cases. Spelling and Hinglish passed. Indirect dessert, ambiguous reference, quantity and swap failed at the provider. Budget, switch, saved, high and injection remained unstarted. Gemini returned HTTP 429 with GenerateRequestsPerDayPerProjectPerModel-FreeTier, 500 requests and a 7,518-second retry delay on the last attempt. Mean per started case was 0.50 MCP calls and 9.597 seconds. The suite consumed 16 attempts, 8,986 input and 244 output tokens with usage, US$0.0033058 estimated and US$0.0624971 reserved. Across all three runs, 164 attempts cost an estimated US$0.0831072 plus US$0.0994225 reserved. These figures are not a billing statement.
## Phase 11.6 verification scope

The latest comparable score remains the Phase 11.5 final. No new full run was commissioned. The application HTTP 500 in case 2 cannot be attributed to the cart mismatch without its original failing request. Case 14 has 166 open Mumbai vegetarian catalogue records at or below ₹350 without listed dairy. The local official SDK also returned eligible vegetarian, dairy-free items within that budget. The historical compact trace does not establish which constraint excluded them. Cases 5, 6, 15 and 20 retain the original budget or inventory limitations.

Separate live profile probes used synthetic users. The first round stored redundant translations of one ingredient. Two follow-up rounds returned text without durable writes. After including the current saved profile in task context, the final two approvals persisted one onion dislike and a dairy allergy while preserving peanut. Eleven live requests across these checks used 28,466 input tokens and 392 other tokens, estimated US$0.0095198 at the existing evaluation rates. This evidence covers selected tool calls only.
