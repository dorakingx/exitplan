# Verification record

Status values: pass / fail / not-run / not-applicable. Version = git commit at the time of the check.

| Check | Method | Observed | Status | Date (JST) |
|---|---|---|---|---|
| Payoff matrix incl. cancel; pair redemption value-neutral | vitest `tests/domain.test.ts` | 15/15 | pass | 2026-12-01 |
| Synthetic fixture 185.58/185.58/20.58/120.58; plan 1 rejected on cancel; no single sale feasible | vitest | as specified | pass | 2026-12-01 |
| Boundaries ±1 raw unit (cash, loss), minOut lowering, overspend/duplicate leg | vitest | as specified | pass | 2026-12-01 |
| Plan-shape comparison for re-check warning | vitest | 2/2 | pass | 2026-12-01 |
| Send state: unknown on timeout, expiry needs finalized height + 2nd history miss, finalized err → failed, wrong cluster | vitest `tests/intent.test.ts` | 7/7 | pass | 2026-12-01 |
| Independent verifier rejects flipped direction, amount, minOut, swapped leg, wrong payer, fee cap; message changed after review | vitest `tests/verify.test.ts` | 8/8 | pass | 2026-12-01 |
| Mainnet / unknown genesis refused | vitest | refused | pass | 2026-12-01 |
| Text contrast ≥ 4.5:1 (15 colour pairs) | vitest `tests/contrast.test.ts` | min ≥ 4.5 | pass | 2026-12-01 |
| 2 sells + pairs in one tx (CU, size) | LiteSVM fork, real program | 1.05–1.12M CU, 844–873 B | pass (fork) | 2026-12-01 |
| Atomic rollback of 2nd-sell failure | LiteSVM fork | tokens unchanged, fee 6,400 lamports | pass (fork) | 2026-12-01 |
| ATA-missing case | LiteSVM fork | 3 creates, 1.11M CU, 938 B | pass (fork) | 2026-12-01 |
| Baseline vs ExitPlan, held-out h1–h8 | LiteSVM fork, exact outputs | see benchmark.md | pass (fork) | 2026-12-01 |
| Production build main path (synthetic), no-plan, validation, keyboard, live-without-wallet, 320 px reflow | Playwright desktop + Pixel 7 | 10/10 | pass | 2026-12-01 |
| Visual check desktop + 375 px | in-app browser screenshots | readable, no clipping | pass | 2026-12-01 |
| Devnet execution + meta verification | Devnet, headless app pipeline, test key | 2-sell tx finalized; meta: received 6.030139 ≥ G_min 6.000000; token deltas exact | pass | 2026-12-01 |
| Devnet atomic rollback | deliberate failing last sell, skipPreflight | finalized error at ix #3 after ix #2 ran; 0/5 holder token balances changed | pass | 2026-12-01 |
| Simulation failure → next candidate | Devnet (dust sell rounded to 0) | first attempt refused before signing; rule v1.1 + fallback added | pass (after fix) | 2026-12-01 |
| Live flow states on a real browser wallet (sign reject, SOL insufficient, unknown, confirmed) | browser wallet on Devnet | — | not-run (no browser wallet in this environment) | — |
| Multi-tab / reload / double click on a real send | browser on Devnet | logic unit-tested only | not-run | — |
| 200 % zoom, screen reader | — | — | not-run | — |
| LCP/INP/CLS lab measurement | — | — | not-run | — |
| Independent review of maths/fairness/UX | separate agent given code only, no conclusions | 0 critical, 2 major (live-flow lock-out on unsigned intent; clock in state hash), 10 minor; all fixed or documented in `e361a14` | pass (after fixes) | 2026-12-01 |
| Held-out re-run with committed code | fork, `e361a14`, gitDirty false | identical verdicts | pass (fork) | 2026-12-01 |
| Demo video (silent draft) | Playwright 1920×1080 + ffmpeg; see artifacts/video/qc/report.md | 159.9 s draft, no burned-in captions, labels in top strip; English SRT validated for upload as a YouTube caption track | pass (draft) | 2026-12-01 |
| Narration (Gemini TTS) | — | AI voice unconfirmed | not-run | — |
