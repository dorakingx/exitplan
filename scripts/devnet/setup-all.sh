#!/bin/zsh
# One command for the whole Devnet test setup. Idempotent: every step skips what already exists.
#   wallets + mUSDC → SOL from the shared funder → test group → holder positions
set -e
cd "$(dirname "$0")/../.."
[ -n "${NODE22_BIN:-}" ] && export PATH="$NODE22_BIN:$PATH"  # Node >= 22 required; set NODE22_BIN if your default node is older
node scripts/devnet/01-wallets.cjs --faucet
node scripts/devnet/ensure-sol.cjs
node scripts/devnet/02-create-group.cjs
node scripts/devnet/ensure-sol.cjs
npx tsx scripts/devnet/03-holder-positions.ts
echo SETUP_DONE
