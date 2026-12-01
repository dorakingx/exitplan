#!/usr/bin/env node
// Reusable Devnet funding wallet (shared across projects).
// Key: ~/.config/solana-devnet-funder/keypair.json (mode 600, outside every repo). Ledger: ledger.jsonl next to it.
// Safety: refuses any RPC whose genesis hash is not Devnet; per-transfer cap 0.5 SOL; 24 h cap 3 SOL; keeps a reserve.
//
//   node scripts/devnet/funder.cjs address               # create if missing, print address + balance
//   node scripts/devnet/funder.cjs ensure <pubkey> <minSol> <targetSol> [label]
//        tops <pubkey> up to targetSol when it is below minSol
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } = require("@solana/web3.js");

const RPC = process.env.DEVNET_RPC || "https://api.devnet.solana.com";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const DIR = path.join(os.homedir(), ".config", "solana-devnet-funder");
const KEY = path.join(DIR, "keypair.json");
const LEDGER = path.join(DIR, "ledger.jsonl");
const PER_TRANSFER_MAX = 0.5 * LAMPORTS_PER_SOL;
const DAILY_MAX = 3 * LAMPORTS_PER_SOL;
const RESERVE = 0.01 * LAMPORTS_PER_SOL;

function funder() {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(KEY)) {
    const kp = Keypair.generate();
    fs.writeFileSync(KEY, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  }
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEY, "utf8"))));
}

async function connect() {
  const c = new Connection(RPC, "confirmed");
  const g = await c.getGenesisHash();
  if (g !== DEVNET_GENESIS) throw new Error(`Refusing: RPC genesis ${g} is not Devnet`);
  return c;
}

function spentLast24h() {
  if (!fs.existsSync(LEDGER)) return 0;
  const since = Date.now() - 24 * 3600 * 1000;
  return fs.readFileSync(LEDGER, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    .filter((e) => Date.parse(e.at) >= since).reduce((a, e) => a + e.lamports, 0);
}

async function balanceOf(pubkey) {
  const c = await connect();
  return c.getBalance(new PublicKey(pubkey));
}

/** Top `to` up to target when below min. Returns { funded, lamports, signature?, reason? }. */
async function ensure(to, minSol, targetSol, label = "") {
  const c = await connect();
  const f = funder();
  const dest = new PublicKey(to);
  const have = await c.getBalance(dest);
  const min = Math.round(minSol * LAMPORTS_PER_SOL), target = Math.round(targetSol * LAMPORTS_PER_SOL);
  if (have >= min) return { funded: false, lamports: 0, have, reason: "already funded" };
  const need = target - have;
  if (need > PER_TRANSFER_MAX) throw new Error(`top-up ${need / LAMPORTS_PER_SOL} SOL exceeds per-transfer cap 0.5 SOL`);
  if (spentLast24h() + need > DAILY_MAX) throw new Error("24 h funder cap (3 SOL) would be exceeded");
  const fb = await c.getBalance(f.publicKey);
  if (fb < need + RESERVE + 5000) return { funded: false, lamports: 0, have, reason: `funder has ${fb / LAMPORTS_PER_SOL} SOL, needs ${(need + RESERVE) / LAMPORTS_PER_SOL}` };
  const sig = await sendAndConfirmTransaction(c, new Transaction().add(SystemProgram.transfer({ fromPubkey: f.publicKey, toPubkey: dest, lamports: need })), [f]);
  fs.appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), to, label, lamports: need, signature: sig }) + "\n", { mode: 0o600 });
  return { funded: true, lamports: need, have, signature: sig };
}

module.exports = { funder, ensure, balanceOf, connect };

if (require.main === module) {
  (async () => {
    const [cmd, ...a] = process.argv.slice(2);
    if (cmd === "address") {
      const f = funder();
      const b = await balanceOf(f.publicKey.toBase58());
      console.log(JSON.stringify({ funder: f.publicKey.toBase58(), sol: b / LAMPORTS_PER_SOL, key: KEY }));
    } else if (cmd === "ensure") {
      console.log(JSON.stringify(await ensure(a[0], Number(a[1]), Number(a[2]), a[3] || "")));
    } else {
      console.log("usage: funder.cjs address | ensure <pubkey> <minSol> <targetSol> [label]");
      process.exit(2);
    }
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
