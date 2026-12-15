---
title: "ExitPlan: cashing out of several prediction-market outcomes in one transaction (Solana Devnet)"
description: "A Devnet app that sells part of a multi-outcome pm-AMM position in one atomic Solana transaction, with a loss limit for every outcome, cancellation included."
tags: solana, hackathon, typescript, web3
published: false
---

Say you hold YES on two candidates and NO on a third, all in the same prediction-market event, and you need 20 units of cash today. Which token do you sell? Every sale cuts the payout of some outcome, and the one people forget is cancellation: if the event is cancelled, every NO pays and every YES pays nothing.

I built **ExitPlan** for the Solana "Perps and Prediction Markets" hackathon (pm-AMM bounty track) to answer that question with arithmetic instead of guessing. It runs on **Devnet only**, with mock USDC that has no value.

## What it does

You give ExitPlan two things:

- **Cash to receive now**: the minimum mUSDC this one transaction must give you.
- **Maximum reduction by outcome**: how much your cash plus final payout may drop if leg A wins, if leg B wins, and so on, and if the group is cancelled.

ExitPlan then searches plans built only from tokens you already hold. Every plan that sells first redeems your YES+NO pairs (1 YES + 1 NO = 1 mUSDC, which changes nothing in any outcome), then sells up to two outcome tokens on different legs; "do nothing" and "redeem pairs only" are candidates too. It compares the result with the best *single* sale under the same snapshot and the same rules, and executes the chosen plan as **one atomic transaction** on the [pm-AMM](https://github.com/sparkfun-labs/pm-amm) program. Either every step lands, or none does.

Here is the 3-minute demo (the narration is an AI voice, see the note at the end):

{% embed https://youtu.be/bqCHjFk_FC4 %}

## Why two sales can beat one

The repo ships a small synthetic example (fixed prices, 2% fee, no price impact). You hold YES A 100, YES B 100 and NO C 100. You need 20 mUSDC. Your limits: A may drop 20, B may drop 20, C may drop 0, cancellation may drop 10.

- **Sell 35 NO C**: you get 20.58 mUSDC, but if the event is cancelled you lose 14.42, which is over your limit of 10. **Rejected.**
- **Sell 35 YES A + 35 YES B**: you also get 20.58 mUSDC, and the four outcomes end at 185.58 / 185.58 / 20.58 / 120.58, all inside your limits. **Accepted.**

In this example, every single-token sale big enough to reach 20 breaks at least one limit (there is a test for that). Spreading the sale over two legs is what makes the trade-off fit. A tool that ignores the cancel state would accept the first plan, and that case is in the test suite too.

## How it decides

The acceptance rule is small enough to fit in a comment. This is the header of `src/domain/plan.ts`:

```ts
/*
 *   G_min      = R + Σ m_i                (R: pair-redemption collateral, m_i: minOutput of sell i, net of fee)
 *   ΔW_min(s)  = G_min − payout_s(D)      (D: every token burned or sold by this plan)
 *   accept iff G_min ≥ required_cash_increase  and  ∀s: ΔW_min(s) ≥ −allowed_loss[s]
 */
```

`G_min` is the cash the plan must deliver, and it is built from each sale's `minOutput`, which the pm-AMM program itself enforces on the after-fee amount. So the minimum is not my estimate: if the market moves and a sale would pay less, the program fails the whole transaction instead of executing a worse one. The outcome check runs over every state `s`: each "leg i wins", plus "cancel".

The guarantee is deliberately narrow. It covers the difference this one transaction makes. It does not cover your future balance, settlement timing, resolver decisions or program upgrades, and the app says so.

Choosing between feasible plans follows a fixed order: smallest worst-outcome reduction, then lower fee, then fewer instructions, then larger `G_min`. The search reports "no plan in this candidate set", never "no solution exists": the cash target's boundary is probed, but the inside of the feasible region and the loss-limit boundaries are not exhaustively covered.

## What happens before you sign

Most of the work went into making sure the bytes you sign are the plan you reviewed:

1. **Fresh re-read** of the group and your wallet, with a strict validation of every account (program owner, mints, decimals, legs, end time).
2. **Simulation of the exact message**: first to measure compute units, then rebuilt with a CU limit of 1.15 × used and simulated again, so the message you sign is the one that was simulated.
3. **An independent decoder** parses the raw compiled message without the builder or the Anchor coder, checks every account and amount, rebuilds the plan from the decoded data, and re-runs the limit check. The simulated token changes must match the plan exactly.
4. **A send boundary** checks the RPC's genesis hash, the program id, the mUSDC mint, the fee payer and the wallet. Mainnet is refused, even though the program id is the same there.
5. **Persistent send state**: prepared → signed → submitted / unknown → confirmed / failed / expired. An "unknown" result is never signed again automatically, and a cross-tab lock blocks a second signature while one is open.

## How it was built

- TypeScript, React and Vite; `@pm-amm/sdk@0.2.0` instruction builders; `@solana/web3.js` 1.99.
- All accounting in `bigint`, no floats.
- A local fork in **LiteSVM** loaded with the real pm-AMM program bytes and cloned Devnet accounts, to compare plans on a frozen snapshot.
- No server, no database, no keys, no LLM in the product.
- 49 tests in 4 files: 16 on the domain maths, 9 on the verifier, 9 on the send state and 15 on the UI's colour contrast.

Why the pm-AMM: the whole plan is made of its primitives (outcome tokens, `redeem_pair` and curve sells whose price depends on time through `L_eff = L0·√(T−t)`). My off-chain estimate mirrors the program's order of operations. Over 1,196 quantities it differed from the program by a median of 5 and at most 11 raw units (0.000011 mUSDC). The estimate only ranks candidates; acceptance never relies on it.

## Results, honestly

**Fits in one transaction.** On the fork, pair redemption plus two sells used 1.05–1.12M compute units (cap 1.4M) and 844–873 bytes (cap 1,232). Each sale costs about 520–560k CU, so a third sale would not fit. That is why the plan stops at two.

**Atomic.** On the fork, forcing the second sale to fail reverted the whole transaction: tokens unchanged, only the SOL fee charged.

**Better than the best single sale?** I wrote 8 held-out cases and committed them before their first run, then ran them on the fork. Results:

| Outcome | Cases |
|---|---|
| Only ExitPlan met the limits | 3 / 8 |
| ExitPlan met them with a smaller worst-case reduction | 2 / 8 |
| No difference (one of them: no plan for either) | 3 / 8 |

ExitPlan never did worse, by construction: the baseline's candidates are a subset of ExitPlan's.

**On Devnet**, with a dedicated test wallet on my own test group: one transaction sold 8.037595 YES Alpha + 8.038753 YES Beta, with a program-enforced minimum of 6.000000 mUSDC; the wallet received 6.030139 mUSDC, read back from the transaction meta ([sHLqxDQW…](https://solscan.io/tx/sHLqxDQWQiaW9WrzK4d98KkSSZ59KwyNDXiT2NpEKejRcQZ2U8ERp5Sbdj2Vask2QL8F8htGu2mXjszd5Ltycrm?cluster=devnet)). Then a deliberate failure, as a separate and smaller transaction (the same two legs at one tenth of the size): the first sale had no minimum, and the second sale's minimum was set to 1,000 mUSDC, far above anything it could pay. The first sale ran, the second failed, and the whole transaction rolled back with 0 of 5 token balances changed ([4LTcsXCX…](https://solscan.io/tx/4LTcsXCXPUH3BW3qT7bqE4zvBDVuXsWNYZBeBcKoe4VrzG6X5CN6jf9pFEQCDaJ5FCuwda3hJHn4ibmHWdnz3mBM?cluster=devnet)).

## What it is not (yet)

- **No users.** Everything above is developer self-testing. I am not claiming traction, wallet counts or volume.
- **Browser-wallet signing is untested.** The Devnet runs used the app's pipeline headlessly with a test key. The live demo's read-only preview works without a wallet.
- **The two-sale search misses the balanced optimum.** An independent review found it has no joint balancing step: in the synthetic example it picks 35 + 35 (worst reduction 14.42) while 34.0136 + 34.0136 is feasible with 14.01. This biases the comparison *against* ExitPlan, so the improvements above are conservative. A balancing step is the next planned change.
- **Small, self-made test markets.** Pools of 100 mUSDC per leg; positions created by my test holder. The benchmark is not a market-wide claim.
- **Freeze evidence is partial.** Git shows the case files were committed first, but the search code was committed later. I re-ran every case with committed code and got identical verdicts.
- **MVP scope.** One unresolved group with 2–3 legs, tokens already in the wallet. No LP withdrawal, cross-event plans or resolved-market claims.

## Try it

- **Live demo (Devnet, no wallet needed):** [exitplan-phi.vercel.app](https://exitplan-phi.vercel.app). Open *Live Devnet* → *Preview ExitPlan's Devnet test holder* → *Use example conditions* → *Compare plans* → *Re-check with latest state*. You will see the real comparison and the simulated transaction; nothing can be signed.
- **Code (MIT):** the benchmark and the fork gate can be re-run from the repo. A fresh run clones the current Devnet state, so its numbers will differ from the recorded ones (those are in `artifacts/runs/`).

{% embed https://github.com/dorakingx/exitplan %}

If you hold multi-outcome positions on the pm-AMM, try the Devnet preview and tell me which limits you would actually set. That is the part I cannot test on my own.

---

*Disclosure: ExitPlan and this article were built with the help of AI (Claude Code). The demo video's narration is an AI-generated voice (Google Gemini text-to-speech) reading my script. The product itself uses no AI. Devnet only; mUSDC has no value; nothing here is financial advice.*
