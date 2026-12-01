import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { Connection, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { DEVNET, MAINNET_GENESIS } from "../src/chain/config";
import type { GroupSnapshot } from "../src/chain/snapshot";
import { buildPlanInstructions, compileV0 } from "../src/chain/builder";
import { verifyMessage } from "../src/chain/verify";
import { assertDevnet, assertSameMessage } from "../src/app/live";
import type { Constraints, Plan } from "../src/domain/plan";

const { PmAmmClient } = createRequire(import.meta.url)("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
const client = PmAmmClient.readOnly(new Connection("http://127.0.0.1:1"), DEVNET.programId, DEVNET.collateralMint);
const pk = () => Keypair.generate().publicKey;
const wallet = pk();
const authority = pk();
const legs = [0, 1, 2].map((i) => {
  const market = PublicKey.findProgramAddressSync([Buffer.from("market"), Buffer.from([i])], DEVNET.programId)[0];
  const yesMint = PublicKey.findProgramAddressSync([Buffer.from("yes_mint"), market.toBuffer()], DEVNET.programId)[0];
  const noMint = PublicKey.findProgramAddressSync([Buffer.from("no_mint"), market.toBuffer()], DEVNET.programId)[0];
  const vault = PublicKey.findProgramAddressSync([Buffer.from("vault"), market.toBuffer()], DEVNET.programId)[0];
  return {
    index: i, market, name: `L${i}`, authority, yesMint, noMint, vault,
    creatorUsdc: getAssociatedTokenAddressSync(DEVNET.collateralMint, authority, true), creatorUsdcExists: true,
    userYes: getAssociatedTokenAddressSync(yesMint, wallet), userNo: getAssociatedTokenAddressSync(noMint, wallet), userYesExists: true, userNoExists: true,
    amm: { lZero: 0n, reserveYes: 0n, reserveNo: 0n, totalLpShares: 0n, lastAccrualTs: 0n, endTs: 0n, resolved: false, vaultAmount: 0n, yesSupply: 0n, noSupply: 0n, unclaimedExcessYes: 0n, unclaimedExcessNo: 0n },
  };
});
const M = 1_000_000n;
const snap: GroupSnapshot = {
  group: pk(), groupName: "g", authority, endTs: 0n, legs, wallet,
  holdings: { yes: [100n * M, 100n * M, 0n], no: [10n * M, 0n, 100n * M] }, cash: 0n,
  userUsdc: getAssociatedTokenAddressSync(DEVNET.collateralMint, wallet), userUsdcExists: true,
  daoUsdc: getAssociatedTokenAddressSync(DEVNET.collateralMint, DEVNET.protocolDao, true), daoUsdcExists: true,
  solLamports: 10n ** 9n, clockUnix: 0n, contextSlot: 0, tokenDecimals: 6, stateHash: "x",
};
// Matches the synthetic shape: target 20, limits 20/20/0/10. Plan: pairs 10 on leg 0 + sell 30 YES A, 30 YES B.
const c: Constraints = { requiredCash: 20n * M, allowedLoss: { "win:0": 25n * M, "win:1": 25n * M, "win:2": 0n, cancel: 10n * M } };
const plan: Plan = {
  id: "t", kind: "sell2", pairs: [10n * M, 0n, 0n],
  sells: [
    { leg: 0, side: "yes", amount: 20n * M, minOut: 6n * M, expectedOut: 6n * M, feeEstimate: 0n },
    { leg: 1, side: "yes", amount: 20n * M, minOut: 6n * M, expectedOut: 6n * M, feeEstimate: 0n },
  ],
};
async function built() {
  const b = await buildPlanInstructions(client, snap, plan, { cuLimit: 1_200_000, microLamportsPerCu: 1000 });
  return compileV0(wallet, b.instructions, "11111111111111111111111111111111");
}
const swapIdx = (tx: VersionedTransaction, n: number) => tx.message.compiledInstructions.filter((ci) => tx.message.staticAccountKeys[ci.programIdIndex].equals(DEVNET.programId) && ci.data.length === 25)[n];

describe("independent message verification", () => {
  it("accepts the correct transaction", async () => {
    const v = verifyMessage(await built(), snap, plan, c);
    expect(v.errors).toEqual([]);
    expect(v.decodedGMin).toBe(10n * M + 12n * M);
  });
  it("rejects a flipped sell direction (YES→NO)", async () => {
    const tx = await built();
    swapIdx(tx, 0).data[8] = 3;
    expect(verifyMessage(tx, snap, plan, c).ok).toBe(false);
  });
  it("rejects a changed amount", async () => {
    const tx = await built();
    new DataView(swapIdx(tx, 1).data.buffer, swapIdx(tx, 1).data.byteOffset).setBigUint64(9, 21n * M, true);
    expect(verifyMessage(tx, snap, plan, c).ok).toBe(false);
  });
  it("rejects a lowered minOut that breaks the constraint", async () => {
    const tx = await built();
    new DataView(swapIdx(tx, 1).data.buffer, swapIdx(tx, 1).data.byteOffset).setBigUint64(17, 1n, true);
    const v = verifyMessage(tx, snap, plan, c);
    expect(v.ok).toBe(false);
    expect(v.errors.join(" ")).toMatch(/differs from plan|difference constraint/);
  });
  it("rejects a swapped leg (market account of another leg)", async () => {
    const tx = await built();
    const ci = swapIdx(tx, 1);
    const otherMarket = tx.message.staticAccountKeys.findIndex((k) => k.equals(legs[0].market));
    ci.accountKeyIndexes[1] = otherMarket;
    expect(verifyMessage(tx, snap, plan, c).ok).toBe(false);
  });
  it("rejects when the plan itself is wrong but the builder followed it (decoded constraint)", async () => {
    const bad: Plan = { ...plan, sells: [{ ...plan.sells[0], leg: 2, side: "no", amount: 40n * M, minOut: 20n * M }] };
    const b = await buildPlanInstructions(client, snap, bad, { cuLimit: 1_200_000, microLamportsPerCu: 1000 });
    const v = verifyMessage(compileV0(wallet, b.instructions, "11111111111111111111111111111111"), snap, bad, c);
    expect(v.ok).toBe(false); // selling NO C breaks the cancel / C-wins limits
  });
  it("rejects a foreign fee payer and excessive priority fee", async () => {
    const b = await buildPlanInstructions(client, snap, plan, { cuLimit: 1_200_000, microLamportsPerCu: 5_000_000 });
    expect(verifyMessage(compileV0(wallet, b.instructions, "11111111111111111111111111111111"), snap, plan, c).errors.join(" ")).toMatch(/priority fee/);
    const other = pk();
    expect(verifyMessage(compileV0(other, b.instructions, "11111111111111111111111111111111"), snap, plan, c).errors.join(" ")).toMatch(/fee payer/);
  });
  it("detects a message changed after review", async () => {
    const a = await built();
    const b = await built();
    swapIdx(b, 0).data[9] ^= 1;
    expect(() => assertSameMessage(a, b)).toThrow();
  });
});

describe("cluster boundary", () => {
  it("refuses mainnet and unknown clusters", async () => {
    await expect(assertDevnet({ getGenesisHash: async () => MAINNET_GENESIS } as unknown as Connection)).rejects.toThrow(/mainnet/);
    await expect(assertDevnet({ getGenesisHash: async () => "abc" } as unknown as Connection)).rejects.toThrow(/Unknown cluster/);
    await expect(assertDevnet({ getGenesisHash: async () => DEVNET.genesisHash } as unknown as Connection)).resolves.toBeUndefined();
  });
});
