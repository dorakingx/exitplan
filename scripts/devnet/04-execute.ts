// Headless Devnet execution of an ExitPlan plan through the SAME pipeline as the UI:
// prepare (fresh snapshot → search → build → simulate → tune CU → re-simulate exact message → independent verify)
// → sign (test keypair) → identical-message check → persist intent BEFORE send → send → resolve → verify from meta.
// Optional --fail-test: also sends a deliberately failing variant (2nd sell minOut too high, skipPreflight) to show
// on-chain atomic rollback; it costs only the SOL fee.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { DEVNET } from "../../src/chain/config";
import { buildPlanInstructions, compileV0 } from "../../src/chain/builder";
import { type IntentRecord, type KV, resolveIntent, saveIntent, transition, loadIntent, isOpen } from "../../src/chain/intent";
import { assertSameMessage, expectFromPrepared, prepare, statusRpc, verifyFromMeta } from "../../src/app/live";
import type { Constraints } from "../../src/domain/plan";
const require = createRequire(import.meta.url);
const { PmAmmClient } = require("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
const { loadOrCreate, readState } = require("./common.cjs");

const caseFile = process.argv[2];
const failTest = process.argv.includes("--fail-test");
const kase = JSON.parse(fs.readFileSync(caseFile, "utf8"));
const state = readState();
const conn = new Connection(DEVNET.rpc, "confirmed");
const holder: Keypair = loadOrCreate("holder");
const client = PmAmmClient.readOnly(conn, DEVNET.programId, DEVNET.collateralMint);
const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-devnet-${kase.id}`;
const out = path.join(import.meta.dirname, "..", "..", "artifacts", "runs", runId);
fs.mkdirSync(out, { recursive: true });
const J = (o: unknown) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v instanceof PublicKey ? v.toBase58() : v), 2);
const save = (name: string, o: unknown) => fs.writeFileSync(path.join(out, name), J(o));
const u = (x: number) => BigInt(Math.round(x * 1e6));
// File-backed KV so an interrupted run resumes the same intent (never re-signs).
const kvFile = path.join(import.meta.dirname, "..", "..", "artifacts", "runs", "devnet-intents.json");
const kv: KV = {
  get: (k) => (fs.existsSync(kvFile) ? JSON.parse(fs.readFileSync(kvFile, "utf8"))[k] ?? null : null),
  set: (k, v) => { const o = fs.existsSync(kvFile) ? JSON.parse(fs.readFileSync(kvFile, "utf8")) : {}; o[k] = v; fs.writeFileSync(kvFile, JSON.stringify(o, null, 2)); },
  del: () => undefined,
};

const c: Constraints = { requiredCash: u(kase.requiredCash), allowedLoss: Object.fromEntries(Object.entries(kase.allowedLoss as Record<string, number>).map(([k, v]) => [k, u(v)])) };
const group = new PublicKey(state.group);
const w = holder.publicKey.toBase58();
const open = loadIntent(kv, DEVNET.genesisHash, w);
if (isOpen(open)) throw new Error(`open intent ${open!.signature} — resolve it first (never re-signing)`);

const prep = await prepare(conn, client, group, holder.publicKey, c, null);
if (!prep.ok) { save("prepare-failed.json", prep.f); console.log("prepare failed", J(prep.f).slice(0, 2000)); process.exit(2); }
const p = prep.p;
save("prepared.json", {
  case: kase, constraints: c, snapshot: { slot: p.snapshot.contextSlot, clock: p.snapshot.clockUnix, holdings: p.snapshot.holdings, cash: p.snapshot.cash, stateHash: p.snapshot.stateHash },
  plan: p.evaluation.plan, gMin: p.evaluation.gMin, gExpected: p.evaluation.gExpected, deltas: p.evaluation.deltas,
  messageHash: p.messageHash, blockhash: p.blockhash, lastValidBlockHeight: p.lastValidBlockHeight, cuUsed: p.cuUsed, cuLimit: p.cuLimit,
  microLamports: p.microLamports, sizeBytes: p.sizeBytes, ataCreates: p.ataCreates, solCostMaxLamports: p.solCostMaxLamports,
  verify: p.verify, simDeltaErrors: p.simDeltaErrors, simCashDelta: p.simCashDelta, simLogs: p.simLogs, simFallbacks: p.simFallbacks, search: p.searchSummary,
});
console.log("prepared", p.evaluation.plan.id, "G_min", String(p.evaluation.gMin), "CU", p.cuUsed, "/", p.cuLimit, "bytes", p.sizeBytes, "verify", p.verify.ok);

const signed = p.tx; // sign a copy-identical message with the test key
const ref = compileV0(holder.publicKey, [], p.blockhash); void ref;
signed.sign([holder]);
assertSameMessage(prep.p.tx, signed);
const now = new Date().toISOString();
let rec: IntentRecord = {
  version: 1, planId: p.planId, wallet: w, genesisHash: DEVNET.genesisHash, group: group.toBase58(), messageHash: p.messageHash, inputHash: p.inputHash,
  stateHash: p.snapshot.stateHash, blockhash: p.blockhash, lastValidBlockHeight: p.lastValidBlockHeight, status: "signed", createdAt: now, updatedAt: now,
  expect: expectFromPrepared(p), history: [{ at: now, status: "signed" }],
  signature: bs58.encode(signed.signatures[0]), signedTxB64: Buffer.from(signed.serialize()).toString("base64"),
};
saveIntent(kv, rec);
try { await conn.sendRawTransaction(signed.serialize(), { skipPreflight: true, maxRetries: 0 }); rec = transition(rec, "submitted"); }
catch (e) { rec = transition(rec, "unknown", (e as Error).message); }
saveIntent(kv, rec);
console.log("sent", rec.signature, rec.status);
const rpc = statusRpc(conn);
for (let i = 0; i < 60 && isOpen(rec); i++) {
  await new Promise((r) => setTimeout(r, 2000));
  if (rec.status !== "confirmed") { try { await rpc.sendRaw(signed.serialize()); } catch { /* status decides */ } }
  const o = await resolveIntent(rpc, rec);
  if (o.status !== rec.status) { rec = transition(rec, o.status, o.note); saveIntent(kv, rec); console.log(" ->", o.status, o.note); }
}
const meta = rec.status === "confirmed" ? await verifyFromMeta(conn, rec) : null;
save("result.json", { intent: { ...rec, signedTxB64: rec.signedTxB64 ? "[omitted: signed bytes are never written to shared artifacts]" : undefined }, meta, explorer: rec.signature ? DEVNET.explorerTx(rec.signature) : null });
console.log("final", rec.status, meta ? `meta ok=${meta.ok} cash=${meta.cashDelta} fee=${meta.fee} cu=${meta.cu}` : "");

if (failTest && p.evaluation.plan.sells.length >= 1) {
  // Deliberate on-chain failure: same legs/sides as the executed plan at 1/10 size, the LAST sell's minOut set
  // 1,000 mUSDC above anything achievable. Earlier instructions (pairs, first sell) run and must be rolled back.
  const after = await (await import("../../src/chain/snapshot")).readGroupSnapshot(conn, group, holder.publicKey);
  const bad = structuredClone(p.evaluation.plan);
  bad.pairs = bad.pairs.map((_, i) => { const q = after.holdings.yes[i] < after.holdings.no[i] ? after.holdings.yes[i] : after.holdings.no[i]; return q > 0n ? q / 10n : 0n; });
  for (const s of bad.sells) { const h = s.side === "yes" ? after.holdings.yes[s.leg] : after.holdings.no[s.leg]; s.amount = h / 10n; s.minOut = 0n; }
  bad.sells[bad.sells.length - 1].minOut = u(1000);
  const b = await buildPlanInstructions(client, after, bad, { cuLimit: 1_400_000, microLamportsPerCu: 1000 });
  const bh = await conn.getLatestBlockhash("confirmed");
  const tx = compileV0(holder.publicKey, b.instructions, bh.blockhash);
  tx.sign([holder]);
  const pmIdx = tx.message.compiledInstructions.map((ci, i) => (tx.message.staticAccountKeys[ci.programIdIndex].equals(DEVNET.programId) ? i : -1)).filter((i) => i >= 0);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  let st = null as null | { confirmationStatus?: string; err: unknown };
  for (let i = 0; i < 45; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    st = (await conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
    if (st?.confirmationStatus === "finalized") break;
  }
  const t = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const owned = (t?.meta?.preTokenBalances ?? []).filter((x) => x.owner === w);
  const changed = owned.filter((pre) => {
    const post = t!.meta!.postTokenBalances!.find((x) => x.accountIndex === pre.accountIndex);
    return !post || post.uiTokenAmount.amount !== pre.uiTokenAmount.amount;
  });
  const failingIx = (t?.meta?.err as { InstructionError?: [number, unknown] } | null)?.InstructionError?.[0];
  const res = {
    signature: sig, explorer: DEVNET.explorerTx(sig), finality: st?.confirmationStatus, err: t?.meta?.err, fee: t?.meta?.fee,
    pmAmmInstructionIndexes: pmIdx, failingInstructionIndex: failingIx, failedOnLastPmAmmInstruction: failingIx === pmIdx[pmIdx.length - 1],
    earlierPmAmmInstructionsInTx: pmIdx.filter((i) => failingIx !== undefined && i < failingIx).length,
    holderTokenAccountsChecked: owned.length, holderTokenBalancesChanged: changed.length, logsTail: t?.meta?.logMessages?.slice(-4),
  };
  save("fail-test.json", res);
  console.log("fail-test", sig, res.finality, "err", JSON.stringify(res.err), "failing ix", failingIx, "of pm-AMM ixs", JSON.stringify(pmIdx), "holder balances changed", changed.length, "/", owned.length, "fee", res.fee);
}
console.log("run", runId);
