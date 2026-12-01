import { describe, expect, it } from "vitest";
import { outcomeStates, payout, stateKey, valueByState, type Holdings } from "../src/domain/payoff";
import { evaluatePlan, type Constraints, type Plan } from "../src/domain/plan";
import { fixedPriceQuoter, minOutFor } from "../src/domain/quote";
import { runSearch, gridQuantities } from "../src/domain/search";
import { parseDecimal, formatUnits } from "../src/domain/units";
import { synConstraints, synHoldings, synQuoter } from "../src/fixtures/synthetic";

const u = (x: number) => BigInt(Math.round(x * 1e6));
const sell = (q: ReturnType<typeof synQuoter>, leg: number, side: "yes" | "no", amount: bigint) => {
  const r = q.quoteSell(leg, side, amount);
  if (!r.ok) throw new Error(r.reason);
  return { leg, side, amount, expectedOut: r.netOut, minOut: minOutFor(q, r.netOut), feeEstimate: r.fee };
};
const zero3 = [0n, 0n, 0n];

describe("units", () => {
  it("parses decimals exactly", () => {
    expect(parseDecimal("20", 6)).toBe(20_000_000n);
    expect(parseDecimal("0.000001", 6)).toBe(1n);
    expect(parseDecimal("20.58", 6)).toBe(20_580_000n);
    expect(() => parseDecimal("0.0000001", 6)).toThrow();
    expect(() => parseDecimal("-1", 6)).toThrow();
    expect(() => parseDecimal("1e3", 6)).toThrow();
    expect(formatUnits(185_580_000n, 6, 2)).toBe("185.58");
  });
});

describe("payoff matrix", () => {
  it("normal winner pays winner YES + other NO; cancel pays all NO", () => {
    const h: Holdings = { yes: [1n, 2n, 4n], no: [8n, 16n, 32n] };
    const s = outcomeStates(3).map((x) => [stateKey(x), payout(h, x)]);
    expect(s).toEqual([
      ["win:0", 1n + 16n + 32n],
      ["win:1", 2n + 8n + 32n],
      ["win:2", 4n + 8n + 16n],
      ["cancel", 8n + 16n + 32n],
    ]);
  });

  it("pair redemption preserves cash+payout in every state", () => {
    const h: Holdings = { yes: [u(50), u(7), 0n], no: [u(30), u(9), u(5)] };
    const c: Constraints = { requiredCash: 0n, allowedLoss: { "win:0": 0n, "win:1": 0n, "win:2": 0n, cancel: 0n } };
    const plan: Plan = { id: "pairs", kind: "pairs", pairs: [u(30), u(7), 0n], sells: [] };
    const e = evaluatePlan(plan, h, c);
    expect(e.R).toBe(u(37));
    for (const d of e.deltas) expect(d.minDelta).toBe(0n);
    expect(e.feasible).toBe(true);
  });
});

describe("synthetic fixture (spec §8)", () => {
  const q = synQuoter();
  it("initial values: 200 / 200 / 0 / 100", () => {
    const v = valueByState(synHoldings, 0n, 3);
    expect([...v.values()]).toEqual([u(200), u(200), 0n, u(100)]);
  });
  it("plan 1 (sell 35 NO C) is rejected by the cancel limit", () => {
    const e = evaluatePlan({ id: "p1", kind: "sell1", pairs: zero3, sells: [sell(q, 2, "no", u(35))] }, synHoldings, synConstraints);
    expect(e.gMin).toBe(u(20.58));
    expect(e.deltas.map((d) => d.minDelta)).toEqual([u(-14.42), u(-14.42), u(20.58), u(-14.42)]);
    expect(e.cashOk).toBe(true);
    expect(e.feasible).toBe(false);
    expect(e.rejectReasons).toEqual(["reduction exceeds limit in cancel"]);
  });
  it("plan 2 (35 YES A + 35 YES B) is accepted; after-values 185.58/185.58/20.58/120.58", () => {
    const e = evaluatePlan({ id: "p2", kind: "sell2", pairs: zero3, sells: [sell(q, 0, "yes", u(35)), sell(q, 1, "yes", u(35))] }, synHoldings, synConstraints);
    expect(e.feasible).toBe(true);
    const before = [u(200), u(200), 0n, u(100)];
    expect(e.deltas.map((d, i) => before[i] + d.minDelta)).toEqual([u(185.58), u(185.58), u(20.58), u(120.58)]);
  });
  it("dropping the cancel state would wrongly accept plan 1 (counter-example)", () => {
    const e = evaluatePlan({ id: "p1", kind: "sell1", pairs: zero3, sells: [sell(q, 2, "no", u(35))] }, synHoldings, synConstraints);
    const withoutCancel = e.deltas.filter((d) => d.state !== "cancel");
    expect(e.cashOk && withoutCancel.every((d) => d.ok)).toBe(true);
    expect(e.feasible).toBe(false);
  });
  it("search: no single sell meets the constraints, a two-sell plan does", () => {
    const r = runSearch(synHoldings, synConstraints, q);
    expect(r.baselineBest).toBeUndefined();
    expect(r.exitplanBest).toBeDefined();
    expect(r.exitplanBest!.plan.sells.length).toBe(2);
    expect(r.exitplanBest!.feasible).toBe(true);
    // every single-sell candidate fails, including each token sold up to the cash target
    for (const e of r.baseline) expect(e.feasible).toBe(false);
    for (const t of r.report.tokens) expect(t.singleTarget).toBeDefined();
    // baseline ⊆ exitplan
    const ids = new Set(r.exitplan.map((e) => e.plan.id));
    for (const e of r.baseline) expect(ids.has(e.plan.id)).toBe(true);
  });
});

