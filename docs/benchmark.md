# Benchmark — baseline vs ExitPlan on a fixed snapshot

## Rules fixed before comparison
- **Scope:** one complete group (2–3 legs); wallet's existing YES/NO tokens only; every sell candidate redeems all pairs first; separate "no action" and "pairs only" candidates.
- **Baseline:** pairs + 0..1 sell. **ExitPlan:** baseline ∪ pairs + 2 sells on different legs.
- **Quantity rule** (`src/domain/search.ts`, `SEARCH_RULE`): 20-step (5%) grid per residual token; single-target quantity ±1 raw unit (only after verifying minOut is non-decreasing on the grid, with boundary verification); pairs = initial×initial + deficit-filling second sell ±1; no recursion; candidate cap 50,000 (never reached).
- **Selection** (`SELECTION_RULE`): feasible → smallest worst-outcome reduction of cash+payout → lower fee → fewer instructions → larger G_min → id.
- **Outputs:** two passes on the same frozen state S0: (a) the app's off-chain estimate with a 50 bps minOutput buffer; (b) **exact** per-sell outputs from simulating each candidate on the LiteSVM fork (minOut = exact). The verdict column uses (b). The "finished tx" column is the full transaction of the plan chosen by (a), as the app would build it.
- **Case split:** `dev-1` was used during development. `h1`–`h8` were written and committed (`50313e2`) **before their first run** and were not used for tuning.
- **Freeze evidence (honest note):** commit `50313e2` contains only the case files. The search/selection code used by the first held-out runs (21:22–21:23 JST) was first committed later in `056b632`; file modification times (21:10–21:12) indicate it was unchanged, but git alone cannot prove it. All held-out cases were therefore **re-run with committed code `e361a14`** (recorded as `gitCommit` in each `result.json`, `gitDirty: false`); verdicts were identical to the first runs. The table shows the latest re-runs: rule **v1.1** (dust sells < 0.01 token excluded, found on Devnet) at commit `65fb2ba`, verdicts again identical.

## Results (fork, latest run per case — `artifacts/runs/benchmark-summary.json`)

| case | type | baseline (exact) worst reduction | ExitPlan (exact) worst reduction | ExitPlan plan | feasible base/ExitPlan | verdict | finished tx: sim · CU · bytes · checks |
|---|---|---|---|---|---|---|---|
| dev-1 | development | 1.618 (G 9.000) | 1.275 (G 9.000) | s2:yes0x5262406+yes1x5370557 | 5/490 | value: smaller worst reduction | ok · 1,079,047 · 873 · pass |
| h1 | held-out | none | 1.774 (G 6.170) | s2:yes0x7944112+yes1x7944117 | 0/134 | feasibility: only ExitPlan | ok · 1,060,215 · 844 · pass |
| h2 | held-out | 1.174 (G 3.000) | 0.843 (G 3.129) | s2:yes0x3972055+yes1x3972058 | 38/873 | value: smaller worst reduction | ok · 1,059,988 · 844 · pass |
| h3 | held-out | 2.157 (G 5.000) | 2.157 (G 5.000) | s1:no1x7157134 | 8/28 | no difference | ok · 575,105 · 612 · pass |
| h4 | held-out | 0.000 (G 7.668) | 0.000 (G 7.668) | pairs | 1/1 | no difference | ok · 17,675 · 537 · pass |
| h5 | held-out | none | none | — | 0/0 | no plan (both) | — |
| h6 | held-out | 1.406 (G 5.000) | 0.000 (G 5.000) | s2:yes0x3790024+yes2x4315749 | 12/803 | value: smaller worst reduction | ok · 1,119,509 · 844 · pass |
| h7 | held-out | none | 1.358 (G 4.321) | s2:yes0x5253541+yes1x5679200 | 0/70 | feasibility: only ExitPlan | ok · 1,049,410 · 844 · pass |
| h8 | held-out | none | 0.000 (G 27.509) | s2:yes0x25757439+yes1x25757472 | 0/442 | feasibility: only ExitPlan | ok · 1,061,095 · 844 · pass |

Amounts in mUSDC (worst reduction = max over outcomes of the guaranteed drop in cash+payout; G = guaranteed cash).

## Reading the results
- ExitPlan was the only method meeting the limits in 3/8 held-out cases and preserved more value in 2/8; it never did worse (baseline ⊂ ExitPlan).
- No-difference cases are expected: when one token alone reaches the target within limits (h3), or pairs suffice (h4), a second sale adds nothing.
- Every finished transaction simulated successfully; decoded instructions matched the plan and simulated token deltas matched −D exactly with collateral ≥ G_min.

## Counter-examples and limits
- The synthetic fixture (`tests/domain.test.ts`) shows that dropping the cancel state would wrongly accept "sell 35 NO C" (cancel −14.42 vs limit 10).
- Cash-target boundaries are probed, but the interior of the feasible region and every loss-limit boundary are **not** exhaustively covered; the search reports "none in this candidate set", never "no solution exists".
- **Structural gap (found by independent review):** the two-sale candidates (grid × grid plus a one-sided deficit fill) have no joint balancing step, so the balanced optimum is usually missed. Synthetic example: the search picks 35 + 35 YES (worst reduction 14.42, G 20.58) while 34.0136 + 34.0136 is feasible with worst reduction 14.01 and G 20.00. This biases the comparison **against** ExitPlan (the single-sale inverse search is already optimal for one token), so the reported improvements are conservative; a balancing step is the next planned improvement and would be evaluated as a new, separately labelled rule version.
- Pools are 100 mUSDC per leg; positions were created by the test holder; results are not market-wide performance claims.
- Devnet execution is not part of this table (see `feasibility.md`).

## Reproduce
```bash
npm ci
npx tsx scripts/fork/gate.ts 8FzNhmEa8A5AtdQii4hUV8zyLJRLwJgejv62HrxZeBLt benchmarks/cases/h1.json
./benchmarks/run-all.sh && node scripts/bench-report.cjs
```
Fresh runs clone the **current** Devnet state, so numbers will differ from the recorded ones; recorded clones are in each run's `devnet-clone.json` (program bytes referenced by sha256 and cached locally, not committed).
