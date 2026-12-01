#!/bin/zsh
# Runs every held-out case once on a fresh fork. Cases were frozen before the first run (see docs/benchmark.md).
cd "$(dirname "$0")/.."
[ -n "${NODE22_BIN:-}" ] && export PATH="$NODE22_BIN:$PATH"  # Node >= 22 required; set NODE22_BIN if your default node is older
for f in benchmarks/cases/h*.json; do
  g=$(node -e 'console.log(require("./'$f'").group)')
  echo "=== $f"
  npx tsx scripts/fork/gate.ts "$g" "$f" 2>&1 | grep -E '^(S0|EXACT|estimate −|FINISHED|independence|ROLLBACK|run)' | cut -c1-600
done
