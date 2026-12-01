// Read-only: list unresolved, unexpired pm-AMM groups on Devnet.
const { connect, PROGRAM_ID, USDC_MINT } = require("./common.cjs");
const { PmAmmClient } = require("@pm-amm/sdk");
(async () => {
  const c = await connect();
  const cl = PmAmmClient.readOnly(c, PROGRAM_ID, USDC_MINT);
  const groups = await cl.program.account.groupMarket.all();
  const now = Date.now() / 1000;
  console.log("groups total", groups.length);
  for (const g of groups) {
    const a = g.account;
    if (a.resolved || Number(a.endTs) < now) continue;
    const legs = a.legs.slice(0, a.legCount).map(String);
    console.log(g.publicKey.toBase58(), "legs", a.legCount, "end", new Date(Number(a.endTs) * 1000).toISOString(), "auth", a.authority.toBase58(), legs.join(","));
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
