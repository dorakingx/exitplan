import type { Evaluation } from "../domain/plan";
import type { SearchResult } from "../domain/search";
import type { Holdings } from "../domain/payoff";
import { valueByState } from "../domain/payoff";
import { stateLabel, tok, usd, usdSigned } from "./format";

interface Props {
  result: SearchResult;
  holdings: Holdings;
  cash: bigint;
  legNames: string[];
  synthetic: boolean;
}

function sellText(e: Evaluation, legNames: string[]): string[] {
  const out: string[] = [];
  const pairs = e.plan.pairs.map((q, i) => (q > 0n ? `Redeem ${tok(q)} ${legNames[i]} YES+NO pairs → ${usd(q)} mUSDC` : null)).filter(Boolean) as string[];
  out.push(...pairs);
  for (const s of e.plan.sells) out.push(`Sell ${tok(s.amount)} ${legNames[s.leg]} ${s.side.toUpperCase()} → at least ${usd(s.minOut)} mUSDC (expected ${usd(s.expectedOut)})`);
  if (out.length === 0) out.push("No action");
  return out;
}

function PlanCard({ title, e, legNames, kind }: { title: string; e?: Evaluation; legNames: string[]; kind: "baseline" | "exitplan" }) {
  return (
    <section className={`plan plan-${kind}`} aria-labelledby={`h-${kind}`}>
      <h3 id={`h-${kind}`}>{title}</h3>
      {e ? (
        <>
          <p className="plan-cash"><span className="num big">{usd(e.gMin)}</span> <span className="unit">mUSDC minimum now</span></p>
          <p className="muted small">Expected {usd(e.gExpected)} · est. swap fee {usd(e.feeEstimate, 4)} · worst outcome change {usdSigned(-e.maxReduction)}</p>
          <ul className="ops">{sellText(e, legNames).map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      ) : (
        <p className="none" role="status"><span aria-hidden>✕</span> No plan in this candidate set meets your conditions.</p>
      )}
    </section>
  );
}

export function Comparison({ result, holdings, cash, legNames, synthetic }: Props) {
  const ex = result.exitplanBest;
  const ba = result.baselineBest;
  const before = valueByState(holdings, cash, legNames.length);
  const states = [...before.keys()];
  const improved = !!ex && !!ba && ex.maxReduction < ba.maxReduction;
  // Closest rejected single sale: reaches the cash target with the smallest total excess over the limits.
  const excess = (e: Evaluation) => e.deltas.reduce((a, d) => a + (d.ok ? 0n : -d.minDelta - d.allowed), 0n);
  const rejectedSingles = result.baseline.filter((e) => e.plan.kind === "sell1" && e.valid && e.cashOk && !e.feasible);
  const exampleReject = [...rejectedSingles].sort((a, b) => { const x = excess(a), y = excess(b); return x < y ? -1 : x > y ? 1 : 0; })[0];
  const baseShown = ba ?? exampleReject;
  return (
    <div className="comparison">
      <div className="verdict" role="status" aria-live="polite">
        {ex ? (
          <>
            <p className="eyebrow">{synthetic ? "Synthetic example" : "Best plan found"}</p>
            <p className="hero-num"><span className="num">{usd(ex.gMin)}</span> <span className="unit">{synthetic ? "mUSDC minimum (synthetic prices)" : "mUSDC minimum if executed now — re-checked before you sign"}</span></p>
            <p className="muted">
              {ex.plan.kind === "pairs" ? "Redeeming YES+NO pairs alone meets your conditions; nothing needs to be sold."
                : !ba ? "No single sale (with pair redemption) meets these limits. This combination does."
                : improved ? "A single-sale plan also works, but its worst outcome drops more."
                : "Same worst-outcome change as the best single-sale plan."}
            </p>
          </>
        ) : (
          <>
            <p className="eyebrow">No plan</p>
            <p className="hero-none">No plan with these quantities and up to two sales meets your conditions.</p>
            <p className="muted">This does not mean no solution exists for the whole market — only that this candidate set has none. Try a lower cash amount or wider limits.</p>
          </>
        )}
      </div>

      <div className="table-wrap" tabIndex={0} aria-label="Value by outcome">
        <table className="outcomes">
          <caption>Cash + settlement payout by outcome. “Change” is guaranteed by the minimum outputs of this one transaction.</caption>
          <thead>
            <tr>
              <th scope="col">Outcome</th>
              <th scope="col" className="r">Now (snapshot)</th>
              <th scope="col" className="r">Your limit</th>
              <th scope="col" className="r">{ba ? "Baseline change" : exampleReject ? "Closest single sale (rejected)" : "Baseline change"}</th>
              <th scope="col" className="r">ExitPlan change</th>
              <th scope="col" className="r">ExitPlan after</th>
            </tr>
          </thead>
          <tbody>
            {states.map((s) => {
              const db = baseShown?.deltas.find((d) => d.state === s);
              const de = ex?.deltas.find((d) => d.state === s);
              const lim = (ex ?? ba ?? result.exitplan[0])?.deltas.find((d) => d.state === s)?.allowed ?? 0n;
              return (
                <tr key={s} className={s === "cancel" ? "row-cancel" : undefined}>
                  <th scope="row">{stateLabel(s, legNames)}</th>
                  <td className="r num">{usd(before.get(s)!)}</td>
                  <td className="r num">{lim === 0n ? "0.00" : `−${usd(lim)}`}</td>
                  <td className="r num">{db ? <Delta d={db.minDelta} ok={db.ok} /> : <span className="muted">—</span>}</td>
                  <td className="r num">{de ? <Delta d={de.minDelta} ok={de.ok} /> : <span className="muted">—</span>}</td>
                  <td className="r num">{de ? usd(before.get(s)! + de.minDelta) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="plans">
        <PlanCard title="Baseline: redeem pairs + at most 1 sale" e={ba} legNames={legNames} kind="baseline" />
        <PlanCard title="ExitPlan: redeem pairs + up to 2 sales" e={ex} legNames={legNames} kind="exitplan" />
      </div>

      {exampleReject && (
        <p className="reject small">
          <strong>{ba ? "A single sale that reaches the cash but breaks a limit:" : "Why single sales fail here:"}</strong> e.g. selling {tok(exampleReject.plan.sells[0].amount)} {legNames[exampleReject.plan.sells[0].leg]} {exampleReject.plan.sells[0].side.toUpperCase()} reaches the cash but{" "}
          {exampleReject.rejectReasons.filter((r) => r.startsWith("reduction")).map((r) => stateLabel(r.split(" in ")[1], legNames)).join(", ")} would drop more than your limit.
        </p>
      )}

      <details className="method small">
        <summary>How this was compared</summary>
        <p>Both methods start from the same snapshot, redeem every YES+NO pair first, and use the same quantity candidates and the same ranking: feasible → smallest worst-outcome reduction → lower fee → fewer instructions → more cash. ExitPlan’s candidates include every baseline candidate.</p>
        <p>Candidates: baseline {result.report.candidates.baseline}, ExitPlan {result.report.candidates.exitplan} · feasible {result.report.feasible.baseline} / {result.report.feasible.exitplan} · {result.report.quoteCalls} local quotes in {result.report.elapsedMs} ms{result.report.truncated ? " · truncated at the candidate cap" : ""}.</p>
        <p>Pair redemption is value-neutral (1 YES + 1 NO = 1 mUSDC in every outcome); it is not profit.</p>
      </details>
    </div>
  );
}

function Delta({ d, ok }: { d: bigint; ok: boolean }) {
  return (
    <span className={ok ? "ok" : "bad"}>
      {usdSigned(d)} <span className="tag">{ok ? "✓ within" : "✕ over limit"}</span>
    </span>
  );
}
