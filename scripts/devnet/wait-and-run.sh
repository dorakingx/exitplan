#!/bin/zsh
# Wait (up to 12 h, polling every 60 s, Devnet only) until the shared funder has ≥ 0.55 SOL,
# then run the full Devnet setup and the first execution case. Output: artifacts/runs/devnet-autorun.log
# Every 4 h it also asks the official pm-AMM devnet faucet to drip SOL to the funder (the faucet drips SOL
# only while its reserve allows; limits 1/wallet/hour, 5/IP/day). The web faucet at faucet.solana.com is never automated.
cd "$(dirname "$0")/../.."
[ -n "${NODE22_BIN:-}" ] && export PATH="$NODE22_BIN:$PATH"  # Node >= 22 required; set NODE22_BIN if your default node is older
LOG=artifacts/runs/devnet-autorun.log
echo "[$(date '+%F %T')] waiting for funder SOL" >> $LOG
for i in {1..720}; do
  SOL=$(node scripts/devnet/funder.cjs address 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).sol)}catch{console.log(0)}})')
  if node -e "process.exit(Number('$SOL') >= 0.55 ? 0 : 1)"; then
    echo "[$(date '+%F %T')] funder has $SOL SOL — starting devnet:run" >> $LOG
    npm run -s devnet:run >> $LOG 2>&1; RC=$?
    echo "[$(date '+%F %T')] devnet:run exit $RC" >> $LOG
    exit $RC
  fi
  if (( i % 240 == 1 )); then
    F=$(node scripts/devnet/funder.cjs address | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).funder))')
    R=$(curl -s -m 30 -X POST https://pm-amm-devnet.vercel.app/api/faucet -H 'content-type: application/json' -d "{\"wallet\":\"$F\"}")
    echo "[$(date '+%F %T')] pm-AMM faucet → funder: $R" >> $LOG
  fi
  sleep 60
done
echo "[$(date '+%F %T')] gave up waiting (12 h)" >> $LOG
exit 4
