import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { PmAmmClient } from "@pm-amm/sdk";
import { DEVNET } from "../chain/config";
import { readGroupSnapshot, SnapshotError, type GroupSnapshot } from "../chain/snapshot";
import { browserKV, isOpen, loadIntent, resolveIntent, saveIntent, transition, withWalletLock, type IntentRecord } from "../chain/intent";
import { assertDevnet, assertSameMessage, expectFromPrepared, prepare, searchOn, statusRpc, verifyFromMeta, type MetaCheck, type Prepared, type PrepareFailure } from "../app/live";
import { yesPrice } from "../domain/pmamm-quote";
import type { SearchResult } from "../domain/search";
import { Comparison } from "./Comparison";
import { HoldingsTable } from "./Holdings";
import { Inputs, parseInputs, type InputState } from "./Inputs";
import { short, sol, stateLabel, tok, usd, usdSigned } from "./format";

/** ExitPlan's own Devnet test group (3 legs, created 2026-12-01, ends 2026-12-22). */
const DEFAULT_GROUP = (import.meta.env.VITE_DEFAULT_GROUP as string | undefined) ?? "C6NqWF6UaCkKCuVgCZUdYFWPDq8oU2TF9NtD4JQVJNaA";
const POLL_MS = 20_000;

type Phase =
  | { k: "idle" } | { k: "loading" } | { k: "load-error"; msg: string; code?: string }
  | { k: "ready" } | { k: "computing" } | { k: "compared"; result: SearchResult; at: number; stateHash: string; snap: GroupSnapshot }
  | { k: "preparing" } | { k: "prepare-failed"; f: PrepareFailure | { kind: "error"; msg: string } }
  | { k: "review"; p: Prepared } | { k: "signing"; p: Prepared } | { k: "rejected"; msg: string };

