# ExitPlan (Devnet)

**Cash out of a multi-outcome prediction position without guessing which outcome you are giving up.**

You hold several YES/NO tokens in one pm-AMM event group. You say:

- **Cash to receive now** — the minimum mUSDC this transaction must give you, and
- **Maximum reduction by outcome** — how much your *cash + final payout* may drop if leg A wins, leg B wins, … or the group is **cancelled** (every NO pays).

ExitPlan searches plans built from your existing tokens — redeem every YES+NO pair, then sell up to two outcome tokens on different legs — compares them with the best **single** sale under the same snapshot and rules, and executes the chosen plan as **one atomic Solana transaction** on the [pm-AMM](https://github.com/sparkfun-labs/pm-amm) program, with simulation and an independent check before you sign.

> Devnet only. mUSDC is mock USDC with no value. No forecasts, no auto-trading.

**Demo video (2:59, AI-voice narration, English captions):** https://youtu.be/bqCHjFk_FC4

**Live demo:** https://exitplan-phi.vercel.app — no wallet needed: open *Live Devnet* → *Preview ExitPlan's Devnet test holder* → *Use example conditions* → *Compare plans* → *Re-check with latest state* to see the real comparison and the simulated transaction (read-only; signing needs the owner's wallet).

## Why two sales in one transaction
Selling one token to raise cash cuts the payout of every outcome where that token pays. Spreading the sale over two legs can keep every outcome (including cancellation) inside your limits when no single sale can. Pair redemption (1 YES + 1 NO = 1 mUSDC) is value-neutral and is never shown as profit.

Synthetic explainer (fixed prices, 2% fee, no price impact — `src/fixtures/synthetic.ts`): holding YES A 100, YES B 100, NO C 100, needing 20 mUSDC with limits A 20 / B 20 / C 0 / cancel 10:
- sell 35 NO C → 20.58 mUSDC but cancel drops 14.42 > 10 → **rejected**
- sell 35 YES A + 35 YES B → 20.58 mUSDC, outcomes 185.58 / 185.58 / 20.58 / 120.58 → **accepted**
- every single-token sale sized to reach 20 also fails (tested).

## What has been verified
| Claim | Evidence | Status |
|---|---|---|
| Pairs + 2 sells fit one tx | Local fork of the real program: 1.05–1.12M CU (cap 1.4M), 844–873 bytes (cap 1,232); with 3 ATA creates 1.11M CU / 938 bytes | ✅ fork |
| Atomicity | 2nd sell forced to fail → whole tx reverts, tokens unchanged, SOL fee charged | ✅ fork |
| Better than the best single sale | 8 held-out cases frozen before running: only-ExitPlan feasible in 3, smaller worst reduction in 2, equal in 3 (`docs/benchmark.md`) | ✅ fork |
| Off-chain estimate accuracy | max 11 raw units (0.000011 mUSDC) vs program over 1,196 points | ✅ fork |
| Devnet execution + meta check | 2-sell atomic tx [sHLqxDQW…](https://solscan.io/tx/sHLqxDQWQiaW9WrzK4d98KkSSZ59KwyNDXiT2NpEKejRcQZ2U8ERp5Sbdj2Vask2QL8F8htGu2mXjszd5Ltycrm?cluster=devnet): guaranteed 6.000000, received 6.030139 mUSDC; failing 2nd sell [4LTcsXCX…](https://solscan.io/tx/4LTcsXCXPUH3BW3qT7bqE4zvBDVuXsWNYZBeBcKoe4VrzG6X5CN6jf9pFEQCDaJ5FCuwda3hJHn4ibmHWdnz3mBM?cluster=devnet) rolled back the 1st (0 token balances changed) | ✅ Devnet (test wallet) |
| User demand / traction | none measured; only developer self-tests | ❌ not claimed |

## Run it
Requires Node ≥ 22.
```bash
npm ci
npm test            # domain, verifier and send-state tests
npm run build && npm run preview   # http://localhost:4173
```
- **Synthetic example** works without a wallet and cannot sign anything.
- **Live Devnet, no wallet**: *Preview* any Devnet address read-only — holdings, comparison and the exact simulated transaction; the sign button is replaced by a notice.
- **Live Devnet**: connect a Wallet Standard wallet (Phantom/Solflare/Backpack) set to Devnet, paste a pm-AMM group address, load, enter conditions, *Compare plans*, *Re-check with latest state*, sign.
  Default group: the ExitPlan test group `C6NqWF6UaCkKCuVgCZUdYFWPDq8oU2TF9NtD4JQVJNaA` (override with `VITE_DEFAULT_GROUP=<group pubkey> npm run build`). Real browser-wallet signing has not been exercised yet; Devnet runs so far used the headless pipeline with a test key.

## Reproduce the technical gate (no SOL needed)
```bash
npx tsx scripts/fork/gate.ts 8FzNhmEa8A5AtdQii4hUV8zyLJRLwJgejv62HrxZeBLt benchmarks/cases/h1.json
./benchmarks/run-all.sh && node scripts/bench-report.cjs
```
The fork clones the current Devnet group + the real pm-AMM program bytes into LiteSVM; numbers change with Devnet state. Recorded runs: `artifacts/runs/`.

## Devnet test setup
```bash
npm run devnet:funder   # shared funder wallet address (one-time manual top-up at https://faucet.solana.com)
npm run devnet:run      # everything else: test wallets, mUSDC, SOL distribution, test group, positions, execution
```
The RPC airdrop is closed on Devnet and the web faucet asks AI agents not to use it, so a human funds the shared funder once; scripts distribute from it (caps: 0.5 SOL per transfer, 3 SOL per 24 h, Devnet genesis enforced). See `scripts/devnet/README.md`.

## Safety boundaries
- Send boundary checks the RPC genesis hash (Devnet `EtWTRABZ…rkZBG`; mainnet refused even though the program id is the same), program id, mUSDC mint, fee payer and wallet.
- Every instruction of the compiled message is decoded independently of the builder and re-checked against the plan and the outcome limits; simulated token deltas must match.
- `minOutput` applies to the post-fee amount (verified in `swap.rs`); creator fee rebates are never counted in the minimum.
- SOL fees, priority fee and token-account rent are shown separately from mUSDC and are charged even if the transaction fails.
- Unknown send results are never re-signed; reloads/tabs resume the same signature; a cross-tab lock blocks a second signature while one is open.
- Guarantees cover this transaction's difference only — not future wallet balances, other apps, settlement timing, resolver decisions or program upgrades.

## Scope (MVP)
One complete, unresolved 2–3-leg group; tokens already in the wallet; pair redemption + up to 2 sells on different legs. Not included: LP withdrawal, reinvestment, cross-event plans, YES↔NO conversion, other protocols, resolved-market claims, new on-chain programs.

## Docs
`docs/feasibility.md` · `docs/benchmark.md` · `docs/architecture.md` · `docs/sources.md` · `docs/hackathon-rules.md` · `docs/submission-draft.md` · `docs/demo-script.md`

## Licence
MIT
