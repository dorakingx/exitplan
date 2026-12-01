// After a human funds the creator test wallet with Devnet SOL, move a small amount to the holder test wallet.
const { SystemProgram, Transaction, sendAndConfirmTransaction } = require("@solana/web3.js");
const { connect, loadOrCreate } = require("./common.cjs");
(async () => {
  const c = await connect();
  const creator = loadOrCreate("creator"), holder = loadOrCreate("holder");
  const lamports = Number(process.argv[2] ?? 0.1e9);
  const have = await c.getBalance(creator.publicKey);
  if (have < lamports + 0.25e9) throw new Error(`creator has ${have / 1e9} SOL; keep ≥0.25 SOL for group creation`);
  const sig = await sendAndConfirmTransaction(c, new Transaction().add(SystemProgram.transfer({ fromPubkey: creator.publicKey, toPubkey: holder.publicKey, lamports })), [creator]);
  console.log("funded holder", lamports / 1e9, "SOL", sig);
})().catch((e) => { console.error(e.message); process.exit(1); });
