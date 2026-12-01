# Technical gate — feasibility of the atomic 2-sell plan

**Question:** can full pair redemption + up to two sells on different legs run as ONE atomic pm-AMM transaction, and does that beat the best single sell under the same snapshot, constraints and selection rule?

## Environments (kept separate)

| Evidence | Environment | Status |
|---|---|---|
| Fixed-snapshot comparison, CU/size, rollback, ATA cases | **Local fork**: LiteSVM 0.8.0 loaded with the real pm-AMM ProgramData bytes (sha256 `72db63de…0c09`) and cloned Devnet accounts of group `8FzNhmEa8A5AtdQii4hUV8zyLJRLwJgejv62HrxZeBLt` (and `4s2XecwC…7N76` for h6), Clock pinned to the clone's unix time | **Done** |
| Execution on Devnet with signature + meta check | Devnet | **Blocked** — the dedicated test wallets have mUSDC (pm-AMM faucet) but **0 SOL**: Devnet RPC airdrop returns HTTP 410 and faucet.solana.com asks AI agents not to use it. A human must request Devnet SOL for `2CHjDqaBqUr6BhdAq3wjCTsU4scFWZApKXMppV5DjGBM`. |

In the fork, the holder acquires positions through **real program swaps** (no fabricated outcome tokens). Only the holder's starting mUSDC balance is written directly into its token account (the mUSDC mint authority is not ours). Both methods are then evaluated on the same frozen state S0.

## Results (local fork)

Run directories: `artifacts/runs/<run-id>/` (`result.json`, `log.txt`, `devnet-clone.json`, `sim-*.log`).

1. **Fits in one transaction.** Full pair redemption + 2 sells (+ 2 compute-budget ixs): **1,049,126 – 1,119,674 CU** (limit 1,400,000) and **844 – 873 bytes** (limit 1,232). With 3 idempotent ATA creates (wallet holding only YES tokens): **1,106,669 CU, 938 bytes**. Sells cost ≈ 520–560k CU each, so a third sell would not fit; buys (≈600k CU) are not used.
2. **Atomic rollback.** Setting the 2nd sell's `minOutput` to its exact output + 1 makes the whole transaction fail; all token balances are unchanged; the SOL fee (6,400 lamports here) is still charged.
3. **Independence on S0 holds exactly.** Combined collateral gain = R + exact single-sell outputs (e.g. 9,020,572 = 9,020,572 raw), consistent with `redeem_pair` not touching reserves and sells on different markets.
4. **Off-chain estimate vs program.** Over 1,196 quantities (dev-1) the estimate differed from the program by median 5 and max 11 raw units (≤ 0.000011 mUSDC). The estimate is slightly high in ~60% of points, which the 50 bps `minOutput` buffer absorbs. Acceptance never relies on the estimate.
5. **Baseline vs ExitPlan** (exact outputs from the fork, identical candidates/rule; `benchmark.md`): in 8 held-out cases frozen before the first run, ExitPlan was the only feasible method in **3** (h1, h7, h8), had a smaller worst-outcome reduction in **2** (h2: 1.175 → 0.843; h6: 1.406 → 0.000 mUSDC), and matched the baseline in **3** (h3 single sell, h4 pairs only, h5 nothing feasible). The baseline is never better by construction (its candidates are a subset).

## Decision

**Adopt.** The core hypothesis holds on the fixed-snapshot fork: the 2-sell atomic transaction is within Solana limits and gives feasibility or value-preservation improvements over the best single sell in 5/8 held-out cases. The remaining gate item is **Devnet execution with meta verification**, blocked only by Devnet SOL.

## Limits of this evidence

- Fork state = a real Devnet group + positions created by the test holder's own trades in otherwise idle 100-mUSDC pools; it is not organic market data.
- Cases are small (≤ 40 mUSDC per trade) relative to the 100-mUSDC pools; results depend on pool depth, prices and the frozen quantity rule.
- The fork does not prove future Devnet success; markets can move between simulation and execution (the `minOutput`s then make the transaction fail as a whole).
- 64 executed-instruction cap (top level + CPIs): many ATA creates plus 3 redeems + 2 sells approach it; the pre-sign simulation rejects such transactions rather than sending them.

## If the hypothesis had failed
The fallback evaluated would have been **SeedPlan** (back-solve pm-AMM initial liquidity from budget, representative order size, acceptable average price and duration, checked against real quotes). Not started; not needed by the evidence above.
