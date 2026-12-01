# Submission draft (not submitted)

**Problem.** People holding several outcome tokens of one event (e.g. YES on two candidates, NO on a third) who need cash now can't easily see which outcomes a sale gives up — especially cancellation, where every NO pays and every YES pays nothing.

**What works today.**
- Read-only synthetic explainer (no wallet).
- Live Devnet flow: validated group + position read, conditions (cash now, per-outcome limits incl. cancel), baseline vs ExitPlan comparison, fresh re-check, CU-tuned simulation of the exact message, independent instruction decoding, wallet signature, persistent send state with unknown-result handling, result verification from transaction meta.
- Local-fork technical gate with the real pm-AMM program: 2 sells + pair redemption fit in one transaction; atomic rollback; held-out comparison (`docs/benchmark.md`).

**Why pm-AMM.** The plan is built entirely from pm-AMM primitives — outcome tokens, `redeem_pair` (1 YES + 1 NO = 1 mUSDC), and curve sells whose price depends on time through `L_eff = L0·√(T−t)` and accrual. ExitPlan mirrors that order of operations off-chain and lets the program's `min_output` enforce the guarantee.

**Technical choices.** TypeScript + React + Vite; `@pm-amm/sdk@0.2.0` `ix.*` builders; `@solana/web3.js` 1.99; bigint accounting; LiteSVM fork for fixed-snapshot comparisons. No server, database, keys or LLM.

**Traction (honest).** Developer self-tests only: local-fork benchmark and 2 Devnet executions + 1 deliberate failure from dedicated test wallets on ExitPlan's own test group. No human users yet; no wallet-count or volume claims.

**Not yet met / open.**
- Browser-wallet signing in the UI not yet exercised (Devnet runs used the same pipeline headlessly with a test key).
- Public repository (sponsor requirement) — repo is private; making it public needs the owner's approval after a secrets/licence check. Checked so far: no keys/.env tracked (`.gitignore`), MIT licence added, third-party code only via npm dependencies.
- Demo video: script and scenes drafted; recording/narration not produced (AI-voice and publication rules unconfirmed).
- Official deadline/timezone unconfirmed.

**Sustainability hypothesis.** A position-level "cash-out under outcome limits" module that other pm-AMM front-ends could embed; to be tested with real holders before claiming demand.
