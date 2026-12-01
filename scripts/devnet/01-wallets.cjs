// Create dedicated Devnet test wallets (creator = group/market authority, holder = ExitPlan user)
// and fund them from the official pm-AMM devnet faucet (1,000 mUSDC + small SOL drip, 1/wallet/hour).
const { LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { connect, loadOrCreate, USDC_MINT, readState, writeState } = require("./common.cjs");

(async () => {
  const connection = await connect();
  const state = readState();
  for (const name of ["creator", "holder"]) {
    const kp = loadOrCreate(name);
    const pk = kp.publicKey.toBase58();
    state.wallets = { ...(state.wallets || {}), [name]: pk };
    const sol = await connection.getBalance(kp.publicKey);
    let usdc = 0n;
    try { usdc = BigInt((await connection.getTokenAccountBalance(getAssociatedTokenAddressSync(USDC_MINT, kp.publicKey))).value.amount); } catch {}
    console.log(name, pk, "SOL", sol / LAMPORTS_PER_SOL, "mUSDC raw", usdc.toString());
    if (process.argv.includes("--faucet") && usdc < 100_000_000n) {
      const r = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: pk }),
      });
      console.log("  faucet", r.status, await r.text());
    }
  }
  writeState(state);
})().catch((e) => { console.error(e); process.exit(1); });
