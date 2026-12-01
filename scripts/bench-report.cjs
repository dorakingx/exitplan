// Aggregate fork benchmark runs (artifacts/runs/*/result.json) into artifacts/runs/benchmark-summary.json
// and print a Markdown table. Uses the LATEST run per case id.
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "artifacts", "runs");
const latest = {};
for (const r of fs.readdirSync(dir).sort()) {
  const f = path.join(dir, r, "result.json");
  if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  if (!j.case || !j.exact) continue; // Devnet execution runs have a different schema
  latest[j.case.id] = j;
}
const m = (x) => (x === undefined ? "—" : (Number(x) / 1e6).toFixed(3));
const rows = [];
for (const id of Object.keys(latest).sort()) {
  const j = latest[id];
  const eb = j.exact.baselineBest, ee = j.exact.exitplanBest;
  let verdict;
  if (!ee) verdict = "no plan (both)";
  else if (!eb) verdict = "feasibility: only ExitPlan";
  else if (BigInt(ee.maxReduction) < BigInt(eb.maxReduction)) verdict = "value: smaller worst reduction";
  else verdict = "no difference";
  const fe = j.finished.exitplan;
  rows.push({
    id, kind: id.startsWith("dev") ? "development" : "held-out", run: j.runId, note: j.case.note,
    exactBaseline: eb ? { plan: eb.id, gMin: eb.gMin, maxReduction: eb.maxReduction } : null,
    exactExitPlan: ee ? { plan: ee.id, gMin: ee.gMin, maxReduction: ee.maxReduction } : null,
    estimateBaseline: j.estimate.baselineBest ? j.estimate.baselineBest.id : null,
    estimateExitPlan: j.estimate.exitplanBest ? j.estimate.exitplanBest.id : null,
    candidates: j.exact.report.candidates, feasible: j.exact.report.feasible,
    estimateErrorMaxRaw: j.estimateError.maxAbs, verdict,
    finished: fe ? { simOk: fe.sim.ok, cu: fe.sim.cu, size: fe.size, verifyOk: fe.verify.ok, deltaErrs: fe.deltaErrs, simCashDelta: fe.simCashDelta, gMin: fe.gMin } : null,
  });
}
fs.writeFileSync(path.join(dir, "benchmark-summary.json"), JSON.stringify(rows, null, 2) + "\n");
console.log("| case | type | baseline (exact) worst reduction | ExitPlan (exact) worst reduction | ExitPlan plan | feasible base/ExitPlan | verdict | finished tx: sim · CU · bytes · checks |");
console.log("|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  const b = r.exactBaseline ? `${m(r.exactBaseline.maxReduction)} (G ${m(r.exactBaseline.gMin)})` : "none";
  const e = r.exactExitPlan ? `${m(r.exactExitPlan.maxReduction)} (G ${m(r.exactExitPlan.gMin)})` : "none";
  const f = r.finished ? `${r.finished.simOk ? "ok" : "FAIL"} · ${Number(r.finished.cu).toLocaleString("en")} · ${r.finished.size} · ${r.finished.verifyOk && r.finished.deltaErrs.length === 0 ? "pass" : "FAIL"}` : "—";
  console.log(`| ${r.id} | ${r.kind} | ${b} | ${e} | ${r.exactExitPlan ? r.exactExitPlan.plan : "—"} | ${r.feasible.baseline}/${r.feasible.exitplan} | ${r.verdict} | ${f} |`);
}
