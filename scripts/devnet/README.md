# Devnet runbook (test wallets only)

Keys: `~/.config/exitplan/devnet/{creator,holder}.json` (created by 01, mode 600, never committed).
Every script checks the Devnet genesis hash first.

1. `node scripts/devnet/01-wallets.cjs --faucet` — create wallets, claim 1,000 mUSDC each (pm-AMM faucet, 1/wallet/hour)
2. **Human step:** request Devnet SOL for the creator at https://faucet.solana.com (≈0.5 SOL)
3. `node scripts/devnet/00-fund-holder.cjs` — move 0.1 SOL creator → holder
4. `node scripts/devnet/02-create-group.cjs` — creator creates the 3-leg test group (writes `artifacts/runs/devnet-state.json`)
5. `npx tsx scripts/devnet/03-holder-positions.ts` — holder buys YES Alpha, YES Beta, NO Gamma, NO Alpha via real swaps
6. `npx tsx scripts/devnet/04-execute.ts benchmarks/devnet/devnet-1.json --fail-test` — execute via the app pipeline, verify from meta, then a deliberate on-chain failure to show rollback
