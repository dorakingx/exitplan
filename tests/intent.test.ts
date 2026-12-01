import { describe, expect, it } from "vitest";
import { type IntentRecord, type StatusRpc, resolveIntent, transition, isOpen, loadIntent, saveIntent, type KV } from "../src/chain/intent";

const G = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const base: IntentRecord = {
  version: 1, planId: "p", wallet: "W", genesisHash: G, group: "g", messageHash: "m", inputHash: "i", stateHash: "s",
  signature: "SIG", signedTxB64: "AA==", blockhash: "bh", lastValidBlockHeight: 1000, status: "submitted",
  createdAt: "", updatedAt: "", expect: { gMin: "1", usdcAta: "u", tokenDeltas: [] }, history: [],
};
const rpc = (o: Partial<StatusRpc>): StatusRpc => ({
  getGenesisHash: async () => G, getSignatureStatus: async () => null, getFinalizedBlockHeight: async () => 900, sendRaw: async () => "SIG", ...o,
});

describe("intent resolution", () => {
  it("timeout / RPC error → unknown, never failed", async () => {
    const r = await resolveIntent(rpc({ getSignatureStatus: async () => { throw new Error("timeout"); } }), base);
    expect(r.status).toBe("unknown");
  });
  it("null status within validity stays non-terminal", async () => {
    expect((await resolveIntent(rpc({}), base)).status).toBe("submitted");
  });
  it("null status after finalized height passes lastValid, re-checked → expired", async () => {
    let calls = 0;
    const r = await resolveIntent(rpc({ getFinalizedBlockHeight: async () => 1001, getSignatureStatus: async () => { calls++; return null; } }), base);
    expect(r.status).toBe("expired");
    expect(calls).toBe(2);
  });
  it("lands between checks → confirmed, not expired", async () => {
    let calls = 0;
    const r = await resolveIntent(rpc({ getFinalizedBlockHeight: async () => 1001, getSignatureStatus: async () => (calls++ === 0 ? null : { err: null, confirmationStatus: "confirmed" }) }), base);
    expect(r.status).toBe("confirmed");
  });
  it("error but not finalized → not failed yet; finalized error → failed", async () => {
    expect((await resolveIntent(rpc({ getSignatureStatus: async () => ({ err: { x: 1 }, confirmationStatus: "confirmed" }) }), base)).status).toBe("submitted");
    expect((await resolveIntent(rpc({ getSignatureStatus: async () => ({ err: { x: 1 }, confirmationStatus: "finalized" }) }), base)).status).toBe("failed");
  });
  it("wrong cluster RPC cannot judge", async () => {
    expect((await resolveIntent(rpc({ getGenesisHash: async () => "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" }), base)).status).toBe("unknown");
  });
  it("persisted open intent blocks; terminal does not", () => {
    const mem = new Map<string, string>();
    const kv: KV = { get: (k) => mem.get(k) ?? null, set: (k, v) => void mem.set(k, v), del: (k) => void mem.delete(k) };
    saveIntent(kv, base);
    expect(isOpen(loadIntent(kv, G, "W"))).toBe(true); // survives "reload"
    saveIntent(kv, transition(base, "confirmed"));
    expect(isOpen(loadIntent(kv, G, "W"))).toBe(false);
  });
});

import { samePlanShape } from "../src/app/live";
describe("plan shape comparison (re-check warning)", () => {
  const p = (amt: bigint, minOut: bigint, leg = 0) => ({ id: "x", kind: "sell1" as const, pairs: [0n, 0n], sells: [{ leg, side: "yes" as const, amount: amt, minOut, expectedOut: minOut, feeEstimate: 0n }] });
  it("ignores minOut drift and ≤1% amount drift", () => expect(samePlanShape(p(1000n, 5n), p(1009n, 3n))).toBe(true));
  it("flags a different leg or >1% amount change", () => {
    expect(samePlanShape(p(1000n, 5n), p(1000n, 5n, 1))).toBe(false);
    expect(samePlanShape(p(1000n, 5n), p(1100n, 5n))).toBe(false);
  });
});
