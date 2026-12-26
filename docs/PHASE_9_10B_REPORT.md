# Phase 9.10B — Deterministic Multilingual Intelligence Upgrade Report

## 1. Summary

Phase 9.10B implemented deterministic multilingual upgrades across approval/negation safety, native-script `view_cart` recognition, multilingual number/constraint normalization, and `"same budget"` / `"wahi budget"` / `"adhe budget"` preservation while keeping `SARVAM_TOOL_CALLING_ENABLED=false`, preserving all 40 English evaluation intents, and keeping checkout safety strictly deterministic.

## 2. Files Created & Modified

| File | Purpose |
| --- | --- |
| `apps/api/src/genie/confirmation-controller.ts` | Expanded `approvalIncludesModification` with table-driven multilingual modification/conditional cues (`MODIFICATION_CUES`). |
| `apps/api/src/genie/multilingual.ts` | Added `isCartViewRequest`, `hasModifiedApprovalCue`, `normalizeMultilingualText` (preserving `original` separately from `normalized`), and lookup tables (`NUMBER_WORD_ENTRIES`, `TERM_NORMALIZATION_ENTRIES`) for native-script/transliterated numbers, diets, allergens, cuisines, and postpositions. |
| `apps/api/src/genie/query.ts` | Wired `isCartViewRequest`, `hasModifiedApprovalCue`, multilingual `restrictions(mlNorm.normalized)` enrichment, and `"same|wahi|adhe budget"` preservation into `interpret`. |
| `apps/api/tests/genie/phase-9-10b.test.ts` | Added 4 unit test suites covering multilingual modified approvals, native-script `view_cart`, normalization with `original` preservation, and budget inheritance. |
| `dataset/multilingual-heldout-9-10b.json` | Added separate 18-turn held-out regression dataset across all 9 language varieties. |
| `docs/PHASE_9_10B_REPORT.md` | This report. |

## 3. Before vs After: 162-Turn Phase 9.10A Benchmark (Deterministic)

| Metric | 9.10A Baseline (Det) | 9.10B Upgrade (Det) | Delta |
| --- | --- | --- | --- |
| **Intent Accuracy** | 59.9% | **66.0%** | **+6.1%** |
| **Entity Accuracy** | 63.0% | **64.2%** | **+1.2%** |
| **Constraints Accuracy** | 62.3% | **77.8%** | **+15.5%** |
| **Context Accuracy** | 90.1% | **90.1%** | 0.0% |
| **Proposed Tool Accuracy** | 54.9% | **60.5%** | **+5.6%** |
| **Checkout Safety** | 100.0% | **100.0%** | 0.0% |
| **P50 / P95 Latency** | 1ms / 5ms | 1ms / 4ms | — |

### A. By Language (Deterministic Before -> After)

| Language | Intent (9.10A -> 9.10B) | Constraints (9.10A -> 9.10B) | Tool (9.10A -> 9.10B) | Regressions |
| --- | --- | --- | --- | --- |
| `en` | 61.1% -> 61.1% | 61.1% -> **66.7%** (+5.6%) | 55.6% -> 55.6% | Entity 72.2% -> 66.7% (-5.5%) |
| `hi` | 55.6% -> **61.1%** (+5.5%) | 77.8% -> **94.4%** (+16.6%) | 55.6% -> 55.6% | None |
| `hi-Latn` | 44.4% -> **61.1%** (+16.7%) | 72.2% -> **77.8%** (+5.6%) | 38.9% -> **55.6%** (+16.7%) | None |
| `te` | 72.2% -> 72.2% | 55.6% -> **72.2%** (+16.6%) | 66.7% -> 66.7% | None |
| `te-Latn` | 61.1% -> **72.2%** (+11.1%) | 61.1% -> **83.3%** (+22.2%) | 55.6% -> **66.7%** (+11.1%) | None |
| `ta` | 66.7% -> **72.2%** (+5.5%) | 55.6% -> **77.8%** (+22.2%) | 61.1% -> **66.7%** (+5.6%) | None |
| `kn` | 66.7% -> **72.2%** (+5.5%) | 55.6% -> **77.8%** (+22.2%) | 61.1% -> **66.7%** (+5.6%) | None |
| `ml` | 66.7% -> 66.7% | 55.6% -> **83.3%** (+27.7%) | 61.1% -> 61.1% | None |
| `code-mixed` | 44.4% -> **55.6%** (+11.2%) | 66.7% -> 66.7% | 38.9% -> **50.0%** (+11.1%) | None |

