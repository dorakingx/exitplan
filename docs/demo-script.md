# Demo script (generated from demo-scenes.json — do not edit by hand)

ExitPlan — cash out without guessing which outcome you give up

Values: ≤180s (silent draft 174.3s at 1.06×; narrated cut 178.7s, scenes held on their last frame where the voice runs longer), en, 1080p MP4. Captions: external English SRT uploaded to YouTube as a caption track; never burned in. Draft production values only; official length/format and AI-voice permission are unconfirmed.

| # | id | start (min) | min s | data | mode | one point | judging |
|---|---|---|---|---|---|---|---|
| 1 | s1-problem | 0s | 18 | synthetic | App recording · Synthetic data · Deterministic demo | The problem is invisible trade-offs across outcomes, including cancel. | Narrative |
| 2 | s2-inputs | 18s | 22 | synthetic | App recording · Synthetic data · Deterministic demo | Two inputs: cash now, and a limit per outcome including cancel. | Product today |
| 3 | s3-compare | 40s | 45 | synthetic | App recording · Synthetic data · Deterministic demo | Single sale rejected on the cancel row; two-sale plan accepted. | Why pm-AMM, Product today |
| 4 | s4-fork-proof | 85s | 30 | fork | Recorded result · Local fork of Devnet state | Atomic two-sale plan is within Solana limits and beats single sales on a fixed snapshot. | Depth of pm-AMM integration |
| 5 | s5-devnet-exec | 115s | 25 | devnet | Recorded result · Devnet execution · Test wallet (headless pipeline) | Real Devnet execution with meta verification and on-chain rollback. | Depth of pm-AMM integration, Product today |
| 6 | s6-failure | 140s | 20 | synthetic | App recording · Synthetic data · Deterministic demo | Honest no-plan state. | Product today |
| 7 | s7-scope | 160s | 15 | summary | Explainer | Clear separation of verified vs unverified. | Standalone potential, Traction |
| 8 | s8-ask | 175s | 10 | none | End card (URL only once a public URL exists) | Ask for trial users. | Narrative |

Minimum total: 185s. Real operation first appears at scene 2 (≤ 20 s).

## s1-problem — explainer

- **Source / operation:** app: Synthetic example (header + holdings)
- **Corner label:** App recording · Synthetic data · Deterministic demo
- **Evidence:** README synthetic example

> If you hold several outcomes of one event and need cash now, every sale quietly cuts some outcome's payout — and cancellation, where every NO pays, is easy to forget. ExitPlan shows exactly what each plan does to every outcome, then executes it in one transaction.

## s2-inputs — app

- **Source / operation:** app: Synthetic example → Conditions
- **Corner label:** App recording · Synthetic data · Deterministic demo
- **Evidence:** src/fixtures/synthetic.ts

> Here is a position: YES on teams A and B, NO on team C. I need twenty mUSDC now. Team A or B winning may cost me up to twenty, team C winning nothing, and cancellation at most ten.

## s3-compare — app

- **Source / operation:** app: Compare plans → table
- **Corner label:** App recording · Synthetic data · Deterministic demo
- **Evidence:** tests/domain.test.ts synthetic fixture

> Compare plans. The closest single sale — thirty-four NO C — reaches the cash, but if the group is cancelled I lose fourteen, over my limit of ten, so it is rejected. Selling thirty-five YES A and thirty-five YES B together gives twenty point five eight, and every outcome, including cancellation, stays within its limit.

## s4-fork-proof — evidence

- **Source / operation:** docs/feasibility.md + artifacts/runs (fork)
- **Corner label:** Recorded result · Local fork of Devnet state
- **Evidence:** docs/benchmark.md (runs 2026-12-01T12-22-56…h1 … h8)

> On a local fork running the real pm-AMM program, redeeming every pair plus two sells fits in one transaction: about one point one million compute units and under nine hundred bytes. If the second sale would fall short, the whole transaction reverts. Across eight test cases fixed before running, ExitPlan was the only method meeting the limits in three and kept more value in two.

## s5-devnet-exec — evidence

- **Source / operation:** artifacts/runs/*devnet-devnet-2 (prepared.json, result.json, fail-test.json)
- **Corner label:** Recorded result · Devnet execution · Test wallet (headless pipeline)
- **Evidence:** sHLqxDQW… (success), 4LTcsXCX… (deliberate failure), docs/feasibility.md

> On Devnet, the same pipeline executed a two-sale plan in one transaction. The guaranteed minimum was six mUSDC; the transaction data shows six point zero three received. A deliberately failing second sale rolled back the first, and no token balance changed.

## s6-failure — app

- **Source / operation:** app: Synthetic example with cash 1000
- **Corner label:** App recording · Synthetic data · Deterministic demo
- **Evidence:** tests/e2e/synthetic.spec.ts (no-plan state)

> If nothing in this candidate set meets your conditions, ExitPlan says so plainly, and it does not claim that no solution exists in the whole market. There is nothing to sign.

## s7-scope — explainer

- **Source / operation:** README 'What has been verified'
- **Corner label:** Explainer
- **Evidence:** README

> Shown so far: on a local fork the plan fits in one transaction and did better than the best single sale in five of eight fixed cases; on Devnet a two-sale plan executed and a failing one rolled back, from a test wallet. Not yet shown: real user demand. This runs on Devnet with mock USDC.

## s8-ask — explainer

- **Source / operation:** end card
- **Corner label:** End card (URL only once a public URL exists)
- **Evidence:** —

> If you hold multi-outcome positions on pm-AMM, try ExitPlan on Devnet and tell us what limits you would set.
