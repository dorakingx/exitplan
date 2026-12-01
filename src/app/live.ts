/**
 * Live Devnet pipeline: fresh snapshot → re-search → build → simulate (tune CU) → re-simulate the
 * exact message to be signed → independent verification → sign → persist intent → send → resolve →
 * verify from transaction meta.
 */
import { type Connection, PublicKey, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import { CU_LIMIT_CAP, DEVNET, MAINNET_GENESIS, PRIORITY_MICROLAMPORTS_MAX } from "../chain/config";
import { readGroupSnapshot, type GroupSnapshot } from "../chain/snapshot";
import { buildPlanInstructions, compileV0, messageHash, serializedSize } from "../chain/builder";
import { checkSimulatedDeltas, verifyMessage, type VerifyResult } from "../chain/verify";
import { type IntentRecord, type StatusRpc } from "../chain/intent";
import { applyRedeemToSnapshot, pmAmmQuoter } from "../domain/pmamm-quote";
import { fullPairs, runSearch, type SearchResult } from "../domain/search";
import { comparePlans, type Constraints, type Evaluation, type Plan } from "../domain/plan";

export const SLIPPAGE_BPS = 50n;
/** How many ranked candidates may be simulated before giving up (public RPC friendly). */
export const MAX_SIM_CANDIDATES = 5;
export interface SimFallback { planId: string; err: string; logsTail: string[] }
export const ATA_RENT_LAMPORTS = 2_039_280n;
export const BASE_FEE_LAMPORTS = 5_000n;

export class ClusterError extends Error {}

export async function assertDevnet(connection: Connection) {
  const gh = await connection.getGenesisHash();
  if (gh === MAINNET_GENESIS) throw new ClusterError("This RPC is Solana mainnet. ExitPlan only runs on Devnet.");
  if (gh !== DEVNET.genesisHash) throw new ClusterError(`Unknown cluster (genesis ${gh.slice(0, 8)}…). ExitPlan only runs on Devnet.`);
}

export function searchOn(snap: GroupSnapshot, c: Constraints): SearchResult {
  const pairs = fullPairs(snap.holdings);
  const markets = snap.legs.map((l, i) => applyRedeemToSnapshot(l.amm, pairs[i]));
  return runSearch(snap.holdings, c, pmAmmQuoter(markets, snap.clockUnix, SLIPPAGE_BPS));
}

/** Structural identity of a plan: same pairs, same (leg, side) sells, amounts within 1%. minOut is excluded (it moves with time). */
export const planSignature = (p: Plan) => JSON.stringify({ pairs: p.pairs.map(String), sells: p.sells.map((s) => [s.leg, s.side, String(s.amount)]) });
export function samePlanShape(a: Plan, b: Plan): boolean {
  if (a.pairs.length !== b.pairs.length || a.pairs.some((q, i) => q !== b.pairs[i]) || a.sells.length !== b.sells.length) return false;
  return a.sells.every((s, i) => {
    const t = b.sells[i];
    if (s.leg !== t.leg || s.side !== t.side) return false;
    const d = s.amount > t.amount ? s.amount - t.amount : t.amount - s.amount;
    return d * 100n <= (s.amount > t.amount ? s.amount : t.amount);
  });
}

export async function sha256Hex(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Prepared {
  planId: string;
  preparedAt: string;
  evaluation: Evaluation;
  snapshot: GroupSnapshot;
  tx: VersionedTransaction;
  messageHash: string;
  blockhash: string;
  lastValidBlockHeight: number;
  cuLimit: number;
  cuUsed: number;
  microLamports: number;
  sizeBytes: number;
  ataCreates: { owner: string; mint: string; ata: string }[];
  solCostMaxLamports: bigint;
  solBalance: bigint;
  verify: VerifyResult;
  simDeltaErrors: string[];
  simCashDelta: bigint;
  simLogs: string[];
  inputHash: string;
  /** set when the fresh re-search picked a different plan than the one reviewed */
  changedFromReviewed: boolean;
  /** higher-ranked candidates that failed simulation and were skipped (with reasons) */
  simFallbacks: SimFallback[];
  /** baseline vs ExitPlan on THIS snapshot (estimate quoter), for the record */
  searchSummary: { baselineBest: string | null; baselineMaxReduction: string | null; exitplanBest: string | null; exitplanMaxReduction: string | null; candidates: { baseline: number; exitplan: number }; feasible: { baseline: number; exitplan: number }; rule: string };
}

export type PrepareFailure =
  | { kind: "no-plan"; search: SearchResult; snapshot: GroupSnapshot }
  | { kind: "simulation-failed"; err: string; logs: string[]; snapshot: GroupSnapshot; evaluation: Evaluation; attempts: SimFallback[] }
  | { kind: "verify-failed"; errors: string[] }
  | { kind: "sol-insufficient"; need: bigint; have: bigint };

async function simulateExact(connection: Connection, tx: VersionedTransaction, watch: PublicKey[], minContextSlot: number) {
  const r = await connection.simulateTransaction(tx, {
    sigVerify: false,
    replaceRecentBlockhash: false,
    commitment: "confirmed",
    minContextSlot,
    accounts: { encoding: "base64", addresses: watch.map((w) => w.toBase58()) },
  });
  const post = new Map<string, bigint>();
  r.value.accounts?.forEach((a, i) => {
    if (a && a.data) {
      const raw = Buffer.from((a.data as unknown as [string, string])[0], "base64");
      post.set(watch[i].toBase58(), raw.length >= 72 ? raw.readBigUInt64LE(64) : 0n);
    } else post.set(watch[i].toBase58(), 0n);
  });
  return { err: r.value.err, logs: r.value.logs ?? [], units: r.value.unitsConsumed ?? 0, post };
}

async function priorityFee(connection: Connection, accounts: PublicKey[]): Promise<number> {
  try {
    const fees = await connection.getRecentPrioritizationFees({ lockedWritableAccounts: accounts.slice(0, 128) });
    const v = fees.map((f) => f.prioritizationFee).sort((a, b) => a - b);
    const median = v.length ? v[Math.floor(v.length / 2)] : 0;
    return Math.min(PRIORITY_MICROLAMPORTS_MAX, Math.max(1_000, median));
  } catch {
    return 1_000;
  }
}

export async function prepare(
  connection: Connection, cl: PmAmmClient, group: PublicKey, wallet: PublicKey, c: Constraints, reviewedPlan: Plan | null,
): Promise<{ ok: true; p: Prepared } | { ok: false; f: PrepareFailure }> {
  await assertDevnet(connection);
  const snap = await readGroupSnapshot(connection, group, wallet);
  const search = searchOn(snap, c);
  // Ranked feasible candidates (same selection rule); a candidate that fails simulation is recorded and skipped.
  const ranked = search.exitplan.filter((e) => e.feasible && e.plan.kind !== "none").sort(comparePlans).slice(0, MAX_SIM_CANDIDATES);
  if (ranked.length === 0) return { ok: false, f: { kind: "no-plan", search, snapshot: snap } };
  // Cheap SOL pre-check before simulating (a 0-SOL payer would otherwise surface as a raw simulation error).
  const minFee = BASE_FEE_LAMPORTS + 10_000n;
  if (snap.solLamports < minFee) return { ok: false, f: { kind: "sol-insufficient", need: minFee, have: snap.solLamports } };
  const watch = [snap.userUsdc, ...snap.legs.flatMap((l) => [l.userYes, l.userNo])];
  const pre = new Map<string, bigint>([[snap.userUsdc.toBase58(), snap.cash], ...snap.legs.flatMap((l, i) => [[l.userYes.toBase58(), snap.holdings.yes[i]], [l.userNo.toBase58(), snap.holdings.no[i]]] as [string, bigint][])]);
  const writable = [...new Set(snap.legs.flatMap((l) => [l.market.toBase58(), l.vault.toBase58()]))].map((s) => new PublicKey(s));
  const microLamports = await priorityFee(connection, writable);

  const simFallbacks: SimFallback[] = [];
  let ev: Evaluation | undefined;
  let built: Awaited<ReturnType<typeof buildPlanInstructions>> | undefined;
  let bh: { blockhash: string; lastValidBlockHeight: number } | undefined;
  let tx: VersionedTransaction | undefined;
  let sim: Awaited<ReturnType<typeof simulateExact>> | undefined;
  let cuLimit = CU_LIMIT_CAP;
  for (const cand of ranked) {
    // Pass 1: generous CU limit to measure.
    let b = await buildPlanInstructions(cl, snap, cand.plan, { cuLimit: CU_LIMIT_CAP, microLamportsPerCu: microLamports });
    let h = await connection.getLatestBlockhash("confirmed");
    let t = compileV0(wallet, b.instructions, h.blockhash);
    let r = await simulateExact(connection, t, watch, snap.contextSlot);
    if (r.err) { simFallbacks.push({ planId: cand.plan.id, err: JSON.stringify(r.err), logsTail: r.logs.slice(-3) }); continue; }
    // Pass 2: tuned CU limit → message changed → re-simulate the exact message to be signed.
    const lim = Math.min(CU_LIMIT_CAP, Math.ceil(r.units * 1.15));
    b = await buildPlanInstructions(cl, snap, cand.plan, { cuLimit: lim, microLamportsPerCu: microLamports });
    h = await connection.getLatestBlockhash("confirmed");
    t = compileV0(wallet, b.instructions as TransactionInstruction[], h.blockhash);
    r = await simulateExact(connection, t, watch, snap.contextSlot);
    if (r.err) { simFallbacks.push({ planId: cand.plan.id, err: JSON.stringify(r.err), logsTail: r.logs.slice(-3) }); continue; }
    ev = cand; built = b; bh = h; tx = t; sim = r; cuLimit = lim;
    break;
  }
  if (!ev || !built || !bh || !tx || !sim) {
    const last = simFallbacks[simFallbacks.length - 1];
    return { ok: false, f: { kind: "simulation-failed", err: last?.err ?? "unknown", logs: last?.logsTail ?? [], snapshot: snap, evaluation: ranked[0], attempts: simFallbacks } };
  }
  const changed = reviewedPlan !== null && !samePlanShape(ev.plan, reviewedPlan);
  const verify = verifyMessage(tx, snap, ev.plan, c);
  const simDeltaErrors = checkSimulatedDeltas(pre, sim.post, snap, ev.plan, ev.gMin);
  if (!verify.ok || simDeltaErrors.length) return { ok: false, f: { kind: "verify-failed", errors: [...verify.errors, ...simDeltaErrors] } };
  const solCostMaxLamports = BASE_FEE_LAMPORTS + BigInt(Math.ceil((cuLimit * microLamports) / 1e6)) + ATA_RENT_LAMPORTS * BigInt(built.ataCreates.length);
  if (snap.solLamports < solCostMaxLamports) return { ok: false, f: { kind: "sol-insufficient", need: solCostMaxLamports, have: snap.solLamports } };
  const inputHash = await sha256Hex(JSON.stringify({ group: group.toBase58(), wallet: wallet.toBase58(), required: c.requiredCash.toString(), allowed: Object.fromEntries(Object.entries(c.allowedLoss).map(([k, v]) => [k, v.toString()])) }));
  const mh = await messageHash(tx);
  return {
    ok: true,
    p: {
      planId: `${mh.slice(0, 12)}`,
      preparedAt: new Date().toISOString(),
      evaluation: ev, snapshot: snap, tx, messageHash: mh, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight,
      cuLimit, cuUsed: sim.units, microLamports, sizeBytes: serializedSize(tx), ataCreates: built.ataCreates, solCostMaxLamports,
      solBalance: snap.solLamports, verify, simDeltaErrors, simCashDelta: sim.post.get(snap.userUsdc.toBase58())! - snap.cash, simLogs: sim.logs,
      inputHash, changedFromReviewed: changed, simFallbacks,
      searchSummary: {
        baselineBest: search.baselineBest?.plan.id ?? null, baselineMaxReduction: search.baselineBest?.maxReduction.toString() ?? null,
        exitplanBest: search.exitplanBest?.plan.id ?? null, exitplanMaxReduction: search.exitplanBest?.maxReduction.toString() ?? null,
        candidates: { baseline: search.report.candidates.baseline, exitplan: search.report.candidates.exitplan }, feasible: search.report.feasible, rule: search.report.rule.version,
      },
    },
  };
}

/** Wallet must return a signature over the IDENTICAL message. */
export function assertSameMessage(prepared: VersionedTransaction, signed: VersionedTransaction) {
  const a = prepared.message.serialize();
  const b = signed.message.serialize();
  if (a.length !== b.length || a.some((x, i) => x !== b[i])) throw new Error("The wallet returned a different message than the one reviewed. Nothing was sent.");
  if (!signed.signatures[0] || signed.signatures[0].every((x) => x === 0)) throw new Error("The wallet did not sign.");
}

export function statusRpc(connection: Connection): StatusRpc {
  return {
    getGenesisHash: () => connection.getGenesisHash(),
    getSignatureStatus: async (sig) => {
      const r = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
      const v = r.value[0];
      return v ? { err: v.err, confirmationStatus: v.confirmationStatus ?? undefined } : null;
    },
    getFinalizedBlockHeight: () => connection.getBlockHeight("finalized"),
    sendRaw: (bytes) => connection.sendRawTransaction(bytes, { skipPreflight: true, maxRetries: 0 }),
  };
}

export interface MetaCheck {
  ok: boolean;
  err: unknown;
  cashDelta: bigint;
  tokenDeltas: { ata: string; want: bigint; got: bigint }[];
  problems: string[];
  fee: number;
  cu?: number;
  slot: number;
}

/** Verify the outcome from getTransaction meta (pre/post token balances) — not from later wallet balances. */
export async function verifyFromMeta(connection: Connection, r: IntentRecord): Promise<MetaCheck | null> {
  const t = await connection.getTransaction(r.signature!, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!t || !t.meta) return null;
  const keys = t.transaction.message.getAccountKeys().staticAccountKeys.map((k) => k.toBase58());
  const bal = (list: typeof t.meta.preTokenBalances, ata: string) => {
    const idx = keys.indexOf(ata);
    const e = list?.find((b) => b.accountIndex === idx);
    return e ? BigInt(e.uiTokenAmount.amount) : 0n;
  };
  const cashDelta = bal(t.meta.postTokenBalances, r.expect.usdcAta) - bal(t.meta.preTokenBalances, r.expect.usdcAta);
  const tokenDeltas = r.expect.tokenDeltas.map((d) => ({ ata: d.ata, want: BigInt(d.delta), got: bal(t.meta!.postTokenBalances, d.ata) - bal(t.meta!.preTokenBalances, d.ata) }));
  const problems: string[] = [];
  if (t.meta.err) problems.push(`transaction error: ${JSON.stringify(t.meta.err)}`);
  if (cashDelta < BigInt(r.expect.gMin)) problems.push(`mUSDC received ${cashDelta} < guaranteed ${r.expect.gMin}`);
  for (const d of tokenDeltas) if (d.got !== d.want) problems.push(`token delta mismatch on ${d.ata.slice(0, 6)}…`);
  return { ok: problems.length === 0, err: t.meta.err, cashDelta, tokenDeltas, problems, fee: t.meta.fee, cu: t.meta.computeUnitsConsumed ?? undefined, slot: t.slot };
}

export function expectFromPrepared(p: Prepared): IntentRecord["expect"] {
  const tokenDeltas: { ata: string; delta: string }[] = [];
  p.snapshot.legs.forEach((l, i) => {
    let y = -p.evaluation.plan.pairs[i], n = -p.evaluation.plan.pairs[i];
    for (const s of p.evaluation.plan.sells) if (s.leg === i) { if (s.side === "yes") y -= s.amount; else n -= s.amount; }
    if (y !== 0n) tokenDeltas.push({ ata: l.userYes.toBase58(), delta: y.toString() });
    if (n !== 0n) tokenDeltas.push({ ata: l.userNo.toBase58(), delta: n.toString() });
  });
  return { gMin: p.evaluation.gMin.toString(), usdcAta: p.snapshot.userUsdc.toBase58(), tokenDeltas };
}

export const decodeSigned = (b64: string) => VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
