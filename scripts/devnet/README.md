# Devnet runbook (test wallets only)

## The only manual step, once: fund the shared funder wallet
```bash
npm run devnet:funder        # prints the funder address (created on first run)
```
Send 1–5 Devnet SOL to that address at https://faucet.solana.com (sign in with GitHub for a higher limit).
The funder is shared across projects: key at `~/.config/solana-devnet-funder/keypair.json` (mode 600), ledger in `ledger.jsonl` next to it.
It refuses any non-Devnet RPC, caps each transfer at 0.5 SOL and 3 SOL per 24 h.

### Why this one step cannot be automated (checked 2026-12-01, ~23:10 JST)
- `requestAirdrop` on the Devnet RPC returns HTTP 410 ("faucet is closed").
- faucet.solana.com asks AI agents not to use its web UI and gates higher limits behind GitHub sign-in; it is never scripted here.
- The proof-of-work faucet it recommends for agents (`devnet-pow`, program `PoWSNH2hEZogtCg1Zgm51FnkmJperzYDgPK4fvs8taL`): source of 0.1.4 reviewed (Devnet-only genesis check, no other network calls), but **all 24 faucet specs on Devnet had zero balance**, and a miner also needs a small starting balance for fees/receipt rent. Not installed.
- The pm-AMM hackathon faucet drips SOL only while its reserve allows; it answered `solSkipped: "reserve"` today. `wait-and-run.sh` retries it for the funder every 4 h.

## Everything else is automatic
```bash
npm run devnet:setup   # wallets + mUSDC (pm-AMM faucet) → SOL from funder → test group → holder positions
npm run devnet:run     # setup + execute benchmarks/devnet/devnet-1.json via the app pipeline + on-chain failure test
zsh scripts/devnet/wait-and-run.sh   # waits until the funder has ≥ 0.55 SOL, then runs devnet:run (log: artifacts/runs/devnet-autorun.log)
```
All steps are idempotent. Project test keys: `~/.config/exitplan/devnet/{creator,holder}.json` (never committed).

## Reuse in another project
Copy `scripts/devnet/funder.cjs` and call `ensure(<pubkey>, <minSol>, <targetSol>, <label>)` or
`node funder.cjs ensure <pubkey> 0.05 0.1 my-project` — it uses the same shared funder key.
