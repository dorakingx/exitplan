# Submission (submitted 2026-12-02 09:01 JST)

Submitted to Perps and Prediction Markets with the pm-AMM bounty track: https://hackathons.solana.com/hackathons/perps-and-prediction-markets/projects/95062fa9-31d9-42e6-be73-097f3b488b4f (visible to judges; projects stay private until after judging). The exact text entered is in `submission-form.md`. Pitch video: https://youtu.be/bqCHjFk_FC4 (narrated with an AI voice, public, English caption track; link replaced 2026-12-02 ~17:30 JST — the earlier silent cut https://youtu.be/XXdJ5N_ais0 is now private).

Deadline: **Tue 8 Dec 2026, 4:00pm ET = Wed 9 Dec 06:00 JST**. Edits are allowed until then.

**Problem.** People holding several outcome tokens of one event (e.g. YES on two candidates, NO on a third) who need cash now can't easily see which outcomes a sale gives up — especially cancellation, where every NO pays and every YES pays nothing.

**What works today.**
- Read-only synthetic explainer (no wallet).
- Live Devnet flow: validated group + position read, conditions (cash now, per-outcome limits incl. cancel), baseline vs ExitPlan comparison, fresh re-check, CU-tuned simulation of the exact message, independent instruction decoding, wallet signature, persistent send state with unknown-result handling, result verification from transaction meta.
- Local-fork technical gate with the real pm-AMM program: 2 sells + pair redemption fit in one transaction; atomic rollback; held-out comparison (`docs/benchmark.md`).

**Why pm-AMM.** The plan is built entirely from pm-AMM primitives — outcome tokens, `redeem_pair` (1 YES + 1 NO = 1 mUSDC), and curve sells whose price depends on time through `L_eff = L0·√(T−t)` and accrual. ExitPlan mirrors that order of operations off-chain and lets the program's `min_output` enforce the guarantee.

**Technical choices.** TypeScript + React + Vite; `@pm-amm/sdk@0.2.0` `ix.*` builders; `@solana/web3.js` 1.99; bigint accounting; LiteSVM fork for fixed-snapshot comparisons. No server, database, keys or LLM.

**Traction (honest).** Developer self-tests only: local-fork benchmark and 2 Devnet executions + 1 deliberate failure from dedicated test wallets on ExitPlan's own test group. No human users yet; no wallet-count or volume claims.

**Not yet met / open.**
- Read-only preview (no wallet) added 2026-12-02; live demo at https://exitplan-phi.vercel.app.
- Browser-wallet signing in the UI not yet exercised (Devnet runs used the same pipeline headlessly with a test key).
- Public repository (sponsor requirement) — made public on 2026-12-02 with the owner's approval after a secrets/licence check. Checked so far: no keys/.env tracked (`.gitignore`), MIT licence added, third-party code only via npm dependencies.
- Demo video: published (178.7 s, Gemini TTS narration disclosed in the description; AI-voice use is not addressed in the rules).
- Official deadline: Tue 8 Dec 2026, 4:00pm ET (confirmed 2026-12-02).

**Sustainability hypothesis.** A position-level "cash-out under outcome limits" module that other pm-AMM front-ends could embed; to be tested with real holders before claiming demand.


---

## Form text (ready to paste)

**Project name:** ExitPlan

**One-liner:** Cash out of a multi-outcome prediction position in one atomic pm-AMM transaction — with a guaranteed minimum and a loss limit for every outcome, including cancellation.

**Description:**

Holders of several outcome tokens in one event (say YES on two candidates and NO on a third) who need cash now face a hidden trade-off: every sale cuts the payout of some outcomes, and cancellation — where every NO pays and every YES pays nothing — is easy to forget.

ExitPlan asks two things: the minimum mUSDC you need now, and how much each outcome (including cancellation) may lose. It searches plans built from your own tokens — redeem every YES+NO pair, then sell up to two tokens on different legs — compares them with the best single sale under the same snapshot and rules, and executes the chosen plan as one atomic Solana transaction on the pm-AMM. Each sale's `min_output` makes the program enforce the guarantee: if the market moves, the whole transaction fails instead of executing worse.

Before you sign: a fresh re-read, CU-tuned simulation of the exact message, and an independent decoder that rebuilds the plan from the raw instructions and re-checks every limit. After sending: persistent send state (including "unknown" results) and a check of the received amounts from transaction meta.

Why pm-AMM: the plan is made only of pm-AMM primitives — outcome tokens, `redeem_pair` (1 YES + 1 NO = 1 mUSDC) and curve sells whose price follows `L_eff = L0·√(T−t)` with accrual. ExitPlan mirrors the program's order of operations off-chain (accrual → time-scaled liquidity → clamped curve → 2% fee on the USDC leg), so its quotes match the program to within 11 raw units across 1,196 test points.

Evidence (all reproducible from the repo):
- Devnet: two sales in one atomic transaction — guaranteed 6.000000, received 6.030139 mUSDC (sHLqxDQW…); a deliberately failing second sale rolled back the first (4LTcsXCX…, 0 token balances changed).
- Local fork of the real program: 2 sales + pairs fit in 1.05–1.12M CU and 844–938 bytes.
- 8 held-out cases frozen before the first run: ExitPlan is the only feasible plan in 3, has a smaller worst-case reduction in 2, and ties in 3.

Try it without a wallet: https://exitplan-phi.vercel.app → Live Devnet → "Preview ExitPlan's Devnet test holder" → "Use example conditions" → Compare → Re-check (read-only; shows the real simulated transaction).

Honest status: Devnet only; developer self-tests only — no user traction is claimed. Built from scratch during the hackathon (first commit 1 Dec 2026). Open-source components used via npm: @pm-amm/sdk, @solana/web3.js, @anchor-lang/core, @solana/spl-token, wallet-adapter, React, Vite, LiteSVM (tests).

**Links:** GitHub https://github.com/dorakingx/exitplan · Live demo https://exitplan-phi.vercel.app · Video https://youtu.be/bqCHjFk_FC4

**Sponsor track:** Best use of the pm-AMM by PREDICT
