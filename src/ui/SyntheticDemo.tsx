import { useState } from "react";
import { runSearch, type SearchResult } from "../domain/search";
import { SYN_LEGS, synConstraints, synHoldings, synQuoter } from "../fixtures/synthetic";
import { Comparison } from "./Comparison";
import { HoldingsTable } from "./Holdings";
import { Inputs, parseInputs, type InputState } from "./Inputs";
import { usd } from "./format";

const legNames = SYN_LEGS.map((l) => `Team ${l}`);
const initial: InputState = {
  cash: usd(synConstraints.requiredCash).replace(/\.00$/, ""),
  limits: Object.fromEntries(Object.entries(synConstraints.allowedLoss).map(([k, v]) => [k, usd(v).replace(/\.00$/, "")])),
};

export function SyntheticDemo() {
  const [inputs, setInputs] = useState<InputState>(initial);
  const [result, setResult] = useState<SearchResult | null>(null);
  const parsed = parseInputs(inputs);
  const errors = parsed.ok ? {} : parsed.errors;
  return (
    <div className="flow">
      <div className="banner banner-synthetic" role="note">
        <strong>Synthetic example — not a live market.</strong> Fixed prices (YES A 0.30, YES B 0.30, NO C 0.60), 2% fee, no price impact. Nothing here can be signed.
      </div>
      <section className="step" aria-labelledby="syn-1">
        <h2 id="syn-1"><span className="n">1</span> Holdings</h2>
        <HoldingsTable holdings={synHoldings} cash={0n} legNames={legNames} caption="Example position in one 3-outcome event" />
      </section>
      <section className="step" aria-labelledby="syn-2">
        <h2 id="syn-2"><span className="n">2</span> Conditions</h2>
        <Inputs value={inputs} onChange={(v) => { setInputs(v); setResult(null); }} legNames={legNames} errors={errors} />
        <button className="primary" disabled={!parsed.ok} onClick={() => parsed.ok && setResult(runSearch(synHoldings, parsed.c, synQuoter()))}>Compare plans</button>
      </section>
      {result && (
        <section className="step" aria-labelledby="syn-3">
          <h2 id="syn-3"><span className="n">3</span> Comparison</h2>
          <Comparison result={result} holdings={synHoldings} cash={0n} legNames={legNames} synthetic />
        </section>
      )}
    </div>
  );
}
