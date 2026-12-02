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

## Update — checked 2026-12-02 (event page status "LIVE"; launch email received 2026-12-01 13:32 UTC)

| Topic | Fact (event page unless noted) |
|---|---|
| **Deadline** | "Submissions close: Tuesday 8 December, 4:00pm ET" = **2026-12-09 06:00 JST**. Late submissions not accepted (how-it-works). |
| Judging | through 15 December; winners announced on the site |
| Prize pool | $51,000 = $50,000 main track (6 places, $9,900 → $7,100) + bounties. The "$100K" headline is gone. |
| Main-track judging | "could this be a real product that people will actually use?" — real user and problem, working end-to-end demo, reason it belongs on Solana, quality of execution |
| Submitting | Register → Submit Project; at least one link (GitHub, live demo or video); edits allowed until close; up to 3 sponsor tracks |
| Eligibility | individuals/teams, one submission per team; work must be built during the hackathon; open-source components fine if disclosed |
| pm-AMM bounty | unchanged (core use, public repo + short demo; Traction has the biggest weight) |
| Platform video fields | pitch video 3 min max, technical video 5 min — optional |
| Registration | registered on hackathons.solana.com (launch email to the user's Gmail) |

Still not stated anywhere: AI-voice use, whether Devnet activity counts as "Traction", how "private until after judging" interacts with the public-repo requirement.

## Not confirmed at first check (2026-12-01)

- **Exact submission deadline and timezone** — not stated anywhere read. We do not infer it from the start date. Record the official deadline in its original timezone and JST once published.
- Main-track judging criteria and weights.
- Eligibility, pre-existing code / OSS reuse, AI use, **AI voice**, prior publication, public timing of repos/videos, video length/format for the sponsor "short demo" (the 3-minute pitch video is a generic, optional platform field).
- How Devnet activity is treated under "Traction" (the kit targets Devnet; the bounty text says "real, on-chain results").
- Whether "private until judging" (platform) restricts external public repos/videos — the platform statement alone does not decide this.
- The previously seen $50,000 / $30,000 / $20,000 placing split is **not** used; the current page shows six main-track places totalling $50,000.

## Consequences for this project (updated 2026-12-02)

| Requirement | Status |
|---|---|
| pm-AMM as core | Met: every executed operation is a pm-AMM `redeem_pair` / `swap` |
| Working end-to-end demo | Live at https://exitplan-phi.vercel.app (Devnet; read-only preview without a wallet). Wallet signing verified headlessly on Devnet; browser-extension signing not yet exercised |
| Built during the hackathon | All commits from 2026-12-01 (first at 21:22 JST = 07:22 ET on the start date). State "built from scratch during the hackathon" and list OSS components in the description |
| **Public repo** | **Met (2026-12-02)**: made public with the owner's approval, history kept as is. Secrets scan of all history is clean (no keys, .env, signed bytes; author is the GitHub noreply address). Older commits contain the local macOS home path in 3 shell scripts (removed from the working tree). Owner decides: publish as is, or rewrite history first |
| Short demo | Met: narrated cut, 178.7 s (≤ 3 min), English caption track, public at https://youtu.be/bqCHjFk_FC4 and linked as the Pitch Video |
| AI voice narration | Used (Gemini TTS, voice Kore). The rules do not address AI voice; disclosed in the video description. YouTube's AI-use question answered "No" (no real person, real event, realistic scene or music is synthesized) |
| Traction | Only developer self-tests exist. No user traction is claimed. Wallet counts ≠ people; no self-dealing volume is created. |
