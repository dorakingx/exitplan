/**
 * Execution intents: prepared → signed → submitted | unknown → confirmed | failed | expired.
 *
 * Rules
 *  - Signed bytes, signature, blockhash, lastValidBlockHeight and plan id are persisted locally BEFORE
 *    sending (never the secret key; never sent to analytics or logs).
 *  - A timeout / RPC failure leaves the intent "unknown". It is never auto-re-signed with a new blockhash.
 *    Rebroadcast within validity uses the SAME signed bytes.
 *  - "failed" requires a finalized transaction with err; "expired" requires a healthy same-cluster RPC whose
 *    finalized block height exceeds lastValidBlockHeight AND a searchTransactionHistory lookup returning
 *    nothing. Null status, HTTP errors or local timeouts never prove non-execution.
 *  - While an intent is not terminal, no new ExitPlan asset operation may be signed for the same
 *    wallet + cluster (persisted check inside a cross-tab Web Lock).
 */
export type IntentStatus = "prepared" | "signed" | "submitted" | "unknown" | "confirmed" | "failed" | "expired";
export const TERMINAL: IntentStatus[] = ["confirmed", "failed", "expired"];

export interface IntentRecord {
  version: 1;
  planId: string;
  wallet: string;
  genesisHash: string;
  group: string;
  messageHash: string;
  inputHash: string;
  stateHash: string;
  signature?: string;
  signedTxB64?: string;
  blockhash: string;
  lastValidBlockHeight: number;
  status: IntentStatus;
  createdAt: string;
  updatedAt: string;
  /** Plan summary needed to verify the result from transaction meta. */
  expect: { gMin: string; usdcAta: string; tokenDeltas: { ata: string; delta: string }[] };
  history: { at: string; status: IntentStatus; note?: string }[];
  finalizedConfirmed?: boolean;
}

export interface KV { get(k: string): string | null; set(k: string, v: string): void; del(k: string): void }

export const browserKV: KV = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { localStorage.setItem(k, v); },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

export const intentKey = (genesis: string, wallet: string) => `exitplan:intent:v1:${genesis}:${wallet}`;

export function loadIntent(kv: KV, genesis: string, wallet: string): IntentRecord | null {
  const raw = kv.get(intentKey(genesis, wallet));
  if (!raw) return null;
  try { return JSON.parse(raw) as IntentRecord; } catch { return null; }
}

export function saveIntent(kv: KV, r: IntentRecord) {
  kv.set(intentKey(r.genesisHash, r.wallet), JSON.stringify(r));
}

export function transition(r: IntentRecord, status: IntentStatus, note?: string): IntentRecord {
  const at = new Date().toISOString();
  return { ...r, status, updatedAt: at, history: [...r.history, { at, status, note }] };
}

export const isOpen = (r: IntentRecord | null) => !!r && !TERMINAL.includes(r.status);

/** Run `fn` holding the per-wallet cross-tab lock; refuse if the lock is unavailable or unsupported. */
export async function withWalletLock<T>(genesis: string, wallet: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) throw new Error("This browser cannot hold a cross-tab lock, so ExitPlan refuses to sign (prevents double execution).");
  let ran = false;
  let out: T | undefined;
  await locks.request(`exitplan:${genesis}:${wallet}`, { ifAvailable: true, mode: "exclusive" }, async (lock) => {
    if (!lock) return;
    ran = true;
    out = await fn();
  });
  if (!ran) throw new Error("Another ExitPlan tab is signing or sending for this wallet. Finish it there first.");
  return out as T;
}

/** RPC surface needed to resolve an intent (injectable for tests). */
export interface StatusRpc {
  getGenesisHash(): Promise<string>;
  getSignatureStatus(sig: string): Promise<{ err: unknown; confirmationStatus?: "processed" | "confirmed" | "finalized" } | null>;
  getFinalizedBlockHeight(): Promise<number>;
  sendRaw(bytes: Uint8Array): Promise<string>;
}

export type ResolveOutcome = { status: IntentStatus; note: string };

/** One resolution step. Never moves to failed/expired without proof. */
export async function resolveIntent(rpc: StatusRpc, r: IntentRecord): Promise<ResolveOutcome> {
  if (TERMINAL.includes(r.status)) return { status: r.status, note: "terminal" };
  if (!r.signature) return { status: r.status, note: "not signed yet" };
  try {
    if ((await rpc.getGenesisHash()) !== r.genesisHash) return { status: "unknown", note: "RPC cluster mismatch; cannot judge" };
    const st = await rpc.getSignatureStatus(r.signature);
    if (st) {
      if (st.err) {
        if (st.confirmationStatus === "finalized") return { status: "failed", note: `finalized with error ${JSON.stringify(st.err)}` };
        return { status: r.status === "signed" ? "submitted" : r.status, note: "error seen but not finalized yet" };
      }
      if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return { status: "confirmed", note: st.confirmationStatus };
      return { status: "submitted", note: "processed, awaiting confirmation" };
    }
    const finalizedHeight = await rpc.getFinalizedBlockHeight();
    if (finalizedHeight > r.lastValidBlockHeight) {
      // Re-check history after observing expiry, so a landing in between is not missed.
      const again = await rpc.getSignatureStatus(r.signature);
      if (again) return resolveIntent(rpc, r);
      return { status: "expired", note: `finalized height ${finalizedHeight} > lastValid ${r.lastValidBlockHeight}; signature not found in history` };
    }
    return { status: r.status === "signed" ? "signed" : r.status, note: "not found yet; still within validity" };
  } catch (e) {
    return { status: r.status === "submitted" || r.status === "signed" ? "unknown" : r.status, note: `RPC error: ${(e as Error).message}` };
  }
}
