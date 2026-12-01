# Technical gate — feasibility of the atomic 2-sell plan

**Question:** can full pair redemption + up to two sells on different legs run as ONE atomic pm-AMM transaction, and does that beat the best single sell under the same snapshot, constraints and selection rule?

## Environments (kept separate)

| Evidence | Environment | Status |
|---|---|---|
| Fixed-snapshot comparison, CU/size, rollback, ATA cases | **Local fork**: LiteSVM 0.8.0 loaded with the real pm-AMM ProgramData bytes (sha256 `72db63de…0c09`) and cloned Devnet accounts of group `8FzNhmEa8A5AtdQii4hUV8zyLJRLwJgejv62HrxZeBLt` (and `4s2XecwC…7N76` for h6), Clock pinned to the clone's unix time | **Done** |
| Execution on Devnet with signature + meta check | Devnet, dedicated test wallets, test group `C6NqWF6UaCkKCuVgCZUdYFWPDq8oU2TF9NtD4JQVJNaA` (3 legs, 100 mUSDC each) | **Done** (see "Devnet execution" below) |

In the fork, the holder acquires positions through **real program swaps** (no fabricated outcome tokens). Only the holder's starting mUSDC balance is written directly into its token account (the mUSDC mint authority is not ours). Both methods are then evaluated on the same frozen state S0.

## Results (local fork)

Run directories: `artifacts/runs/<run-id>/` (`result.json`, `log.txt`, `devnet-clone.json`, `sim-*.log`).

1. **Fits in one transaction.** Full pair redemption + 2 sells (+ 2 compute-budget ixs): **1,049,126 – 1,119,674 CU** (limit 1,400,000) and **844 – 873 bytes** (limit 1,232). With 3 idempotent ATA creates (wallet holding only YES tokens): **1,106,669 CU, 938 bytes**. Sells cost ≈ 520–560k CU each, so a third sell would not fit; buys (≈600k CU) are not used.
2. **Atomic rollback.** Setting the 2nd sell's `minOutput` to its exact output + 1 makes the whole transaction fail; all token balances are unchanged; the SOL fee (6,400 lamports here) is still charged.
3. **Independence on S0 holds exactly.** Combined collateral gain = R + exact single-sell outputs (e.g. 9,020,572 = 9,020,572 raw), consistent with `redeem_pair` not touching reserves and sells on different markets.
4. **Off-chain estimate vs program.** Over 1,196 quantities (dev-1) the estimate differed from the program by median 5 and max 11 raw units (≤ 0.000011 mUSDC). The estimate is slightly high in ~60% of points, which the 50 bps `minOutput` buffer absorbs. Acceptance never relies on the estimate.
5. **Baseline vs ExitPlan** (exact outputs from the fork, identical candidates/rule; `benchmark.md`): in 8 held-out cases frozen before the first run, ExitPlan was the only feasible method in **3** (h1, h7, h8), had a smaller worst-outcome reduction in **2** (h2: 1.175 → 0.843; h6: 1.406 → 0.000 mUSDC), and matched the baseline in **3** (h3 single sell, h4 pairs only, h5 nothing feasible). The baseline is never better by construction (its candidates are a subset).

## Devnet execution (2026-12-01 22:28–22:30 JST)

Same pipeline as the app (`prepare()` → CU-tuned re-simulation of the exact message → independent verification → sign → persist intent → send → resolve → meta check), signed by the dedicated holder test key (`scripts/devnet/04-execute.ts`). Developer self-test, not user traction.

| Run | Plan | Guaranteed G_min | Received (from tx meta) | CU | Size | Signature |
|---|---|---|---|---|---|---|
| devnet-1 (`benchmarks/devnet/devnet-1.json`) | redeem 4.841456 Alpha pairs + sell 1.631132 NO Gamma | 6.000001 | 6.005832 | 592,539 | 833 B | [AJqAktGL…](https://solscan.io/tx/AJqAktGLw3GLNZJKvi9mwiaCetdu4FcaWb4FFxzE127bkutGjwtqQ7HXv1uAx64evtsejxY6aZ52ZqzmpegzCB8?cluster=devnet) |
| devnet-2 (h1 profile: target 6; A 5, B 5, C 0, cancel 1) | **sell 8.037595 YES Alpha + 8.038753 YES Beta in one tx** | 6.000000 | 6.030139 | 1,066,583 | 844 B | [sHLqxDQW…](https://solscan.io/tx/sHLqxDQWQiaW9WrzK4d98KkSSZ59KwyNDXiT2NpEKejRcQZ2U8ERp5Sbdj2Vask2QL8F8htGu2mXjszd5Ltycrm?cluster=devnet) |
| devnet-2 fail-test | same legs at 1/10 size; last sell minOut +1,000 mUSDC | — | finalized **failure** at instruction #3 (the 2nd sell) after #2 (1st sell) ran; **0 of 5** holder token balances changed; fee 6,400 lamports | — | — | [4LTcsXCX…](https://solscan.io/tx/4LTcsXCXPUH3BW3qT7bqE4zvBDVuXsWNYZBeBcKoe4VrzG6X5CN6jf9pFEQCDaJ5FCuwda3hJHn4ibmHWdnz3mBM?cluster=devnet) |

Guaranteed per-outcome change for devnet-2 (all within limits): Alpha wins −2.037595, Beta wins −2.038753, Gamma wins +6.000000, cancel +6.000000. Setup transactions (group creation and the holder's 4 position buys) are listed in `artifacts/runs/devnet-state.json`.

**Bug found on Devnet and fixed:** the first attempt ranked a plan containing a 1-raw-unit sell first; the program's fixed-point output rounded to 0 (`InsufficientOutput`) in the pre-sign simulation, so nothing was sent. Fix: quantity rule v1.1 excludes sells below 0.01 token for both methods, and `prepare()` now records a simulation failure and moves to the next-ranked candidate. All held-out fork cases were re-run under v1.1 (commit `65fb2ba`) with identical verdicts.

**Not captured:** the baseline at the exact devnet-2 snapshot (the search summary is recorded from this run onward); the fork comparison for the same h1 profile is in `benchmark.md`.

## Decision

**Adopt.** The core hypothesis holds on the fixed-snapshot fork: the 2-sell atomic transaction is within Solana limits and gives feasibility or value-preservation improvements over the best single sell in 5/8 held-out cases. On Devnet, a 2-sell atomic plan executed with its guarantee verified from transaction meta, and a deliberately failing 2nd sell rolled back the 1st.

## Limits of this evidence

- Fork state = a real Devnet group + positions created by the test holder's own trades in otherwise idle 100-mUSDC pools; it is not organic market data.
- Cases are small (≤ 40 mUSDC per trade) relative to the 100-mUSDC pools; results depend on pool depth, prices and the frozen quantity rule.
- The fork does not prove future Devnet success; markets can move between simulation and execution (the `minOutput`s then make the transaction fail as a whole).
- 64 executed-instruction cap (top level + CPIs): many ATA creates plus 3 redeems + 2 sells approach it; the pre-sign simulation rejects such transactions rather than sending them.

## If the hypothesis had failed
The fallback evaluated would have been **SeedPlan** (back-solve pm-AMM initial liquidity from budget, representative order size, acceptable average price and duration, checked against real quotes). Not started; not needed by the evidence above.
