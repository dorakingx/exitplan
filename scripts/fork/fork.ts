/**
 * Local fork of Devnet state in LiteSVM (litesvm 0.8.0, web3.js v1 API).
 * Clones the real pm-AMM program bytes (from its ProgramData account) and every account a group
 * needs, pins the Clock to the snapshot's unix time, and exposes a minimal Connection-like adapter
 * so the app's snapshot reader / builder / verifier run unchanged against the fork.
 * Fork results are NOT Devnet execution evidence; they are the fixed-snapshot comparison environment.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import crypto from "node:crypto";
import { Clock, FailedTransactionMetadata, LiteSVM } from "litesvm";
import { type AccountInfo, Connection, PublicKey, SYSVAR_CLOCK_PUBKEY, type VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { DEVNET } from "../../src/chain/config";

export const CACHE = path.join(import.meta.dirname, "..", "..", "artifacts", "cache");

export interface ClonedAccount { pubkey: string; lamports: number; owner: string; executable: boolean; dataB64: string }
export interface ForkSnapshotFile {
  createdAt: string; cluster: "devnet"; genesisHash: string; slot: number; clockUnix: string;
  programId: string; programDataSha256: string; programDataSlot: number;
  accounts: ClonedAccount[];
}

export async function fetchProgramElf(conn: Connection): Promise<{ elf: Uint8Array; sha256: string; deploySlot: number }> {
  const prog = await conn.getAccountInfo(DEVNET.programId);
  if (!prog) throw new Error("program missing");
  const programData = new PublicKey(prog.data.subarray(4, 36));
  const pd = await conn.getAccountInfo(programData);
  if (!pd) throw new Error("programdata missing");
  const deploySlot = Number(pd.data.readBigUInt64LE(4));
  const elf = Uint8Array.from(pd.data.subarray(45));
  const sha256 = crypto.createHash("sha256").update(pd.data).digest("hex");
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(path.join(CACHE, `pm_amm-${sha256.slice(0, 16)}.so`), elf);
  return { elf, sha256, deploySlot };
}

/** Collect every account a group's swaps/redeems touch (excluding wallet-specific ATAs). */
export async function groupAccountKeys(conn: Connection, group: PublicKey): Promise<PublicKey[]> {
  const { PmAmmClient } = createRequire(import.meta.url)("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
  const client = PmAmmClient.readOnly(conn, DEVNET.programId, DEVNET.collateralMint);
  const g = await client.program.account.groupMarket.fetch(group);
  const legs = (g.legs as PublicKey[]).slice(0, g.legCount);
  const keys: PublicKey[] = [group, DEVNET.collateralMint, getAssociatedTokenAddressSync(DEVNET.collateralMint, DEVNET.protocolDao, true)];
  const auths = new Set<string>();
  for (const l of legs) {
    const m = await client.program.account.market.fetch(l);
    keys.push(l, m.yesMint, m.noMint, m.vault);
    auths.add((m.authority as PublicKey).toBase58());
  }
  for (const a of auths) keys.push(getAssociatedTokenAddressSync(DEVNET.collateralMint, new PublicKey(a), true));
  return keys;
}

export async function cloneFromDevnet(conn: Connection, keys: PublicKey[]): Promise<ForkSnapshotFile> {
  const genesisHash = await conn.getGenesisHash();
  if (genesisHash !== DEVNET.genesisHash) throw new Error("not devnet");
  const { elf: _e, sha256, deploySlot } = await fetchProgramElf(conn);
  const res = await conn.getMultipleAccountsInfoAndContext([SYSVAR_CLOCK_PUBKEY, ...keys], "confirmed");
  const [clockAi, ...ais] = res.value;
  const accounts: ClonedAccount[] = ais.map((ai, i) => {
    if (!ai) throw new Error(`missing ${keys[i].toBase58()}`);
    return { pubkey: keys[i].toBase58(), lamports: ai.lamports, owner: ai.owner.toBase58(), executable: ai.executable, dataB64: Buffer.from(ai.data).toString("base64") };
  });
  return {
    createdAt: new Date().toISOString(), cluster: "devnet", genesisHash, slot: res.context.slot,
    clockUnix: clockAi!.data.readBigInt64LE(32).toString(), programId: DEVNET.programId.toBase58(),
    programDataSha256: sha256, programDataSlot: deploySlot, accounts,
  };
}

export function loadFork(snap: ForkSnapshotFile): LiteSVM {
  const soPath = path.join(CACHE, `pm_amm-${snap.programDataSha256.slice(0, 16)}.so`);
  const svm = new LiteSVM().withSigverify(true).withBlockhashCheck(false).withTransactionHistory(0n);
  svm.addProgram(DEVNET.programId, fs.readFileSync(soPath));
  for (const a of snap.accounts)
    svm.setAccount(new PublicKey(a.pubkey), { lamports: a.lamports, owner: new PublicKey(a.owner), executable: a.executable, data: Buffer.from(a.dataB64, "base64"), rentEpoch: 0 });
  setUnix(svm, BigInt(snap.clockUnix), BigInt(snap.slot));
  return svm;
}

export function setUnix(svm: LiteSVM, unix: bigint, slot?: bigint) {
  const c = svm.getClock();
  svm.setClock(new Clock(slot ?? c.slot, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, unix));
}

/** Minimal Connection adapter backed by LiteSVM (only what the app's reader uses). */
export function svmConnection(svm: LiteSVM): Connection {
  const toInfo = (pk: PublicKey): AccountInfo<Buffer> | null => {
    if (pk.equals(SYSVAR_CLOCK_PUBKEY)) {
      const c = svm.getClock();
      const b = Buffer.alloc(40);
      b.writeBigUInt64LE(c.slot, 0); b.writeBigInt64LE(c.epochStartTimestamp, 8); b.writeBigUInt64LE(c.epoch, 16);
      b.writeBigUInt64LE(c.leaderScheduleEpoch, 24); b.writeBigInt64LE(c.unixTimestamp, 32);
      return { data: b, executable: false, lamports: 1, owner: new PublicKey("Sysvar1111111111111111111111111111111111111"), rentEpoch: 0 };
    }
    const a = svm.getAccount(pk);
    if (!a || (a.lamports === 0 && a.data.length === 0)) return null;
    return { ...a, data: Buffer.from(a.data) };
  };
  const slot = () => Number(svm.getClock().slot);
  return {
    getMultipleAccountsInfoAndContext: async (keys: PublicKey[]) => ({ context: { slot: slot() }, value: keys.map(toInfo) }),
    getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map(toInfo),
    getAccountInfo: async (k: PublicKey) => toInfo(k),
    getGenesisHash: async () => DEVNET.genesisHash,
  } as unknown as Connection;
}

export interface SimOutcome {
  ok: boolean; err?: string; cu: bigint; logs: string[];
  post: Map<string, bigint>; // token amounts for requested token accounts
}

export function simulate(svm: LiteSVM, tx: VersionedTransaction, watch: PublicKey[]): SimOutcome {
  const r = svm.simulateTransaction(tx);
  if (r instanceof FailedTransactionMetadata) {
    return { ok: false, err: JSON.stringify(r.err()), cu: r.meta().computeUnitsConsumed(), logs: r.meta().logs(), post: new Map() };
  }
  const post = new Map<string, bigint>();
  const posts = new Map(r.postAccounts().map(([k, a]) => [k.toBase58(), a]));
  for (const w of watch) {
    const a = posts.get(w.toBase58());
    const data = a ? a.data() : svm.getAccount(w)?.data;
    post.set(w.toBase58(), data && data.length >= 72 ? Buffer.from(data).readBigUInt64LE(64) : 0n);
  }
  return { ok: true, cu: r.meta().computeUnitsConsumed(), logs: r.meta().logs(), post };
}

export function tokenBalance(svm: LiteSVM, ata: PublicKey): bigint | null {
  const a = svm.getAccount(ata);
  if (!a || a.data.length < 72) return null;
  return Buffer.from(a.data).readBigUInt64LE(64);
}
