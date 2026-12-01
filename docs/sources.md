# Sources

All checks below were made on **2026-12-01 (JST, ~21:00–21:40)** unless noted. "Fact" = stated by the source; "Inference" = our reading.

## Hackathon (see `hackathon-rules.md` for the rule analysis)

| URL | Checked | What we used |
|---|---|---|
| https://hackathons.solana.com/hackathons/perps-and-prediction-markets | 2026-12-01 ~21:05 JST, status "SCHEDULED" | dates, prize box, pm-AMM bounty text and criteria |
| https://hackathons.solana.com/how-it-works | 2026-12-01 ~21:05 JST | generic submission fields, visibility statement |
| https://predict-pm-amm.dev/hackathon.md | 2026-12-01 ~21:05 JST | Devnet constants, faucet, gotchas (units, fee, L_eff) |

## pm-AMM (pinned)

| Item | Pin |
|---|---|
| Repository | https://github.com/sparkfun-labs/pm-amm @ `d5b407b6dbb83272e7dcd5b767270d5fd64786f1` (2026-10-15, "fix/vault-launch-authority") |
| SDK | `@pm-amm/sdk@0.2.0` (npm `latest`); bundled IDL sha256 `c1b26cbf6cae4a69d74766aeca635594a03a2bd1f386ea5e0616a5ff4de3795e`, byte-identical to the repo's `packages/sdk/src/idl/pm_amm.json` at the pinned commit |
| Program (Devnet) | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, ProgramData `4wBVEijk6s6F9NuYmTRxbMWPfAaFXRsNq54haAf88piF`, last deploy slot `511269300`, ProgramData sha256 `72db63de2e5eb4f99f97f09a01cdf89be8f8e59fcbc27bfd1bfbd5eccdd80c09` (read 2026-12-01 at slot ≈528,303,681) |
| Collateral | mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, 6 decimals (verified from the mint account) |
| Outcome tokens | YES/NO mints verified to have the same decimals as the collateral (6) for every leg read |

Files read at the pinned commit: `anchor/programs/pm_amm/src/instructions/swap.rs`, `redeem_pair.rs`, `group/resolve_group.rs`, `group/cancel_group_market.rs`, `accrual.rs`, `pm_math.rs` (`compute_swap_output`, `reserves_from_price`, `l_effective`, clamps), `state.rs`; SDK `client.ts`, `ix/market.ts`, `ix/group.ts`, `flows/index.ts`, `math.ts`, `util/ata.ts`, `types/accounts.ts`; `HACKATHON.md`, `DEVNET.md`.

Facts taken from the code (pinned commit):
- `swap.rs`: 2% fee (`SWAP_FEE_BPS = 200`) on the USDC leg; for sells the fee is taken from the curve output and `min_output` is compared with `user_receives = output − fee_out` (no double deduction). Fee split 50/50 DAO/creator; when the signer is the creator, `creator_usdc` is omitted and the creator share is added to the payout — ExitPlan never counts that in the guaranteed minimum.
- `swap.rs` runs `accrual::accrue_first(now)` before pricing; sells use `z' = ((y − x) ∓ Δ)/L_eff` clamped to ±5.9 and LUT-based Φ/φ.
- `redeem_pair.rs`: burns equal YES+NO, pays the same raw amount from the vault, does **not** touch reserves, L or accrual; market account is read-only.
- `cancel_group_market.rs`: after `end_ts` the authority can mark the group resolved with `NO_WINNING_LEG`; every attached leg then resolves to NO. ExitPlan models this as the "cancel" outcome (all NO pay, all YES pay 0).
- SDK `estimateSwapOutput` covers buys only and ignores the fee; ExitPlan implements its own sell estimate (`src/domain/pmamm-quote.ts`).

## Solana

| URL | Checked | Fact used |
|---|---|---|
| https://solana.com/docs/core/transactions | 2026-12-01 (in-app browser) | 1,232-byte max transaction size; atomic execution, fees charged on failure; blockhash valid 150 slots; max 64 executed instructions (top-level + CPIs); 64 accounts |
| https://solana.com/docs/core/fees | 2026-12-01 (in-app browser) | 5,000 lamports per signature; priority fee = ceil(CU price × CU limit / 1e6); max 1,400,000 CU per transaction; default 200,000 CU per instruction |
| https://docs.anza.xyz/clusters/available | 2026-12-01 | Devnet `--expected-genesis-hash EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`; mainnet-beta `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` |
| https://api.devnet.solana.com `getGenesisHash` | 2026-12-01 | returned `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` (matches Anza docs; both pinned in `src/chain/config.ts`) |
| https://solana.com/docs/rpc/http/simulatetransaction , getmultipleaccounts | not re-read (HTTP 429 from the fetcher); behaviour verified empirically against Devnet RPC | — |
| https://faucet.solana.com | 2026-12-01 | page states AI agents should not use the web faucet; RPC `requestAirdrop` on Devnet returned HTTP 410 "faucet is closed" |

## Reference app compared (not modified)
`app/src/components/position-card.tsx`, `app/src/hooks/use-position-value.ts`, `app/src/components/lp-panel.tsx` at the pinned commit offer per-market Redeem pairs / Sell now and YES/NO-resolution displays. ExitPlan differs by optimising across legs of one group under per-outcome limits (including cancel) and executing the result as one atomic, independently-verified transaction. We do not claim a defect in the reference app.