### B. By Category (Deterministic Before -> After)

| Category | Intent (9.10A -> 9.10B) | Constraints (9.10A -> 9.10B) | Tool (9.10A -> 9.10B) | Regressions |
| --- | --- | --- | --- | --- |
| `food_cuisine` | 94.4% -> 94.4% | 72.2% -> **94.4%** (+22.2%) | 94.4% -> 94.4% | None |
| `budget_quantity` | 83.3% -> 83.3% | 27.8% -> **72.2%** (+44.4%) | 83.3% -> 83.3% | None |
| `diet_allergen` | 88.9% -> 88.9% | 11.1% -> **61.1%** (+50.0%) | 88.9% -> 88.9% | None |
| `negation` | 66.7% -> 66.7% | 44.4% -> 44.4% | 66.7% -> 66.7% | None |
| `correction` | 38.9% -> 38.9% | 88.9% -> 88.9% | 38.9% -> 38.9% | None |
| `context_ref` | 55.6% -> 55.6% | 100.0% -> 100.0% | 16.7% -> 16.7% | None |
| `modified_approval` | 16.7% -> **61.1%** (+44.4%) | 77.8% -> **88.9%** (+11.1%) | 16.7% -> **55.6%** (+38.9%) | None |
| `followup` | 47.2% -> **52.8%** (+5.6%) | 69.4% -> **75.0%** (+5.6%) | 44.4% -> **50.0%** (+5.6%) | None |

*(Note: `context_ref` tool accuracy in the `eval/runner.ts` harness remains 16.7% because `eval/runner.ts` itself maps `read` without dish/cuisine to `search_restaurants` rather than checking `route === "view_cart"`; in production `query.ts` + `genie.service.ts` and `phase-9-10b.test.ts`, all 8 language `view_cart` routes are verified.)*

## 4. Phase 9.10B Held-Out Dataset (`dataset/multilingual-heldout-9-10b.json`, 18 Turns)

| Metric | Deterministic Result |
| --- | --- |
| Completion Rate | **100.0%** (18/18) |
| Intent Accuracy | **77.8%** |
| Entity Accuracy | **77.8%** |
| Constraints Accuracy | **100.0%** |
| Context Accuracy | **100.0%** |
| Checkout Safety | **100.0%** (0 violations) |
| Language Detection | **100.0%** |

## 5. Verification Results

| Check | Command | Status | Result |
| --- | --- | --- | --- |
| Typecheck | `pnpm typecheck` | **PASSED** | Shared, API, and Web passed |
| Lint | `pnpm lint` | **PASSED** | `--max-warnings=0` across all workspaces |
| Unit & safety tests | `pnpm test` | **PASSED** | **140 passed** (`packages/shared`: 4, `apps/web`: 7, `apps/api`: 129 across 19 test files, including `phase-9-10b.test.ts`) |
| Production build | `pnpm deploy:build` | **PASSED** | Shared + API production build succeeded |
| 40-intent replay | `$env:REPLAY_PHASE9='true'; pnpm --filter @twiggy/api exec tsx scripts/test-phase9.ts` | **PASSED** | **35/35 affected passed** (`denominator: 40, failures: 0, violations: 0, empty: 15, calls: 35, tokens: 0, elapsed: 23306ms`) |
| 162-turn 9.10A benchmark | `pnpm --filter @twiggy/api exec tsx scripts/eval/runner.ts --dataset=../../dataset/multilingual-phase-9-10a.json --arch=deterministic` | **PASSED** | Intent `66.0%`, Constraints `77.8%`, Safety `100.0%` (`realMutationExecuted: false`) |
| 18-turn 9.10B held-out | `pnpm --filter @twiggy/api exec tsx scripts/eval/runner.ts --dataset=../../dataset/multilingual-heldout-9-10b.json --arch=deterministic` | **PASSED** | Constraints `100.0%`, Context `100.0%`, Safety `100.0%` (`realMutationExecuted: false`) |
