// Creator wallet creates a dedicated 3-leg ExitPlan test group (100 mUSDC liquidity per leg).
// Needs ~0.25 devnet SOL on the creator wallet. Idempotent: skips if devnet-state.json already has a group.
const { connect, loadOrCreate, clientFor, readState, writeState } = require("./common.cjs");
(async () => {
  const state = readState();
  if (state.group) { console.log("group exists", state.group); return; }
  const connection = await connect();
  const creator = loadOrCreate("creator");
  const sol = await connection.getBalance(creator.publicKey);
  if (sol < 0.2e9) throw new Error(`creator needs ≥0.2 SOL, has ${sol / 1e9}`);
  const client = clientFor(connection, creator);
  const r = await client.flows.createGroup(
    { name: "ExitPlan test: who wins? (Devnet)", legNames: ["Alpha", "Beta", "Gamma"], durationSecs: 21 * 24 * 3600, budgetPerLegUsdc: 100 },
    (label, step) => console.log(step, label),
  );
  state.group = r.groupPda; state.groupId = r.groupId; state.legMarketIds = r.legMarketIds; state.groupCreatedAt = new Date().toISOString();
  writeState(state);
  console.log("group", r.groupPda);
})().catch((e) => { console.error(e); process.exit(1); });
