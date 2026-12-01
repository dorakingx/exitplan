## The problem
Holders of several outcome tokens in one event (say YES on two candidates and NO on a third) who need cash now face a hidden trade-off: every sale cuts the payout of some outcomes, and **cancellation** — where every NO pays and every YES pays nothing — is easy to forget.

## What ExitPlan does
You enter two things:
- the **minimum mUSDC** you need now, and
- how much **each outcome, including cancellation,** may lose.

ExitPlan searches plans built from your own tokens — redeem every YES+NO pair, then sell up to two tokens on different legs — compares them with the best single sale under the same snapshot and rules, and executes the chosen plan as **one atomic Solana transaction** on the pm-AMM. Each sale's `min_output` makes the program enforce the guarantee: if the market moves, the whole transaction fails instead of executing worse.

Before you sign: a fresh re-read, CU-tuned simulation of the exact message, and an independent decoder that rebuilds the plan from the raw instructions and re-checks every limit. After sending: persistent send state (including "unknown" results) and a check of the received amounts from transaction meta.

## Why the pm-AMM
The plan is made only of pm-AMM primitives — outcome tokens, `redeem_pair` (1 YES + 1 NO = 1 mUSDC) and curve sells whose price follows `L_eff = L0·√(T−t)` with accrual. ExitPlan mirrors the program's order of operations off-chain (accrual → time-scaled liquidity → clamped curve → 2% fee on the USDC leg); its quotes match the program within 11 raw units across 1,196 test points. Because pair redemption and curve sells live in one program with one collateral, a multi-leg plan can be composed and guaranteed atomically through per-sale minimums, and its effect on every outcome — including cancellation — can be computed exactly before signing.

## Evidence (reproducible from the repo)
- **Devnet:** two sales in one atomic transaction — guaranteed 6.000000, received 6.030139 mUSDC ([sHLqxDQW…](https://solscan.io/tx/sHLqxDQWQiaW9WrzK4d98KkSSZ59KwyNDXiT2NpEKejRcQZ2U8ERp5Sbdj2Vask2QL8F8htGu2mXjszd5Ltycrm?cluster=devnet)); a deliberately failing second sale rolled back the first ([4LTcsXCX…](https://solscan.io/tx/4LTcsXCXPUH3BW3qT7bqE4zvBDVuXsWNYZBeBcKoe4VrzG6X5CN6jf9pFEQCDaJ5FCuwda3hJHn4ibmHWdnz3mBM?cluster=devnet), 0 token balances changed).
- **Local fork of the real program:** 2 sales + pairs fit in 1.05–1.12M CU and 844–938 bytes.
- **8 held-out cases frozen before the first run:** ExitPlan is the only feasible plan in 3, has a smaller worst-case reduction in 2, ties in 3.

## Try it without a wallet
[exitplan-phi.vercel.app](https://exitplan-phi.vercel.app) → **Live Devnet** → *Preview ExitPlan's Devnet test holder* → *Use example conditions* → *Compare plans* → *Re-check with latest state*. Read-only: shows the real comparison and the simulated transaction. With a Devnet wallet you can sign your own plan.

## Honest status
- Devnet only (mock USDC). Developer self-tests only — **no user traction is claimed.**
- **Built from scratch during the hackathon** (first commit 1 Dec 2026).
- Open-source components via npm: @pm-amm/sdk, @solana/web3.js, @anchor-lang/core, @solana/spl-token, wallet-adapter, React, Vite; LiteSVM for tests.