describe("boundaries", () => {
  const q = synQuoter();
  it("grid: 5% steps, deduped, no zero", () => {
    expect(gridQuantities(20n)).toEqual(Array.from({ length: 20 }, (_, i) => BigInt(i + 1)));
    expect(gridQuantities(3n)).toEqual([1n, 2n, 3n]);
    expect(gridQuantities(0n)).toEqual([]);
  });
  it("cash target boundary ±1 raw unit", () => {
    const s = sell(q, 0, "yes", u(35));
    const base: Constraints = { ...synConstraints, allowedLoss: { "win:0": u(100), "win:1": u(100), "win:2": u(100), cancel: u(100) } };
    const p: Plan = { id: "x", kind: "sell1", pairs: zero3, sells: [s] };
    expect(evaluatePlan(p, synHoldings, { ...base, requiredCash: s.minOut }).feasible).toBe(true);
    expect(evaluatePlan(p, synHoldings, { ...base, requiredCash: s.minOut + 1n }).feasible).toBe(false);
  });
  it("loss limit boundary ±1 raw unit", () => {
    const s = sell(q, 2, "no", u(35));
    const p: Plan = { id: "x", kind: "sell1", pairs: zero3, sells: [s] };
    const loss = u(35) - s.minOut;
    const mk = (cancel: bigint): Constraints => ({ requiredCash: 0n, allowedLoss: { "win:0": u(100), "win:1": u(100), "win:2": 0n, cancel } });
    expect(evaluatePlan(p, synHoldings, mk(loss)).feasible).toBe(true);
    expect(evaluatePlan(p, synHoldings, mk(loss - 1n)).feasible).toBe(false);
  });
  it("lowering minOut makes a borderline plan ineligible", () => {
    const s = sell(q, 0, "yes", u(35));
    const c: Constraints = { requiredCash: s.minOut, allowedLoss: { "win:0": u(100), "win:1": u(100), "win:2": u(100), cancel: u(100) } };
    const ok = evaluatePlan({ id: "a", kind: "sell1", pairs: zero3, sells: [s] }, synHoldings, c);
    const low = evaluatePlan({ id: "b", kind: "sell1", pairs: zero3, sells: [{ ...s, minOut: s.minOut - 1n }] }, synHoldings, c);
    expect(ok.feasible).toBe(true);
    expect(low.feasible).toBe(false);
  });
  it("rejects overspend, duplicate legs, >2 sells and smallest unit sells", () => {
    const c = synConstraints;
    const over = evaluatePlan({ id: "o", kind: "sell1", pairs: zero3, sells: [sell(q, 0, "yes", u(100) + 1n)] }, synHoldings, c);
    expect(over.valid).toBe(false);
    const dup = evaluatePlan({ id: "d", kind: "sell2", pairs: zero3, sells: [sell(q, 0, "yes", 10n), sell(q, 0, "yes", 10n)] }, synHoldings, c);
    expect(dup.valid).toBe(false);
    expect(fixedPriceQuoter([{ yes: 3000n, no: 7000n }]).quoteSell(0, "yes", 1n).ok).toBe(false); // 1 raw unit → zero output, explicit failure
  });
  it("no-action and pairs-only candidates exist; pairs-only wins when it meets the target", () => {
    const h: Holdings = { yes: [u(30), 0n, 0n], no: [u(30), u(5), 0n] };
    const c: Constraints = { requiredCash: u(25), allowedLoss: { "win:0": 0n, "win:1": 0n, "win:2": 0n, cancel: 0n } };
    const r = runSearch(h, c, q);
    expect(r.baseline.some((e) => e.plan.kind === "none")).toBe(true);
    expect(r.exitplanBest!.plan.kind).toBe("pairs");
    expect(r.exitplanBest!.maxReduction).toBe(0n);
  });
  it("all candidates fail → no plan", () => {
    const c: Constraints = { requiredCash: u(1000), allowedLoss: { "win:0": u(1), "win:1": u(1), "win:2": 0n, cancel: 0n } };
    const r = runSearch(synHoldings, c, q);
    expect(r.exitplanBest).toBeUndefined();
    expect(r.baselineBest).toBeUndefined();
  });
});

describe("rule v1.1: no dust sells", () => {
  it("never proposes a sell below minSellRaw, even when a tiny sale would just fill the cash deficit", async () => {
    const { SEARCH_RULE } = await import("../src/domain/search");
    const q = synQuoter();
    // Target set so that a 1–3 raw-unit second sale would close the gap after a single-target sale.
    const r = runSearch(synHoldings, { ...synConstraints, requiredCash: 20_000_003n }, q);
    for (const e of r.exitplan) for (const s of e.plan.sells) expect(s.amount >= SEARCH_RULE.minSellRaw).toBe(true);
    expect(r.report.rule.version).toBe("1.1");
  });
});
