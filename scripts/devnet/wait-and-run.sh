#!/bin/zsh
# Wait (up to 12 h, polling every 60 s, Devnet only) until the shared funder has ≥ 0.55 SOL,
# then run the full Devnet setup and the first execution case. Output: artifacts/runs/devnet-autorun.log
cd "$(dirname "$0")/../.."
export PATH=/Users/hatanakatomoya/.nvm/versions/node/v22.23.1/bin:$PATH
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
  sleep 60
done
echo "[$(date '+%F %T')] gave up waiting (12 h)" >> $LOG
exit 4
