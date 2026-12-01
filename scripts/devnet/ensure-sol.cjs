// Make sure this project's test wallets have enough Devnet SOL, funded from the shared funder wallet.
// Creator needs more before the test group exists (market/mint/metadata rent); holder needs ATAs + fees.
const { loadOrCreate, readState } = require("./common.cjs");
const { ensure, funder, balanceOf } = require("./funder.cjs");
(async () => {
  const state = readState();
  const creator = loadOrCreate("creator").publicKey.toBase58();
  const holder = loadOrCreate("holder").publicKey.toBase58();
  const plan = [
    state.group ? [creator, 0.02, 0.05, "exitplan creator"] : [creator, 0.3, 0.4, "exitplan creator (group creation)"],
    [holder, 0.05, 0.1, "exitplan holder"],
  ];
  let short = false;
  for (const [pk, min, target, label] of plan) {
    const r = await ensure(pk, min, target, label);
    console.log(label, JSON.stringify(r));
    if (!r.funded && r.reason !== "already funded") short = true;
  }
  if (short) {
    const f = funder().publicKey.toBase58();
    console.log(`FUNDER_LOW funder=${f} sol=${(await balanceOf(f)) / 1e9}`);
    process.exit(3);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
