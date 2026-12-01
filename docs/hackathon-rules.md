# Hackathon rules — what is confirmed and what is not

Checked **2026-12-01 ~21:05 JST** (event page status "SCHEDULED", "in about 1 hour"). Re-check before submission; this file must be updated then.

## Confirmed facts (quoted ≤ 15 words)

| Topic | Source | Fact |
|---|---|---|
| Start | event page | Dec 1, 2026 (no start time / timezone shown) |
| Duration | event page | "One week to build perpetuals and prediction markets on Solana." |
| Duration (generic) | how-it-works | "You have 14 days from launch to submission deadline." — conflicts with the event page |
| Prize headline | event page | "$100K in prizes" |
| Prize box | event page | "$51,000", "$50,000 main track + $1,000 bounties" — conflicts with the headline |
| pm-AMM bounty | event page | "$1,000 investment in the winning project (not a grant)" + support "to raise up to $25,000 on Backable" (support, not a prize) |
| pm-AMM eligibility | event page | pm-AMM "must be a core part of the product, not a side feature or a mock" |
| pm-AMM submission | event page | "Working code with a public repo and a short demo." |
| pm-AMM judging | event page | "Traction (biggest weight)": real on-chain users, trades, volume, fees; "We judge real, on-chain results, not plans or projections." Others, unweighted: Why the pm-AMM, Narrative, Depth of integration, Product today, Standalone potential |
| No winner possible | event page | "If no submission meets the eligibility bar, no winner will be selected." |
| Platform fields | how-it-works | GitHub repo, live demo (devnet or mainnet), pitch video "3 min max", technical video "5 min" — all marked Optional |
| Visibility | how-it-works | "Projects are private until after judging." |
| Kit judging | predict-pm-amm.dev/hackathon.md | jury looks for "a real, usable application and an interesting use case"; "A demo video is a bonus, not a substitute." |

## Not confirmed (must not be assumed)

- **Exact submission deadline and timezone** — not stated anywhere read. We do not infer it from the start date. Record the official deadline in its original timezone and JST once published.
- Main-track judging criteria and weights.
- Eligibility, pre-existing code / OSS reuse, AI use, **AI voice**, prior publication, public timing of repos/videos, video length/format for the sponsor "short demo" (the 3-minute pitch video is a generic, optional platform field).
- How Devnet activity is treated under "Traction" (the kit targets Devnet; the bounty text says "real, on-chain results").
- Whether "private until judging" (platform) restricts external public repos/videos — the platform statement alone does not decide this.
- The previously seen $50,000 / $30,000 / $20,000 placing split is **not** used; the current page shows six main-track places totalling $50,000.

## Consequences for this project

| Requirement | Status |
|---|---|
| pm-AMM as core | Met: every executed operation is a pm-AMM `redeem_pair` / `swap` |
| Working code | In progress — see `feasibility.md` and README |
| **Public repo** | **Gap**: repository is created **private** by default. Making it public needs the owner's explicit approval after a secrets/licence check (see `submission-draft.md`). |
| Short demo | Local draft only; not uploaded (publication rules unconfirmed) |
| AI voice narration | **Not generated**: AI-voice permission is unconfirmed → per instructions the TTS step is on hold |
| Traction | Only developer self-tests exist. No user traction is claimed. Wallet counts ≠ people; no self-dealing volume is created. |
