/**
 * Technical gate on a local fork (fixed snapshot, identical state for baseline and ExitPlan).
 *   1. clone a Devnet group + the real pm-AMM program into LiteSVM
 *   2. a local holder acquires positions through REAL program swaps (no fabricated outcome tokens)
 *   3. freeze snapshot S0; search with the off-chain estimate; also re-run with EXACT per-sell outputs
 *   4. build finished transactions (ATAs + all pairs + sells), verify independently, simulate
 *   5. atomic rollback check, ATA-missing case, size/CU measurement
 * Usage: npx tsx scripts/fork/gate.ts <group> <caseFile.json>
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
const gitCommit = execFileSync("git", ["rev-parse", "HEAD"]).toString().trim();
const gitDirty = execFileSync("git", ["status", "--porcelain", "src", "scripts"]).toString().trim().length > 0;
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { AccountLayout, createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { createRequire } from "node:module";
const { PmAmmClient } = createRequire(import.meta.url)("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
import { DEVNET } from "../../src/chain/config";
import { readGroupSnapshot, type GroupSnapshot } from "../../src/chain/snapshot";
import { buildPlanInstructions, compileV0, messageHash, serializedSize } from "../../src/chain/builder";
import { checkSimulatedDeltas, verifyMessage } from "../../src/chain/verify";
import { applyRedeemToSnapshot, pmAmmQuoter, yesPrice } from "../../src/domain/pmamm-quote";
import { runSearch, fullPairs, type SearchResult } from "../../src/domain/search";
import { type Constraints, type Evaluation, type Plan } from "../../src/domain/plan";
import type { Quoter, QuoteResult } from "../../src/domain/quote";
import { cloneFromDevnet, groupAccountKeys, loadFork, setUnix, simulate, svmConnection, tokenBalance, type ForkSnapshotFile } from "./fork";
import type { LiteSVM } from "litesvm";

const groupArg = process.argv[2];
const caseFile = process.argv[3];
if (!groupArg || !caseFile) throw new Error("usage: gate.ts <group> <case.json>");
const kase = JSON.parse(fs.readFileSync(caseFile, "utf8"));
const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${kase.id}`;
const outDir = path.join(import.meta.dirname, "..", "..", "artifacts", "runs", runId);
fs.mkdirSync(outDir, { recursive: true });
const log: string[] = [];
const say = (...a: unknown[]) => { const s = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v)))).join(" "); log.push(s); console.log(s); };
const J = (o: unknown) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v instanceof PublicKey ? v.toBase58() : v), 2);
const u = (x: number) => BigInt(Math.round(x * 1e6));

const devnet = new Connection(DEVNET.rpc, "confirmed");
const group = new PublicKey(groupArg);

// ---------- 1. clone ----------
let base: ForkSnapshotFile;
const baseFile = path.join(outDir, "devnet-clone.json");
base = await cloneFromDevnet(devnet, await groupAccountKeys(devnet, group));
fs.writeFileSync(baseFile, J(base));
say("cloned slot", base.slot, "clock", base.clockUnix, "programData sha256", base.programDataSha256, "deploySlot", base.programDataSlot);

const svm = loadFork(base);
const conn = svmConnection(svm);
const client = PmAmmClient.readOnly(conn, DEVNET.programId, DEVNET.collateralMint);
const seedKp = (label: string) => Keypair.fromSeed(crypto.createHash("sha256").update(`exitplan-fork:${label}`).digest());
const holder = seedKp("holder");
const holder2 = seedKp("holder2");

function send(svm: LiteSVM, payer: Keypair, ixs: TransactionInstruction[]) {
  const tx = compileV0(payer.publicKey, ixs, svm.latestBlockhash());
  tx.sign([payer]);
  const r = svm.sendTransaction(tx);
  if ("err" in r && typeof (r as { err?: unknown }).err === "function") throw new Error(`fork tx failed: ${JSON.stringify((r as { err: () => unknown }).err())}\n${(r as { meta: () => { logs: () => string[] } }).meta().logs().join("\n")}`);
  return r;
}
function setUsdc(owner: PublicKey, amount: bigint) {
  const ata = getAssociatedTokenAddressSync(DEVNET.collateralMint, owner);
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode({ mint: DEVNET.collateralMint, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, data);
  svm.setAccount(ata, { lamports: 2_039_280, owner: TOKEN_PROGRAM_ID, executable: false, data, rentEpoch: 0 });
}

// ---------- 2. acquire positions via real swaps ----------
svm.airdrop(holder.publicKey, 10_000_000_000n);
svm.airdrop(holder2.publicKey, 10_000_000_000n);
setUsdc(holder.publicKey, u(1000)); // fork-only collateral balance (mUSDC mint authority is not ours)
const pre0 = await readGroupSnapshot(conn, group, holder.publicKey);
for (const b of kase.buys as { leg: number; side: "yes" | "no"; usdc: number }[]) {
  const leg = pre0.legs[b.leg];
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(holder.publicKey, leg.userYes, holder.publicKey, leg.yesMint),
    createAssociatedTokenAccountIdempotentInstruction(holder.publicKey, leg.userNo, holder.publicKey, leg.noMint),
    await client.ix.swap({ signer: holder.publicKey, market: leg.market, direction: b.side === "yes" ? "usdcToYes" : "usdcToNo", amountIn: u(b.usdc), minOutput: 1n, creatorAuthority: leg.authority }),
  ];
  send(svm, holder, ixs);
}
setUnix(svm, svm.getClock().unixTimestamp + BigInt(kase.advanceSecs ?? 120));

// holder2: receives only YES tokens by transfer (no NO ATA, no mUSDC ATA) — ATA-missing case
if (kase.holder2) {
  for (const t of kase.holder2 as { leg: number; amount: number }[]) {
    const leg = pre0.legs[t.leg];
    const dst = getAssociatedTokenAddressSync(leg.yesMint, holder2.publicKey);
    send(svm, holder, [
      createAssociatedTokenAccountIdempotentInstruction(holder.publicKey, dst, holder2.publicKey, leg.yesMint),
      createTransferInstruction(leg.userYes, dst, holder.publicKey, u(t.amount)),
    ]);
  }
}

// ---------- 3. freeze S0 and search ----------
const S0 = await readGroupSnapshot(conn, group, holder.publicKey);
say("S0 holdings yes", S0.holdings.yes, "no", S0.holdings.no, "cash", S0.cash, "clock", S0.clockUnix, "prices", S0.legs.map((l) => yesPrice(l.amm, S0.clockUnix)?.toFixed(4)));
const constraints: Constraints = {
  requiredCash: u(kase.requiredCash),
  allowedLoss: Object.fromEntries(Object.entries(kase.allowedLoss as Record<string, number>).map(([k, v]) => [k, u(v)])),
};
const slippageBps = BigInt(kase.slippageBps ?? 50);

function postRedeemMarkets(s: GroupSnapshot) {
  const pairs = fullPairs(s.holdings);
  return s.legs.map((l, i) => applyRedeemToSnapshot(l.amm, pairs[i]));
}
const estQuoter = pmAmmQuoter(postRedeemMarkets(S0), S0.clockUnix, slippageBps);
const est = runSearch(S0.holdings, constraints, estQuoter);

// EXACT quoter: simulate [redeem all pairs + one sell, minOut 0] on S0; net = collateral delta − R.
// Synchronous: one instruction template per token (built once via client.ix.*), amountIn patched in
// the fixed swap layout (disc 8 | direction 1 | amount_in u64 @9 | min_output u64 @17).
const pairsS0 = fullPairs(S0.holdings);
const R0 = pairsS0.reduce((a, b) => a + b, 0n);
let exactSims = 0;
const exactCache = new Map<string, QuoteResult>();
const templates = new Map<string, TransactionInstruction[]>();
for (let i = 0; i < S0.legs.length; i++) for (const side of ["yes", "no"] as const) {
  const plan: Plan = { id: "probe", kind: "sell1", pairs: pairsS0, sells: [{ leg: i, side, amount: 1n, minOut: 0n, expectedOut: 0n, feeEstimate: 0n }] };
  templates.set(`${i}:${side}`, (await buildPlanInstructions(client, S0, plan, { cuLimit: 1_400_000, microLamportsPerCu: 0 })).instructions);
}
function exactSellSync(leg: number, side: "yes" | "no", amount: bigint): QuoteResult {
  const key = `${leg}:${side}:${amount}`;
  const hit = exactCache.get(key);
  if (hit) return hit;
  const ixs = templates.get(`${leg}:${side}`)!.map((ix) => ({ ...ix, data: Buffer.from(ix.data) }));
  const swapIx = ixs[ixs.length - 1];
  swapIx.data.writeBigUInt64LE(amount, 9);
  swapIx.data.writeBigUInt64LE(0n, 17);
  const tx = compileV0(holder.publicKey, ixs as TransactionInstruction[], svm.latestBlockhash());
  tx.sign([holder]);
  exactSims++;
  const sim = simulate(svm, tx, [S0.userUsdc]);
  let r: QuoteResult;
  if (!sim.ok) r = { ok: false, reason: `sim: ${sim.err}` };
  else {
    const net = sim.post.get(S0.userUsdc.toBase58())! - S0.cash - R0;
    const gross = (net * 10_000n) / 9_800n; // informational only
    r = net > 0n ? { ok: true, netOut: net, grossOut: gross, fee: gross - net } : { ok: false, reason: "zero output" };
  }
  exactCache.set(key, r);
  return r;
}
const exactSell = async (leg: number, side: "yes" | "no", amount: bigint) => exactSellSync(leg, side, amount);
const syncExact: Quoter = { name: "exact LiteSVM simulation on S0 (minOut = exact net)", slippageBps: 0n, quoteSell: exactSellSync };
const exact: SearchResult = runSearch(S0.holdings, constraints, syncExact);

// estimate accuracy on every touched point
const errs: number[] = [];
let estAboveExact = 0;
for (const k of exactCache.keys()) {
  const [l, sd, a] = k.split(":");
  const e = estQuoter.quoteSell(Number(l), sd as "yes" | "no", BigInt(a));
  const x = exactCache.get(k)!;
  if (e.ok && x.ok) { errs.push(Number(e.netOut - x.netOut)); if (e.netOut > x.netOut) estAboveExact++; }
}
const absErr = errs.map(Math.abs).sort((a, b) => a - b);

const summarize = (e?: Evaluation) => e && ({ id: e.plan.id, gMin: e.gMin, gExpected: e.gExpected, maxReduction: e.maxReduction, deltas: e.deltas.map((d) => [d.state, d.minDelta, d.allowed]), fee: e.feeEstimate });
say("ESTIMATE search", { report: { ...est.report, rule: undefined }, baselineBest: summarize(est.baselineBest), exitplanBest: summarize(est.exitplanBest) });
say("EXACT search", { candidates: exact.report.candidates, feasible: exact.report.feasible, baselineBest: summarize(exact.baselineBest), exitplanBest: summarize(exact.exitplanBest), exactSims });
say("estimate − exact net (raw units): n", errs.length, "median|err|", absErr[Math.floor(absErr.length / 2)], "max|err|", absErr[absErr.length - 1], "estimate>exact count", estAboveExact);

// ---------- 4. finished transactions ----------
async function finished(e: Evaluation | undefined, label: string, snap: GroupSnapshot, kp: Keypair) {
  if (!e) { say(label, "no feasible plan"); return undefined; }
  const b = await buildPlanInstructions(client, snap, e.plan, { cuLimit: 1_400_000, microLamportsPerCu: 1000 });
  const tx = compileV0(kp.publicKey, b.instructions, svm.latestBlockhash());
  const v = verifyMessage(tx, snap, e.plan, constraints);
  tx.sign([kp]);
  const watch = [snap.userUsdc, ...snap.legs.flatMap((l) => [l.userYes, l.userNo])];
  const pre = new Map(watch.map((w) => [w.toBase58(), tokenBalance(svm, w) ?? 0n]));
  const sim = simulate(svm, tx, watch);
  const deltaErrs = sim.ok ? checkSimulatedDeltas(pre, sim.post, snap, e.plan, e.gMin) : ["simulation failed"];
  const cash = sim.ok ? sim.post.get(snap.userUsdc.toBase58())! - pre.get(snap.userUsdc.toBase58())! : 0n;
  const out = { label, plan: e.plan.id, size: serializedSize(tx), ixCount: b.instructions.length, ataCreates: b.ataCreates.length, verify: { ok: v.ok, errors: v.errors }, sim: { ok: sim.ok, err: sim.err, cu: sim.cu }, simCashDelta: cash, gMin: e.gMin, deltaErrs, messageHash: await messageHash(tx) };
  say("FINISHED", out);
  fs.writeFileSync(path.join(outDir, `sim-${label}.log`), sim.logs.join("\n"));
  return { tx, sim, out, b };
}
const fEstExit = await finished(est.exitplanBest, "estimate-exitplan", S0, holder);
const fEstBase = await finished(est.baselineBest, "estimate-baseline", S0, holder);

// Independence: 2-sell actual = R + sum of single exact outputs?
if (fEstExit && est.exitplanBest!.plan.sells.length === 2) {
  const [a, bb] = est.exitplanBest!.plan.sells;
  const xa = await exactSell(a.leg, a.side, a.amount), xb = await exactSell(bb.leg, bb.side, bb.amount);
  if (xa.ok && xb.ok) say("independence: combined", fEstExit.out.simCashDelta, "vs R+single+single", R0 + xa.netOut + xb.netOut);
}

// ---------- 5. rollback: second sell's minOut = exact + 1 → whole tx must fail, nothing changes ----------
if (est.exitplanBest && est.exitplanBest.plan.sells.length === 2) {
  const p = structuredClone(est.exitplanBest.plan);
  const s2 = p.sells[1];
  const x2 = await exactSell(s2.leg, s2.side, s2.amount);
  if (x2.ok) s2.minOut = x2.netOut + 1n;
  const b = await buildPlanInstructions(client, S0, p, { cuLimit: 1_400_000, microLamportsPerCu: 1000 });
  const tx = compileV0(holder.publicKey, b.instructions, svm.latestBlockhash());
  tx.sign([holder]);
  const watch = [S0.userUsdc, ...S0.legs.flatMap((l) => [l.userYes, l.userNo])];
  const before = watch.map((w) => tokenBalance(svm, w));
  const lamBefore = svm.getBalance(holder.publicKey);
  const r = svm.sendTransaction(tx);
  const failed = typeof (r as { err?: unknown }).err === "function";
  const after = watch.map((w) => tokenBalance(svm, w));
  const lamAfter = svm.getBalance(holder.publicKey);
  say("ROLLBACK", { failed, err: failed ? String((r as { toString: () => string }).toString()).slice(0, 300) : null, tokenBalancesUnchanged: J(before) === J(after), solFeeCharged: (lamBefore ?? 0n) - (lamAfter ?? 0n) });
}

// ---------- 6. ATA-missing case (holder2 has only YES ATAs) ----------
if (kase.holder2) {
  const S2 = await readGroupSnapshot(conn, group, holder2.publicKey);
  const c2: Constraints = { requiredCash: u(kase.holder2Required ?? 1), allowedLoss: Object.fromEntries(Object.keys(constraints.allowedLoss).map((k) => [k, u(1000)])) };
  const q2 = pmAmmQuoter(postRedeemMarkets(S2), S2.clockUnix, slippageBps);
  const r2 = runSearch(S2.holdings, c2, q2);
  const best = r2.exitplanBest;
  if (best) {
    const b = await buildPlanInstructions(client, S2, best.plan, { cuLimit: 1_400_000, microLamportsPerCu: 1000 });
    const tx = compileV0(holder2.publicKey, b.instructions, svm.latestBlockhash());
    const v = verifyMessage(tx, S2, best.plan, c2);
    tx.sign([holder2]);
    const sim = simulate(svm, tx, [S2.userUsdc]);
    say("ATA-MISSING", { plan: best.plan.id, ataCreates: b.ataCreates, size: serializedSize(tx), verify: v.ok ? "ok" : v.errors, sim: { ok: sim.ok, err: sim.err, cu: sim.cu } });
  } else say("ATA-MISSING no plan", r2.report.rejectReasons);
}

fs.writeFileSync(path.join(outDir, "result.json"), J({
  runId, gitCommit, gitDirty, case: kase, group: groupArg, cloneSlot: base.slot, programDataSha256: base.programDataSha256,
  S0: { holdings: S0.holdings, cash: S0.cash, clockUnix: S0.clockUnix, stateHash: S0.stateHash },
  constraints, estimate: { report: est.report, baselineBest: summarize(est.baselineBest), exitplanBest: summarize(est.exitplanBest) },
  exact: { report: exact.report, baselineBest: summarize(exact.baselineBest), exitplanBest: summarize(exact.exitplanBest), sims: exactSims },
  estimateError: { n: errs.length, medianAbs: absErr[Math.floor(absErr.length / 2)], maxAbs: absErr[absErr.length - 1], estAboveExact },
  finished: { exitplan: fEstExit?.out, baseline: fEstBase?.out },
}));
fs.writeFileSync(path.join(outDir, "log.txt"), log.join("\n"));
say("run", runId);
