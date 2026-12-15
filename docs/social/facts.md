# Fact sheet for the DEV article (2026-12-15)

Every claim used in `devto-article.md`, with its source. Numbers are copied exactly.

| # | Claim | Value | Source |
|---|---|---|---|
| F1 | Event / track | Solana "Perps and Prediction Markets" hackathon; sponsor track "Best use of the pm-AMM by PREDICT" | `docs/submission-draft.md`, `docs/hackathon-rules.md` |
| F2 | Submitted | 2026-12-02 09:01 JST; deadline Tue 8 Dec 2026 4:00pm ET; judging through 15 Dec | `docs/submission-draft.md`, `docs/hackathon-rules.md` |
| F3 | Built during the hackathon | first commit 2026-12-01 21:22 JST | `docs/hackathon-rules.md` |
| F4 | Network | Devnet only; mUSDC is mock USDC with no value; no forecasts, no auto-trading | `README.md` |
| F5 | Inputs | cash to receive now (minimum mUSDC) + maximum reduction per outcome incl. cancellation (every NO pays) | `README.md` |
| F6 | Plan shape | redeem every YES+NO pair, then sell up to two outcome tokens on different legs; compared with the best single sale under the same snapshot and rules | `README.md`, `docs/benchmark.md` |
| F7 | Pair redemption | 1 YES + 1 NO = 1 mUSDC; value-neutral (ΔW = 0 in every state, tested) | `README.md`, `docs/architecture.md` |
| F8 | Acceptance rule | G_min = R + Σ minOut; ΔW_min(s) = G_min − payout_s(D); accept iff G_min ≥ required cash and ΔW_min(s) ≥ −allowed_loss[s] ∀s | `src/domain/plan.ts` lines 4–6 |
| F9 | minOutput | applied by the program to the post-fee amount (verified in swap.rs); 50 bps buffer on the off-chain estimate | `README.md`, `docs/benchmark.md` |
| F10 | Synthetic example | hold YES A 100, YES B 100, NO C 100; need 20; limits A 20 / B 20 / C 0 / cancel 10. Sell 35 NO C → 20.58, cancel −14.42 > 10 → rejected. Sell 35 YES A + 35 YES B → 20.58, outcomes 185.58 / 185.58 / 20.58 / 120.58 → accepted. Fixed prices, 2% fee, no price impact | `README.md`, `src/fixtures/synthetic.ts` |
| F11 | Fit in one tx (fork) | pairs + 2 sells: 1.05–1.12M CU (cap 1.4M), 844–873 bytes (cap 1,232); with 3 ATA creates 1.11M CU / 938 bytes | `README.md`, `docs/feasibility.md` (1,049,126–1,119,674 CU) |
| F12 | Third sell | sells ≈ 520–560k CU each, so a third sell would not fit | `docs/feasibility.md` |
| F13 | Atomicity (fork) | 2nd sell forced to fail → whole tx reverts, tokens unchanged, SOL fee charged | `README.md` |
| F14 | Held-out cases | 8 cases committed before first run; only ExitPlan feasible in 3, smaller worst reduction in 2, equal in 3 (incl. h5: no plan for either) | `docs/benchmark.md` |
| F15 | Estimate accuracy | 1,196 quantities: median 5, max 11 raw units (≤ 0.000011 mUSDC) | `docs/feasibility.md` |
| F16 | Devnet run | sell 8.037595 YES Alpha + 8.038753 YES Beta in one tx; enforced minimum 6.000000, received 6.030139 mUSDC; 1,066,583 CU; 844 B; sig sHLqxDQW… | `docs/feasibility.md` |
| F17 | Devnet fail test | 2nd sell minOut +1,000 mUSDC → finalized failure at instruction #3 after #2 ran; 0 of 5 holder token balances changed; fee 6,400 lamports; sig 4LTcsXCX… | `docs/feasibility.md` |
| F18 | Pre-sign checks | fresh re-read, CU-tuned re-simulation of the exact message, independent raw-byte decoder re-checks every limit; simulated token deltas must equal −D | `docs/architecture.md` |
| F19 | Send state | prepared → signed → submitted / unknown → confirmed / failed / expired; unknown never auto-re-signed; Web Lock blocks a second signature | `docs/architecture.md` |
| F20 | Send boundary | genesis hash, program id, mUSDC mint, fee payer, wallet checked; mainnet refused | `README.md` |
| F21 | Stack | TypeScript + React + Vite; @pm-amm/sdk@0.2.0; @solana/web3.js 1.99; bigint accounting; LiteSVM fork; no server, database, keys or LLM | `docs/submission-draft.md` |
| F22 | Tests | 4 test files, 49 tests pass (`npm test`, vitest, run 2026-12-15) | local run |
| F23 | Live demo | https://exitplan-phi.vercel.app, read-only preview without a wallet | `README.md` |
| F24 | Video | https://youtu.be/bqCHjFk_FC4, 2:59, AI-voice narration (Gemini TTS), English captions | `README.md`, `artifacts/video/publish-state.json` |
| F25 | Repo | https://github.com/dorakingx/exitplan, MIT | `README.md` |

## Weak results and gaps (must appear in the article)
| # | Gap | Source |
|---|---|---|
| G1 | No user traction: developer self-tests only, no human users | `README.md`, `docs/submission-draft.md` |
| G2 | Real browser-wallet signing not exercised; Devnet runs used the headless pipeline with a test key | `README.md` |
| G3 | Two-sale search has no joint balancing step: picks 35+35 (worst 14.42, G 20.58) while 34.0136+34.0136 is feasible (worst 14.01, G 20.00); bias is against ExitPlan | `docs/benchmark.md` |
| G4 | Search reports "none in this candidate set", never "no solution exists"; boundaries not exhaustively covered | `docs/benchmark.md` |
| G5 | Pools are 100 mUSDC per leg, positions created by the test holder; not market-wide claims | `docs/benchmark.md` |
| G6 | Freeze evidence: case files committed first; search code committed later; re-runs with committed code gave identical verdicts | `docs/benchmark.md` |
| G7 | Guarantees cover this transaction's difference only — not future balances, settlement timing, resolver decisions, program upgrades | `README.md` |
| G8 | MVP scope: one 2–3-leg unresolved group, tokens already in the wallet; no LP withdrawal, cross-event plans, etc. | `README.md` |
