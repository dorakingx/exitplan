// Holder wallet buys a position in the test group through real pm-AMM swaps:
// YES Alpha, YES Beta, NO Gamma, plus a little NO Alpha (creates redeemable pairs).
// Needs ~0.05 devnet SOL on the holder (ATAs + fees). Records every signature.
import fs from "node:fs";
import { createRequire } from "node:module";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { DEVNET } from "../../src/chain/config";
import { readGroupSnapshot } from "../../src/chain/snapshot";
import { compileV0 } from "../../src/chain/builder";
const require = createRequire(import.meta.url);
const { PmAmmClient } = require("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
const { loadOrCreate, readState, writeState } = require("./common.cjs");

const state = readState();
if ((state.positionTxs ?? []).some((t: { err: unknown }) => !t.err) && !process.argv.includes("--again")) {
  console.log("positions already bought (use --again to buy more)");
  process.exit(0);
}
const conn = new Connection(DEVNET.rpc, "confirmed");
if ((await conn.getGenesisHash()) !== DEVNET.genesisHash) throw new Error("not devnet");
const holder: Keypair = loadOrCreate("holder");
const client = PmAmmClient.readOnly(conn, DEVNET.programId, DEVNET.collateralMint);
const snap = await readGroupSnapshot(conn, new PublicKey(state.group), holder.publicKey);
const buys = JSON.parse(process.argv[2] ?? '[{"leg":0,"side":"yes","usdc":10},{"leg":1,"side":"yes","usdc":10},{"leg":2,"side":"no","usdc":20},{"leg":0,"side":"no","usdc":3}]');
state.positionTxs ??= [];
for (const b of buys) {
  const leg = snap.legs[b.leg];
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 800_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
    createAssociatedTokenAccountIdempotentInstruction(holder.publicKey, leg.userYes, holder.publicKey, leg.yesMint),
    createAssociatedTokenAccountIdempotentInstruction(holder.publicKey, leg.userNo, holder.publicKey, leg.noMint),
    await client.ix.swap({ signer: holder.publicKey, market: leg.market, direction: b.side === "yes" ? "usdcToYes" : "usdcToNo", amountIn: BigInt(Math.round(b.usdc * 1e6)), minOutput: 1n, creatorAuthority: leg.authority }),
  ];
  const bh = await conn.getLatestBlockhash("confirmed");
  const tx = compileV0(holder.publicKey, ixs, bh.blockhash);
  tx.sign([holder]);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  console.log(b, sig, res.value.err ? "ERR " + JSON.stringify(res.value.err) : "ok");
  state.positionTxs.push({ ...b, signature: sig, err: res.value.err, at: new Date().toISOString() });
  writeState(state);
}
const after = await readGroupSnapshot(conn, new PublicKey(state.group), holder.publicKey);
console.log("holdings yes", after.holdings.yes.map(String), "no", after.holdings.no.map(String), "cash", String(after.cash));
void fs;
