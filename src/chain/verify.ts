/**
 * Independent verification of a compiled transaction message against the plan and the snapshot.
 * Deliberately does NOT reuse the builder or the Anchor coder: it parses raw instruction bytes,
 * re-derives every expected account from the snapshot, rebuilds R / D / m_i from the decoded
 * instructions and re-runs the difference constraint on those decoded values.
 */
import { ComputeBudgetProgram, PublicKey, SystemProgram, type VersionedTransaction } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CU_LIMIT_CAP, DEVNET, DISC, PRIORITY_MICROLAMPORTS_MAX } from "./config";
import type { GroupSnapshot } from "./snapshot";
import { type Constraints, type Plan, type SellStep, evaluatePlan } from "../domain/plan";

export interface DecodedSwap { leg: number; direction: number; amountIn: bigint; minOut: bigint }
export interface DecodedRedeem { leg: number; amount: bigint }
export interface VerifyResult {
  ok: boolean;
  errors: string[];
  swaps: DecodedSwap[];
  redeems: DecodedRedeem[];
  cuLimit?: number;
  microLamports?: bigint;
  decodedGMin: bigint;
}

const u64 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset + o, 8).getBigUint64(0, true);
const startsWith = (a: Uint8Array, p: Uint8Array) => a.length >= p.length && p.every((x, i) => a[i] === x);

