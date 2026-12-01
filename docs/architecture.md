# Architecture

```
src/domain/   pure, bigint-only accounting (unit-tested)
  units.ts        decimal parsing/formatting without floats
  payoff.ts       outcome states (win:i … cancel) and payouts
  plan.ts         difference constraint + fixed selection rule
  quote.ts        quoter interface, fee, fixed-price fixture quoter
  pmamm-quote.ts  off-chain pm-AMM sell estimate (accrual → L_eff → curve → fee → solvency)
  search.ts       frozen quantity rule, baseline vs ExitPlan
src/chain/    Solana boundary
  config.ts       Devnet allow-list (genesis, program, mint, DAO), caps
  snapshot.ts     batched, validated group+wallet read
  builder.ts      client.ix.* composition into one v0 transaction
  verify.ts       independent decoder of the compiled message + delta check
  intent.ts       send state machine, cross-tab lock, status resolution
src/app/live.ts  prepare → simulate → verify → sign → send → meta check
src/ui/         React views (synthetic demo, live flow)
scripts/fork/   LiteSVM fork, technical gate, benchmark
```

## Difference constraint
For a plan with pair redemptions `p_i`, sells `(leg, side, amount, minOut)`:

- `R = Σ p_i` (redeem_pair pays 1 raw mUSDC per raw pair)
- `D` = all tokens burned (pairs on both sides + sold tokens)
- `G_min = R + Σ minOut_i` — `minOut` is enforced by the program on the post-fee amount
- `ΔW_min(s) = G_min − payout_s(D)` for every outcome `s ∈ {leg i wins} ∪ {cancel}`
- accept iff `G_min ≥ required_cash_increase` and `ΔW_min(s) ≥ −allowed_loss[s]` ∀s

Pair redemption alone gives `ΔW = 0` in every state (tested). Before/after tables use the snapshot holdings for orientation only; the guarantee is the difference made by this one transaction.

## Group validation (snapshot.ts)
2–3 legs, all attached, no duplicates; `market.group == group`; same authority and `endTs`; collateral = Devnet mUSDC; owner = pm-AMM program; Anchor discriminators; SPL Token owner, mint, token owner and decimals for every token account; outcome decimals = collateral decimals; unresolved; ≥ 600 s before `endTs`. Reads: `[group, Clock, mUSDC mint]` → legs (bound by `minContextSlot`) → mints, vaults, wallet ATAs, DAO/creator ATAs, Clock in one `getMultipleAccounts`; the context slot and a sha-256 of all bytes are kept.

## Search and fairness
Every sell candidate first redeems all pairs (common pre-step), plus separate "no action" and "pairs only" candidates. Quantity rule (frozen): 5% grid of each residual token; smallest quantity reaching the target ±1 (only if minOut is verified monotone on the grid, with boundary verification); pairs = initial × initial plus deficit-filling second quantities ±1; no recursion; every sell used in a pair is also a baseline single. Selection: feasible → smallest worst-outcome reduction → lower fee → fewer instructions → larger `G_min` → id. Quote failures are explicit failures, never "0 output".

## Quote → transaction
1. Local estimate ranks candidates (`pmamm-quote.ts`, mirrors swap.rs including accrual and the ±5.9 clamp).
2. `prepare()` re-reads state, re-runs the search, builds `[CU limit, CU price, idempotent ATA creates, redeem_pair…, swap…]` via `client.ix.*`.
3. Simulates with the real blockhash, `replaceRecentBlockhash:false`, `sigVerify:false`, `minContextSlot`; measures CU; rebuilds with `limit = 1.15 × used` (cap 1.4M) and **re-simulates the exact message to be signed**.
4. `verifyMessage()` parses raw bytes (no builder/Anchor coder): allowed programs only, ATA derivations, every pm-AMM account against snapshot-derived PDAs, direction/amount/minOut; then rebuilds R/D/m_i from decoded data and re-runs the constraint. `checkSimulatedDeltas()` requires collateral ≥ `G_min` and exact token deltas = −D.
5. SOL cost bound = 5,000 + ceil(limit × price / 1e6) + ATA rent; priority price = median recent fee, clamped to [1,000, 50,000] µlamports/CU.
6. The wallet signs; the signed message must be byte-identical to the reviewed one.

## Send state
`prepared → signed → submitted | unknown → confirmed | failed | expired` (`intent.ts`). The signed bytes, signature, blockhash and lastValidBlockHeight are stored locally before sending. Unknown is never auto-re-signed; rebroadcast reuses the same bytes. `failed` needs a finalized error; `expired` needs finalized block height > lastValidBlockHeight on a genesis-checked RPC and a second `searchTransactionHistory` miss. A Web Lock per wallet+cluster plus the persisted open-intent check blocks a second signature while an intent is open (tabs, reloads, double clicks); a review prepared before a newer intent was created is refused at sign time, and signing also requires ≥ 30 blocks of blockhash validity and ≥ 600 s before `endTs`. Without Web Locks the app refuses to sign. An intent left at `prepared` without a signature (tab closed during the wallet popup) is released, because nothing was signed. Limits: another app or device using the same wallet is outside this protection. Success is verified from `getTransaction` pre/post token balances.

## Not guaranteed
Future wallet balance, other tabs/apps/devices, settlement timing, resolver decisions, program upgrades, liquidity until resolution.
