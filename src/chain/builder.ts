/**
 * Transaction builder: composes client.ix.* instructions (never client.send.*) into ONE transaction:
 *   [ComputeBudget limit, ComputeBudget price] + [idempotent ATA creates, deduplicated]
 *   + [redeem_pair per leg with pairs > 0] + [swap per sell, YesToUsdc/NoToUsdc, raw amountIn, raw minOutput]
 * ix.* builders take RAW base units (send.* takes human units except swap/redeemPair).
 */
import { ComputeBudgetProgram, PublicKey, type TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import type { PmAmmClient } from "@pm-amm/sdk";
import { DEVNET } from "./config";
import type { GroupSnapshot } from "./snapshot";
import type { Plan } from "../domain/plan";

export interface BuildOptions {
  cuLimit: number;
  microLamportsPerCu: number;
}

export interface BuiltPlan {
  instructions: TransactionInstruction[];
  ataCreates: { owner: string; mint: string; ata: string }[];
}

export async function buildPlanInstructions(client: PmAmmClient, snap: GroupSnapshot, plan: Plan, opt: BuildOptions): Promise<BuiltPlan> {
  const w = snap.wallet;
  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: opt.cuLimit }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: opt.microLamportsPerCu }),
  ];
  const touched = new Set<number>();
  plan.pairs.forEach((q, i) => q > 0n && touched.add(i));
  plan.sells.forEach((s) => touched.add(s.leg));
  const ataCreates: BuiltPlan["ataCreates"] = [];
  const seen = new Set<string>();
  const ensure = (exists: boolean, ata: PublicKey, owner: PublicKey, mint: PublicKey) => {
    if (exists || seen.has(ata.toBase58())) return;
    seen.add(ata.toBase58());
    ataCreates.push({ owner: owner.toBase58(), mint: mint.toBase58(), ata: ata.toBase58() });
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(w, ata, owner, mint));
  };
  if (touched.size > 0) ensure(snap.userUsdcExists, snap.userUsdc, w, DEVNET.collateralMint);
  for (const i of [...touched].sort()) {
    const leg = snap.legs[i];
    ensure(leg.userYesExists, leg.userYes, w, leg.yesMint);
    ensure(leg.userNoExists, leg.userNo, w, leg.noMint);
  }
  if (plan.sells.length > 0) {
    ensure(snap.daoUsdcExists, snap.daoUsdc, DEVNET.protocolDao, DEVNET.collateralMint);
    for (const s of plan.sells) {
      const leg = snap.legs[s.leg];
      if (!leg.authority.equals(w)) ensure(leg.creatorUsdcExists, leg.creatorUsdc, leg.authority, DEVNET.collateralMint);
    }
  }
  for (let i = 0; i < plan.pairs.length; i++) {
    if (plan.pairs[i] <= 0n) continue;
    ixs.push(await client.ix.redeemPair({ signer: w, market: snap.legs[i].market, amount: plan.pairs[i] }));
  }
  for (const s of plan.sells) {
    const leg = snap.legs[s.leg];
    ixs.push(
      await client.ix.swap({
        signer: w,
        market: leg.market,
        direction: s.side === "yes" ? "yesToUsdc" : "noToUsdc",
        amountIn: s.amount,
        minOutput: s.minOut,
        creatorAuthority: leg.authority,
      }),
    );
  }
  return { instructions: ixs, ataCreates };
}

export function compileV0(payer: PublicKey, instructions: TransactionInstruction[], blockhash: string): VersionedTransaction {
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message();
  return new VersionedTransaction(msg);
}

export async function messageHash(tx: VersionedTransaction): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", Uint8Array.from(tx.message.serialize()));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function serializedSize(tx: VersionedTransaction): number {
  return tx.serialize().length;
}