export function verifyMessage(tx: VersionedTransaction, snap: GroupSnapshot, plan: Plan, c: Constraints): VerifyResult {
  const errors: string[] = [];
  const msg = tx.message;
  if (msg.addressTableLookups.length > 0) errors.push("address lookup tables are not expected");
  const keys = msg.staticAccountKeys;
  const k = (i: number) => keys[i];
  if (!k(0).equals(snap.wallet)) errors.push("fee payer is not the connected wallet");
  if (msg.header.numRequiredSignatures !== 1) errors.push("exactly one signer (the wallet) is expected");

  const legByMarket = new Map(snap.legs.map((l) => [l.market.toBase58(), l]));
  const swaps: DecodedSwap[] = [];
  const redeems: DecodedRedeem[] = [];
  let cuLimit: number | undefined;
  let microLamports: bigint | undefined;

  for (const ci of msg.compiledInstructions) {
    const pid = k(ci.programIdIndex);
    const acc = ci.accountKeyIndexes.map(k);
    const data = ci.data;
    if (pid.equals(ComputeBudgetProgram.programId)) {
      if (data[0] === 2) cuLimit = new DataView(data.buffer, data.byteOffset + 1, 4).getUint32(0, true);
      else if (data[0] === 3) microLamports = u64(data, 1);
      else errors.push(`unexpected compute-budget instruction ${data[0]}`);
      continue;
    }
    if (pid.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) {
      // CreateIdempotent = 1: [payer, ata, owner, mint, system, token]
      if (data.length !== 1 || data[0] !== 1) { errors.push("only idempotent ATA creation is allowed"); continue; }
      const [payer, ata, owner, mint, sys, tok] = acc;
      if (!payer.equals(snap.wallet)) errors.push("ATA payer is not the wallet");
      if (!sys.equals(SystemProgram.programId) || !tok.equals(TOKEN_PROGRAM_ID)) errors.push("ATA create program accounts wrong");
      if (!getAssociatedTokenAddressSync(mint, owner, true).equals(ata)) errors.push("ATA address does not derive from owner+mint");
      const allowedOwner = owner.equals(snap.wallet) || owner.equals(DEVNET.protocolDao) || snap.legs.some((l) => l.authority.equals(owner));
      const allowedMint = mint.equals(DEVNET.collateralMint) || snap.legs.some((l) => l.yesMint.equals(mint) || l.noMint.equals(mint));
      if (!allowedOwner || !allowedMint) errors.push(`unexpected ATA create for ${owner.toBase58()}/${mint.toBase58()}`);
      if (!owner.equals(snap.wallet) && !mint.equals(DEVNET.collateralMint)) errors.push("only collateral ATAs may be created for third parties");
      continue;
    }
    if (!pid.equals(DEVNET.programId)) { errors.push(`unexpected program ${pid.toBase58()}`); continue; }
    const leg = legByMarket.get(acc[1]?.toBase58() ?? "");
    if (!leg) { errors.push("pm-AMM instruction for a market outside this group"); continue; }
    const userUsdc = getAssociatedTokenAddressSync(DEVNET.collateralMint, snap.wallet);
    const userYes = getAssociatedTokenAddressSync(leg.yesMint, snap.wallet);
    const userNo = getAssociatedTokenAddressSync(leg.noMint, snap.wallet);
    const expectCommon = (want: PublicKey[], got: PublicKey[], label: string) =>
      want.forEach((w, i) => { if (!got[i] || !got[i].equals(w)) errors.push(`${label}: account #${i} mismatch`); });
    if (startsWith(data, DISC.swap)) {
      if (data.length !== 8 + 1 + 8 + 8) { errors.push("swap data length"); continue; }
      const direction = data[8];
      const amountIn = u64(data, 9);
      const minOut = u64(data, 17);
      if (direction !== 2 && direction !== 3) errors.push(`swap direction ${direction} is not a sell (YesToUsdc=2, NoToUsdc=3)`);
      const creatorExpected = leg.authority.equals(snap.wallet) ? DEVNET.programId : getAssociatedTokenAddressSync(DEVNET.collateralMint, leg.authority, true);
      expectCommon(
        [snap.wallet, leg.market, DEVNET.collateralMint, leg.yesMint, leg.noMint, leg.vault, userUsdc, userYes, userNo,
          getAssociatedTokenAddressSync(DEVNET.collateralMint, DEVNET.protocolDao, true), creatorExpected, TOKEN_PROGRAM_ID],
        acc, `swap leg ${leg.index}`,
      );
      swaps.push({ leg: leg.index, direction, amountIn, minOut });
    } else if (startsWith(data, DISC.redeemPair)) {
      if (data.length !== 16) { errors.push("redeem data length"); continue; }
      expectCommon([snap.wallet, leg.market, DEVNET.collateralMint, leg.yesMint, leg.noMint, leg.vault, userYes, userNo, userUsdc, TOKEN_PROGRAM_ID], acc, `redeem leg ${leg.index}`);
      redeems.push({ leg: leg.index, amount: u64(data, 8) });
    } else errors.push("unexpected pm-AMM instruction");
  }

  if (cuLimit === undefined || cuLimit > CU_LIMIT_CAP) errors.push("compute unit limit missing or above cap");
  if (microLamports === undefined || microLamports > BigInt(PRIORITY_MICROLAMPORTS_MAX)) errors.push("priority fee missing or above cap");

  // Compare decoded instructions with the plan.
  const n = snap.legs.length;
  const decodedPairs = Array.from({ length: n }, () => 0n);
  for (const r of redeems) decodedPairs[r.leg] += r.amount;
  plan.pairs.forEach((q, i) => { if (q !== decodedPairs[i]) errors.push(`pair amount on leg ${i}: plan ${q} vs tx ${decodedPairs[i]}`); });
  if (swaps.length !== plan.sells.length) errors.push(`sell count: plan ${plan.sells.length} vs tx ${swaps.length}`);
  plan.sells.forEach((s, i) => {
    const d = swaps[i];
    if (!d) return;
    const wantDir = s.side === "yes" ? 2 : 3;
    if (d.leg !== s.leg || d.direction !== wantDir || d.amountIn !== s.amount || d.minOut !== s.minOut)
      errors.push(`sell #${i} differs from plan (leg/direction/amount/minOut)`);
  });

  // Re-run the difference constraint on DECODED values only.
  const decodedSells: SellStep[] = swaps.map((d) => ({ leg: d.leg, side: d.direction === 2 ? "yes" : "no", amount: d.amountIn, minOut: d.minOut, expectedOut: d.minOut, feeEstimate: 0n }));
  const ev = evaluatePlan({ id: "decoded", kind: plan.kind, pairs: decodedPairs, sells: decodedSells }, snap.holdings, c);
  if (!ev.feasible) errors.push(`decoded transaction fails the difference constraint: ${ev.rejectReasons.join("; ")}`);
  return { ok: errors.length === 0, errors, swaps, redeems, cuLimit, microLamports, decodedGMin: ev.gMin };
}

/** Compare simulated post token balances with the decoded plan: collateral ≥ G_min, outcome tokens exactly −D. */
export function checkSimulatedDeltas(
  pre: Map<string, bigint>, post: Map<string, bigint>, snap: GroupSnapshot, plan: Plan, gMin: bigint,
): string[] {
  const errs: string[] = [];
  const d = (a: PublicKey) => (post.get(a.toBase58()) ?? 0n) - (pre.get(a.toBase58()) ?? 0n);
  const cashDelta = d(snap.userUsdc);
  if (cashDelta < gMin) errs.push(`simulated collateral gain ${cashDelta} < G_min ${gMin}`);
  snap.legs.forEach((leg, i) => {
    let wantYes = -plan.pairs[i];
    let wantNo = -plan.pairs[i];
    for (const s of plan.sells) if (s.leg === i) { if (s.side === "yes") wantYes -= s.amount; else wantNo -= s.amount; }
    if (d(leg.userYes) !== wantYes) errs.push(`leg ${i} YES delta ${d(leg.userYes)} ≠ ${wantYes}`);
    if (d(leg.userNo) !== wantNo) errs.push(`leg ${i} NO delta ${d(leg.userNo)} ≠ ${wantNo}`);
  });
  return errs;
}