export function LiveFlow() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [groupStr, setGroupStr] = useState(DEFAULT_GROUP);
  const [snap, setSnap] = useState<GroupSnapshot | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [inputs, setInputs] = useState<InputState | null>(null);
  const [intent, setIntent] = useState<IntentRecord | null>(null);
  const [meta, setMeta] = useState<MetaCheck | null>(null);
  const [stale, setStale] = useState(false);
  // Read-only preview: any Devnet address can be inspected up to the simulated review; nothing can be signed.
  const [previewKey, setPreviewKey] = useState<PublicKey | null>(null);
  const owner = wallet.publicKey ?? previewKey;
  const readOnly = !wallet.publicKey && !!previewKey;
  const walletKey = wallet.publicKey?.toBase58() ?? null;
  const ownerKey = owner?.toBase58() ?? null;
  const lastOwner = useRef<string | null>(null);

  // Wallet (or preview address) switch invalidates everything derived from the previous one.
  useEffect(() => {
    if (lastOwner.current !== ownerKey) {
      lastOwner.current = ownerKey;
      setSnap(null); setPhase({ k: "idle" }); setMeta(null);
      setIntent(walletKey ? loadIntent(browserKV, DEVNET.genesisHash, walletKey) : null);
    }
  }, [ownerKey, walletKey]);

  const legNames = useMemo(() => snap?.legs.map((l) => l.name || `Leg ${l.index + 1}`) ?? [], [snap]);

  const load = useCallback(async (quiet = false) => {
    if (!owner) return;
    let group: PublicKey;
    try { group = new PublicKey(groupStr.trim()); } catch { setPhase({ k: "load-error", msg: "That is not a valid group address." }); return; }
    if (!quiet) setPhase({ k: "loading" });
    try {
      await assertDevnet(connection);
      const s = await readGroupSnapshot(connection, group, owner);
      setSnap((prev) => {
        if (prev && prev.stateHash !== s.stateHash) setStale(true);
        return s;
      });
      if (!quiet) {
        setStale(false);
        setPhase({ k: "ready" });
        setInputs((cur) => cur && Object.keys(cur.limits).length === s.legs.length + 1 ? cur : { cash: "", limits: Object.fromEntries([...s.legs.map((_, i) => [`win:${i}`, "0"]), ["cancel", "0"]]) });
      }
    } catch (e) {
      if (quiet) return; // keep the last good view during background refresh
      setPhase({ k: "load-error", msg: (e as Error).message, code: e instanceof SnapshotError ? e.code : undefined });
    }
  }, [connection, groupStr, owner]);

  // Preview starts loading right away so a visitor without a wallet lands on real holdings.
  useEffect(() => { if (readOnly && !snap && phase.k === "idle") void load(); }, [readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  // Background refresh (≥15 s, paused in hidden tabs). A changed state marks comparisons stale.
  useEffect(() => {
    if (!snap) return;
    const t = setInterval(() => { if (document.visibilityState === "visible" && (phase.k === "compared" || phase.k === "ready")) void load(true); }, POLL_MS);
    return () => clearInterval(t);
  }, [snap, phase.k, load]);

  // An intent left at "prepared" without a signature (tab closed while the wallet popup was open) never
  // signed anything; release it if no other tab is currently signing.
  useEffect(() => {
    if (!intent || intent.status !== "prepared" || intent.signature) return;
    withWalletLock(intent.genesisHash, intent.wallet, async () => {
      const cur = loadIntent(browserKV, intent.genesisHash, intent.wallet);
      if (cur && cur.status === "prepared" && !cur.signature && cur.createdAt === intent.createdAt) {
        const next = transition(cur, "expired", "abandoned before signature — nothing was signed or sent");
        saveIntent(browserKV, next);
        setIntent(next);
      }
    }).catch(() => undefined);
  }, [intent?.status, intent?.signature]); // eslint-disable-line react-hooks/exhaustive-deps

  // Retry the meta verification for a confirmed intent (also after reload).
  useEffect(() => {
    if (!intent || intent.status !== "confirmed" || meta) return;
    let stop = false;
    const run = async (n: number) => {
      const m = await verifyFromMeta(connection, intent).catch(() => null);
      if (stop) return;
      if (m) setMeta(m); else if (n < 10) setTimeout(() => run(n + 1), 3000);
    };
    void run(0);
    return () => { stop = true; };
  }, [intent?.status, intent?.signature, meta, connection]); // eslint-disable-line react-hooks/exhaustive-deps

  // Resume tracking an open intent after reload / in another tab.
  useEffect(() => {
    if (!intent || !isOpen(intent) || !intent.signature) return;
    let cancelled = false;
    const rpc = statusRpc(connection);
    const tick = async () => {
      const cur = loadIntent(browserKV, intent.genesisHash, intent.wallet);
      if (!cur) return;
      if (!isOpen(cur)) { setIntent(cur); return; }
      // Rebroadcast the SAME signed bytes while still valid.
      if (cur.status === "submitted" || cur.status === "unknown" || cur.status === "signed") {
        try { await rpc.sendRaw(Buffer.from(cur.signedTxB64!, "base64")); } catch { /* status decides */ }
      }
      const out = await resolveIntent(rpc, cur);
      if (cancelled) return;
      // Compare-and-swap: only write if the stored record is still the one this check started from.
      const latest = loadIntent(browserKV, cur.genesisHash, cur.wallet);
      if (!latest || latest.signature !== cur.signature || latest.updatedAt !== cur.updatedAt) { if (latest) setIntent(latest); return; }
      const next = out.status !== cur.status ? transition(cur, out.status, out.note) : cur;
      if (next !== cur) saveIntent(browserKV, next);
      setIntent(next);
    };
    void tick();
    const t = setInterval(() => { if (document.visibilityState === "visible") void tick(); }, 4_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [intent?.signature, intent?.status, connection]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = inputs ? parseInputs(inputs) : null;
  const blocked = isOpen(intent);

  const compare = () => {
    if (!snap || !parsed?.ok) return;
    setPhase({ k: "computing" });
    setStale(false);
    const s0 = snap;
    setTimeout(() => setPhase({ k: "compared", result: searchOn(s0, parsed.c), at: Date.now(), stateHash: s0.stateHash, snap: s0 }), 0);
  };

  const review = async () => {
    if (!owner || !parsed?.ok || phase.k !== "compared") return;
    const reviewed = phase.result.exitplanBest ? phase.result.exitplanBest.plan : null;
    setPhase({ k: "preparing" });
    try {
      const r = await prepare(connection, PmAmmClient.readOnly(connection, DEVNET.programId, DEVNET.collateralMint), new PublicKey(groupStr.trim()), owner, parsed.c, reviewed);
      if (r.ok) { setSnap(r.p.snapshot); setPhase({ k: "review", p: r.p }); }
      else setPhase({ k: "prepare-failed", f: r.f });
    } catch (e) { setPhase({ k: "prepare-failed", f: { kind: "error", msg: (e as Error).message } }); }
  };

  const sign = async (p: Prepared) => {
    if (!wallet.publicKey || !wallet.signTransaction) return;
    const w = wallet.publicKey.toBase58();
    if (!p.snapshot.wallet.equals(wallet.publicKey)) { setPhase({ k: "rejected", msg: "Wallet changed since review. Review again." }); return; }
    setPhase({ k: "signing", p });
    try {
      // Freshness at sign time: blockhash must have room, the group must not be near its end.
      const height = await connection.getBlockHeight("confirmed");
      if (height > p.lastValidBlockHeight - 30) throw new Error("This review is too old (its blockhash is about to expire). Re-check with the latest state.");
      if (BigInt(Math.floor(Date.now() / 1000)) > p.snapshot.endTs - 600n) throw new Error("The group is too close to its end time to send safely.");
      await withWalletLock(DEVNET.genesisHash, w, async () => {
        const existing = loadIntent(browserKV, DEVNET.genesisHash, w);
        if (isOpen(existing)) throw new Error("A previous ExitPlan transaction for this wallet is still unresolved. It must finish first.");
        if (existing && existing.createdAt > p.preparedAt) throw new Error("Another ExitPlan transaction for this wallet happened after this review. Re-check with the latest state.");
        const now = new Date().toISOString();
        let rec: IntentRecord = {
          version: 1, planId: p.planId, wallet: w, genesisHash: DEVNET.genesisHash, group: p.snapshot.group.toBase58(), messageHash: p.messageHash,
          inputHash: p.inputHash, stateHash: p.snapshot.stateHash, blockhash: p.blockhash, lastValidBlockHeight: p.lastValidBlockHeight,
          status: "prepared", createdAt: now, updatedAt: now, expect: expectFromPrepared(p), history: [{ at: now, status: "prepared" }],
        };
        saveIntent(browserKV, rec);
        let signed: VersionedTransaction;
        try { signed = await wallet.signTransaction!(p.tx); }
        catch (e) { saveIntent(browserKV, transition(rec, "expired", "signature rejected — nothing signed")); throw Object.assign(new Error((e as Error).message || "Signature request was rejected."), { rejected: true }); }
        let signedB64: string;
        try {
          assertSameMessage(p.tx, signed);
          signedB64 = Buffer.from(signed.serialize()).toString("base64");
        } catch (e) {
          saveIntent(browserKV, transition(rec, "expired", `not sent: ${(e as Error).message}`));
          throw e;
        }
        const bs58sig = bs58.encode(signed.signatures[0]);
        rec = { ...transition(rec, "signed"), signature: bs58sig, signedTxB64: signedB64 };
        saveIntent(browserKV, rec); // persisted BEFORE sending
        setIntent(rec);
        try {
          await connection.sendRawTransaction(signed.serialize(), { skipPreflight: true, maxRetries: 0 });
          rec = transition(rec, "submitted", "accepted by RPC");
        } catch (e) {
          rec = transition(rec, "unknown", `send error: ${(e as Error).message}`);
        }
        saveIntent(browserKV, rec);
        setIntent(rec);
      });
      setPhase({ k: "ready" });
    } catch (e) {
      const err = e as Error & { rejected?: boolean };
      setIntent(loadIntent(browserKV, DEVNET.genesisHash, w));
      setPhase({ k: "rejected", msg: err.rejected ? "You rejected the signature request. Nothing was sent." : err.message });
    }
  };

  const dismissIntent = () => {
    if (!intent || isOpen(intent)) return;
    setIntent(null); setMeta(null);
    if (wallet.publicKey) browserKV.del(`exitplan:intent:v1:${DEVNET.genesisHash}:${wallet.publicKey.toBase58()}`);
    void load();
  };

  // ---------- render ----------
  if (!wallet.connected && !previewKey) return <ConnectPanel onPreview={setPreviewKey} />;

  return (
    <div className="flow">
      {readOnly && previewKey && (
        <p className="status warn" role="status">
          Read-only preview of {short(previewKey.toBase58())}. You can compare plans and see the simulated transaction, but nothing can be signed or sent.{" "}
          <button className="linkish" onClick={() => setPreviewKey(null)}>Exit preview</button>
        </p>
      )}
      {intent && <IntentPanel intent={intent} meta={meta} onDismiss={dismissIntent} legNames={legNames} />}

      <section className="step" aria-labelledby="live-1">
        <h2 id="live-1"><span className="n">1</span> Group and holdings</h2>
        <div className="row">
          <label className="field grow">
            <span>pm-AMM group address (Devnet)</span>
            <input value={groupStr} onChange={(e) => { setGroupStr(e.target.value); setSnap(null); setPhase({ k: "idle" }); }} spellCheck={false} autoComplete="off" />
          </label>
          <button className="secondary" onClick={() => load()} disabled={phase.k === "loading"}>{snap ? "Reload" : "Load"}</button>
        </div>
        {phase.k === "loading" && <p className="status" role="status">Reading group, markets and your token accounts…</p>}
        {phase.k === "load-error" && <p className="status bad" role="alert">{phase.code === "unsupported" || phase.code === "incomplete" || phase.code === "wrong-mint" ? "Unsupported market: " : phase.code === "expiring" ? "Too close to expiry: " : ""}{phase.msg}</p>}
        {snap && (
          <>
            <p className="muted small">{snap.groupName} · ends {new Date(Number(snap.endTs) * 1000).toLocaleString()} · slot {snap.contextSlot} · SOL {sol(snap.solLamports)}</p>
            <HoldingsTable holdings={snap.holdings} cash={snap.cash} legNames={legNames} prices={snap.legs.map((l) => yesPrice(l.amm, snap.clockUnix))} caption="Your outcome tokens in this group (snapshot)" />
            {snap.holdings.yes.every((x) => x === 0n) && snap.holdings.no.every((x) => x === 0n) && <p className="status warn" role="status">This wallet holds no YES/NO tokens in this group. Nothing to cash out.</p>}
          </>
        )}
      </section>

      {snap && inputs && (
        <section className="step" aria-labelledby="live-2">
          <h2 id="live-2"><span className="n">2</span> Conditions</h2>
          <Inputs value={inputs} onChange={(v) => { setInputs(v); if (phase.k === "compared" || phase.k === "review") setPhase({ k: "ready" }); }} legNames={legNames} errors={parsed && !parsed.ok ? parsed.errors : {}} disabled={blocked} />
          <div className="row">
            <button className="primary" onClick={compare} disabled={!parsed?.ok || blocked || phase.k === "computing"}>Compare plans</button>
            {readOnly && groupStr.trim() === DEFAULT_GROUP && snap.legs.length === 3 && (
              <button className="secondary" onClick={() => { setInputs({ cash: "6", limits: { "win:0": "5", "win:1": "5", "win:2": "0", cancel: "1" } }); setPhase({ k: "ready" }); }} disabled={blocked}>
                Use example conditions (6 now; −5 / −5 / 0 / −1)
              </button>
            )}
          </div>
          {phase.k === "computing" && <p className="status" role="status">Computing candidates locally…</p>}
        </section>
      )}

      {snap && phase.k === "compared" && (
        <section className="step" aria-labelledby="live-3">
          <h2 id="live-3"><span className="n">3</span> Comparison</h2>
          {stale && <p className="status warn" role="status">The market changed since this comparison. Compare again before signing.</p>}
          <Comparison result={phase.result} holdings={phase.snap.holdings} cash={phase.snap.cash} legNames={legNames} synthetic={false} />
          {phase.result.exitplanBest && phase.result.exitplanBest.plan.kind !== "none" && (
            <button className="primary" onClick={review} disabled={stale || blocked}>Re-check with latest state</button>
          )}
        </section>
      )}

      {phase.k === "preparing" && <p className="status" role="status">Re-reading the market, building the transaction and simulating it…</p>}
      {phase.k === "prepare-failed" && <PrepareFailed f={phase.f} legNames={legNames} />}
      {phase.k === "rejected" && <p className="status bad" role="alert">{phase.msg}</p>}
      {(phase.k === "review" || phase.k === "signing") && (
        <ReviewPanel p={phase.p} legNames={legNames} readOnly={readOnly} busy={phase.k === "signing"} onSign={() => sign(phase.p)} onCancel={() => setPhase({ k: "ready" })} />
      )}
    </div>
  );
}

// ExitPlan's own Devnet test holder (dedicated test wallet; holds positions in the default test group).
const DEMO_HOLDER = "8zr4ZBGRcazvPKQ4W9ag8wNnzCw1U188p17BQwFVbEKw";

function ConnectPanel({ onPreview }: { onPreview: (k: PublicKey) => void }) {
  const [addr, setAddr] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const go = (a: string) => { try { onPreview(new PublicKey(a.trim())); } catch { setErr("That is not a valid Solana address."); } };
  const { wallets, select, connect, connecting, wallet } = useWallet();
  useEffect(() => { if (wallet && !connecting) connect().catch(() => undefined); }, [wallet]); // eslint-disable-line react-hooks/exhaustive-deps
  const installed = wallets.filter((w) => w.readyState === "Installed" || w.readyState === "Loadable");
  return (
    <section className="step" aria-labelledby="connect-h">
      <h2 id="connect-h">Connect a Devnet wallet</h2>
      <p>Switch your wallet to <strong>Solana Devnet</strong>. ExitPlan reads your YES/NO tokens in one pm-AMM group and never stores keys. Every transaction is shown in full and needs your approval in the wallet.</p>
      {installed.length ? (
        <div className="wallets">{installed.map((w) => (
          <button key={w.adapter.name} className="secondary" onClick={() => select(w.adapter.name)} disabled={connecting}>
            {w.adapter.icon && <img src={w.adapter.icon} alt="" width={20} height={20} />} {w.adapter.name}
          </button>))}
        </div>
      ) : <p className="status warn">No Solana wallet detected in this browser. You can still explore the synthetic example or preview an address below.</p>}
      <h3>No wallet? Preview read-only</h3>
      <p className="small">Load any Devnet address and run the full comparison and transaction simulation. Signing is disabled in preview.</p>
      <div className="row">
        <label className="field grow">
          <span>Devnet address to preview</span>
          <input value={addr} onChange={(e) => { setAddr(e.target.value); setErr(null); }} spellCheck={false} autoComplete="off" aria-invalid={!!err} />
        </label>
        <button className="secondary" onClick={() => go(addr)} disabled={!addr.trim()}>Preview</button>
      </div>
      {err && <p className="status bad" role="alert">{err}</p>}
      <button className="secondary" onClick={() => go(DEMO_HOLDER)}>Preview ExitPlan&apos;s Devnet test holder</button>
    </section>
  );
}

function ReviewPanel({ p, legNames, readOnly, busy, onSign, onCancel }: { p: Prepared; legNames: string[]; readOnly: boolean; busy: boolean; onSign: () => void; onCancel: () => void }) {
  const e = p.evaluation;
  return (
    <section className="step review" aria-labelledby="live-4">
      <h2 id="live-4"><span className="n">4</span> Review and sign</h2>
      {p.changedFromReviewed && <p className="status warn" role="alert">The latest state picked a different plan than the comparison you saw. Check the operations below.</p>}
      {p.simFallbacks.length > 0 && <p className="status warn" role="status">{p.simFallbacks.length} higher-ranked plan{p.simFallbacks.length > 1 ? "s" : ""} failed simulation and {p.simFallbacks.length > 1 ? "were" : "was"} skipped ({p.simFallbacks.map((f) => f.err).join("; ")}). This is the best plan that passed.</p>}
      <p className="hero-num"><span className="num">{usd(e.gMin)}</span> <span className="unit">mUSDC minimum (expected {usd(e.gExpected)})</span></p>
      <ol className="ops">
        {p.ataCreates.map((a) => <li key={a.ata}>Create token account {short(a.ata)} (rent ≈ 0.00204 SOL{a.owner !== p.snapshot.wallet.toBase58() ? ", for a fee recipient" : ""})</li>)}
        {e.plan.pairs.map((q, i) => q > 0n && <li key={`p${i}`}>Redeem {tok(q)} {legNames[i]} YES + NO → {usd(q)} mUSDC</li>)}
        {e.plan.sells.map((s, i) => <li key={`s${i}`}>Sell {tok(s.amount)} {legNames[s.leg]} {s.side.toUpperCase()} — minimum {usd(s.minOut)} mUSDC after the 2% fee</li>)}
      </ol>
      <table className="outcomes compact">
        <caption>Guaranteed change per outcome if this transaction succeeds</caption>
        <tbody>{e.deltas.map((d) => <tr key={d.state}><th scope="row">{stateLabel(d.state, legNames)}</th><td className="r num"><span className={d.ok ? "ok" : "bad"}>{usdSigned(d.minDelta)}</span></td><td className="r num muted">limit {d.allowed === 0n ? "0.00" : `−${usd(d.allowed)}`}</td></tr>)}</tbody>
      </table>
      <dl className="facts small">
        <div><dt>Network</dt><dd>Solana Devnet (genesis {short(DEVNET.genesisHash)}) · mock USDC</dd></div>
        <div><dt>SOL cost (max)</dt><dd>{sol(p.solCostMaxLamports)} SOL — network fee + priority fee{p.ataCreates.length ? " + token-account rent" : ""}. The fees are charged even if the transaction fails; rent only if it succeeds.</dd></div>
        <div><dt>Simulation</dt><dd>OK · {p.cuUsed.toLocaleString()} CU of {p.cuLimit.toLocaleString()} limit · {p.sizeBytes} bytes · simulated mUSDC +{usd(p.simCashDelta)}</dd></div>
        <div><dt>Independent check</dt><dd>{p.verify.ok ? "Decoded instructions match the plan and the constraints" : p.verify.errors.join("; ")}</dd></div>
        <div><dt>Message</dt><dd className="mono">{p.messageHash.slice(0, 16)}… · valid until block {p.lastValidBlockHeight}</dd></div>
      </dl>
      <p className="small muted">A successful simulation is not a promise of success: if the market moves, the minimums make the whole transaction fail instead of executing worse. Nothing here protects transfers you make elsewhere.</p>
      <div className="row">
        {readOnly
          ? <p className="status" role="status">Read-only preview: connect the wallet that owns these tokens to sign this transaction.</p>
          : <button className="primary" onClick={onSign} disabled={busy}>{busy ? "Waiting for wallet…" : "Sign in wallet and send"}</button>}
        <button className="secondary" onClick={onCancel} disabled={busy}>{readOnly ? "Back" : "Cancel"}</button>
      </div>
    </section>
  );
}

function PrepareFailed({ f, legNames }: { f: PrepareFailure | { kind: "error"; msg: string }; legNames: string[] }) {
  void legNames;
  if (f.kind === "no-plan") return <p className="status bad" role="alert">With the latest state, no plan in this candidate set meets your conditions any more. Nothing to sign.</p>;
  if (f.kind === "simulation-failed") return <div className="status bad" role="alert"><p>Simulation failed: {f.err}. Nothing to sign.</p><details><summary>Program logs</summary><pre>{f.logs.slice(-12).join("\n")}</pre></details></div>;
  if (f.kind === "verify-failed") return <div className="status bad" role="alert"><p>The built transaction did not pass the independent check, so ExitPlan refuses to sign it:</p><ul>{f.errors.map((e) => <li key={e}>{e}</li>)}</ul></div>;
  if (f.kind === "sol-insufficient") return <p className="status bad" role="alert">Not enough SOL: need up to {sol(f.need)} SOL for fees and account rent, wallet has {sol(f.have)} SOL.</p>;
  return <p className="status bad" role="alert">{f.msg}</p>;
}

function IntentPanel({ intent, meta, onDismiss, legNames }: { intent: IntentRecord; meta: MetaCheck | null; onDismiss: () => void; legNames: string[] }) {
  void legNames;
  const label: Record<string, string> = {
    prepared: "Waiting for your signature in the wallet", signed: "Signed — sending", submitted: "Sent — waiting for confirmation",
    unknown: "Result unknown — still checking (not resending a new transaction)", confirmed: "Confirmed", failed: "Failed (confirmed on chain)", expired: "Expired — did not execute",
  };
  return (
    <section className={`intent intent-${intent.status}`} aria-live="polite" aria-labelledby="intent-h">
      <h2 id="intent-h">{label[intent.status]}</h2>
      {intent.signature && <p className="small mono">Signature <a href={DEVNET.explorerTx(intent.signature)} target="_blank" rel="noreferrer">{short(intent.signature, 8)}</a></p>}
      {intent.status === "unknown" && <p className="small">The network did not answer clearly. ExitPlan keeps checking this exact signature and rebroadcasts the same signed bytes until it is confirmed, fails, or provably expires. New ExitPlan transactions for this wallet are blocked until then.</p>}
      {intent.status === "failed" && <p className="small">The whole transaction was rolled back; no tokens moved. The SOL network and priority fees were still charged.</p>}
      {meta && (
        <div className={meta.ok ? "status ok" : "status bad"}>
          <p><strong>Checked from transaction data:</strong> received <span className="num">{usd(meta.cashDelta)}</span> mUSDC (guaranteed ≥ {usd(BigInt(intent.expect.gMin))}) · fee {meta.fee} lamports{meta.cu ? ` · ${meta.cu.toLocaleString()} CU` : ""}</p>
          {meta.problems.length > 0 && <ul>{meta.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
      {!isOpen(intent) && <button className="secondary" onClick={onDismiss}>Start a new plan</button>}
    </section>
  );
}
