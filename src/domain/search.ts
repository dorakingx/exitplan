/**
 * Candidate generation and fair baseline-vs-ExitPlan comparison.
 *
 * Scope: every sell candidate first redeems ALL pairs (common pre-step, same R for both methods).
 * "No action" and "pairs only" are kept as separate candidates. This does not claim that redeeming
 * all pairs first is optimal over every possible sequence.
 *
 * Quantity rule (frozen before comparison, recorded in the report):
 *  - grid: for each residual token, floor(r·k/20), k = 1..20, deduplicated, zeros removed
 *  - single-target: smallest q with R + m(q) ≥ target, plus q±1 (only when monotonicity was verified)
 *  - initial set I_t = grid ∪ single-target
 *  - pairs over tokens on different legs: I_a × I_b, plus for each ordered (a, b) and q1 ∈ I_a the
 *    smallest q2 that fills the remaining cash deficit, with q2±1 (only when monotonic)
 *  - pair-added quantities are NOT fed back as first sells (no recursion); every sell appearing in a
 *    frozen pair is also passed to the baseline as a single-sell candidate
 *  Baseline = none + pairs-only + (pairs + 0..1 sell).  ExitPlan = baseline ∪ (pairs + 2 sells on different legs).
 *  v1.1: every sell must be ≥ SEARCH_RULE.minSellRaw (applies identically to both methods).
 */
import type { Holdings, Side } from "./payoff";
import { type Constraints, type Evaluation, type Plan, type SellStep, evaluatePlan, selectBest, SELECTION_RULE } from "./plan";
import { type Quoter, minOutFor } from "./quote";
import { minBig } from "./units";

export interface Token {
  leg: number;
  side: Side;
  residual: bigint;
}

export const SEARCH_RULE = {
  version: "1.1",
  /** Sells below 0.01 token (10,000 raw units) are excluded: economically dust, and the program's
   *  fixed-point output can round to 0 there (observed on Devnet: a 1-unit sell → InsufficientOutput). */
  minSellRaw: 10_000n,
  gridSteps: 20,
  singleTargetBoundary: [-1n, 0n, 1n],
  pairFillBoundary: [-1n, 0n, 1n],
  maxSells: 2,
  maxCandidates: 50_000,
} as const;

export interface TokenDiagnostics {
  leg: number;
  side: Side;
  residual: string;
  gridSize: number;
  monotonic: boolean;
  monotonicNote: string;
  singleTarget?: string;
}

export interface SearchReport {
  rule: typeof SEARCH_RULE;
  selectionRule: readonly string[];
  quoter: string;
  R: string;
  tokens: TokenDiagnostics[];
  quoteCalls: number;
  quoteFailures: Record<string, number>;
  candidates: { baseline: number; exitplan: number; pairsOnly: number; none: number };
  truncated: boolean;
  feasible: { baseline: number; exitplan: number };
  rejectReasons: Record<string, number>;
  elapsedMs: number;
}

export interface SearchResult {
  baselineBest?: Evaluation;
  exitplanBest?: Evaluation;
  baseline: Evaluation[];
  exitplan: Evaluation[];
  report: SearchReport;
}

/** Full pair redemption amounts. */
export function fullPairs(h: Holdings): bigint[] {
  return h.yes.map((y, i) => minBig(y, h.no[i]));
}

export function residualTokens(h: Holdings, pairs: bigint[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < h.yes.length; i++) {
    const ry = h.yes[i] - pairs[i];
    const rn = h.no[i] - pairs[i];
    if (ry > 0n) out.push({ leg: i, side: "yes", residual: ry });
    if (rn > 0n) out.push({ leg: i, side: "no", residual: rn });
  }
  return out;
}

export function gridQuantities(r: bigint, steps = SEARCH_RULE.gridSteps): bigint[] {
  const s = new Set<bigint>();
  for (let k = 1; k <= steps; k++) {
    const q = (r * BigInt(k)) / BigInt(steps);
    if (q > 0n) s.add(q);
  }
  return [...s].sort((a, b) => (a < b ? -1 : 1));
}

export function runSearch(holdings: Holdings, c: Constraints, quoter: Quoter): SearchResult {
  const t0 = performance.now();
  const n = holdings.yes.length;
  const pairs = fullPairs(holdings);
  const R = pairs.reduce((a, b) => a + b, 0n);
  const tokens = residualTokens(holdings, pairs);
  const failures: Record<string, number> = {};
  let quoteCalls = 0;
  const cache = new Map<string, SellStep | null>();
  const tk = (t: Token) => `${t.leg}:${t.side}`;

  const sellOf = (t: Token, q: bigint): SellStep | null => {
    const key = `${tk(t)}:${q}`;
    if (cache.has(key)) return cache.get(key)!;
    if (q < SEARCH_RULE.minSellRaw) { failures["below minimum sell size"] = (failures["below minimum sell size"] ?? 0) + 1; cache.set(key, null); return null; }
    quoteCalls++;
    const r = quoter.quoteSell(t.leg, t.side, q);
    let step: SellStep | null = null;
    if (r.ok) step = { leg: t.leg, side: t.side, amount: q, expectedOut: r.netOut, minOut: minOutFor(quoter, r.netOut), feeEstimate: r.fee };
    else failures[r.reason] = (failures[r.reason] ?? 0) + 1;
    cache.set(key, step);
    return step;
  };

  // Monotonicity check on the grid: every quote ok and minOut non-decreasing.
  const diag: TokenDiagnostics[] = [];
  const grids = new Map<string, bigint[]>();
  const monotonic = new Map<string, boolean>();
  for (const t of tokens) {
    const g = gridQuantities(t.residual).filter((q) => q >= SEARCH_RULE.minSellRaw);
    grids.set(tk(t), g);
    let ok = true;
    let note = "grid quotes ok and minOut non-decreasing";
    let prev = -1n;
    for (const q of g) {
      const s = sellOf(t, q);
      if (!s) { ok = false; note = `quote failed at q=${q}`; break; }
      if (s.minOut < prev) { ok = false; note = `minOut decreased at q=${q}`; break; }
      prev = s.minOut;
    }
    monotonic.set(tk(t), ok);
    diag.push({ leg: t.leg, side: t.side, residual: t.residual.toString(), gridSize: g.length, monotonic: ok, monotonicNote: ok ? note : `${note}; inverse search disabled, grid only` });
  }

  /** Smallest q in [1, residual] with minOut(q) ≥ need; undefined if unreachable / not monotonic. */
  const inverse = (t: Token, need: bigint): bigint | undefined => {
    if (!monotonic.get(tk(t))) return undefined;
    if (need <= 0n) return undefined;
    const top = sellOf(t, t.residual);
    if (!top || top.minOut < need) return undefined;
    let lo = SEARCH_RULE.minSellRaw, hi = t.residual;
    if (lo > hi) return undefined;
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      const s = sellOf(t, mid);
      if (!s) return undefined; // a failure inside a verified-monotone range: stop inverse search
      if (s.minOut >= need) hi = mid; else lo = mid + 1n;
    }
    // Boundary verification: lo satisfies, lo−1 does not.
    const s = sellOf(t, lo);
    if (!s || s.minOut < need) return undefined;
    if (lo > SEARCH_RULE.minSellRaw) { const b = sellOf(t, lo - 1n); if (b && b.minOut >= need) return undefined; }
    return lo;
  };

  const inRange = (t: Token, q: bigint) => q >= SEARCH_RULE.minSellRaw && q <= t.residual;
  const need = c.requiredCash - R;
  const initial = new Map<string, bigint[]>();
  for (const t of tokens) {
    const set = new Set(grids.get(tk(t))!);
    const q = inverse(t, need);
    if (q !== undefined) {
      for (const b of SEARCH_RULE.singleTargetBoundary) if (inRange(t, q + b)) set.add(q + b);
      diag.find((d) => d.leg === t.leg && d.side === t.side)!.singleTarget = q.toString();
    }
    initial.set(tk(t), [...set].sort((a, b) => (a < b ? -1 : 1)));
  }

  // Frozen two-sell candidates.
  const pairPlans: SellStep[][] = [];
  const seenPair = new Set<string>();
  let truncated = false;
  const addPair = (a: SellStep, b: SellStep) => {
    const [x, y] = a.leg < b.leg ? [a, b] : [b, a];
    const key = `${x.leg}:${x.side}:${x.amount}|${y.leg}:${y.side}:${y.amount}`;
    if (seenPair.has(key)) return;
    if (seenPair.size >= SEARCH_RULE.maxCandidates) { truncated = true; return; }
    seenPair.add(key);
    pairPlans.push([x, y]);
  };
  for (let i = 0; i < tokens.length; i++) {
    for (let j = 0; j < tokens.length; j++) {
      if (i === j) continue;
      const a = tokens[i], b = tokens[j];
      if (a.leg === b.leg) continue;
      for (const q1 of initial.get(tk(a))!) {
        const s1 = sellOf(a, q1);
        if (!s1) continue;
        if (i < j) for (const q2 of initial.get(tk(b))!) { const s2 = sellOf(b, q2); if (s2) addPair(s1, s2); }
        const deficit = c.requiredCash - R - s1.minOut;
        const q2 = inverse(b, deficit);
        if (q2 !== undefined)
          for (const d of SEARCH_RULE.pairFillBoundary) if (inRange(b, q2 + d)) { const s2 = sellOf(b, q2 + d); if (s2) addPair(s1, s2); }
      }
    }
  }

  // Singles: initial sets ∪ every sell that appears in a frozen pair.
  const singles = new Map<string, SellStep>();
  for (const t of tokens) for (const q of initial.get(tk(t))!) { const s = sellOf(t, q); if (s) singles.set(`${tk(t)}:${q}`, s); }
  for (const [a, b] of pairPlans) for (const s of [a, b]) singles.set(`${s.leg}:${s.side}:${s.amount}`, s);

  const zero = Array.from({ length: n }, () => 0n);
  const none: Plan = { id: "none", kind: "none", pairs: zero, sells: [] };
  const pairsOnly: Plan = { id: "pairs", kind: "pairs", pairs, sells: [] };
  const label = (s: SellStep) => `${s.side}${s.leg}x${s.amount}`;
  const singlePlans: Plan[] = [...singles.values()].map((s) => ({ id: `s1:${label(s)}`, kind: "sell1", pairs, sells: [s] }));
  const twoPlans: Plan[] = pairPlans.map(([a, b]) => ({ id: `s2:${label(a)}+${label(b)}`, kind: "sell2", pairs, sells: [a, b] }));

  const base = [none, ...(R > 0n ? [pairsOnly] : []), ...singlePlans].map((p) => evaluatePlan(p, holdings, c));
  const extra = twoPlans.map((p) => evaluatePlan(p, holdings, c));
  const exitplan = [...base, ...extra];
  const rejectReasons: Record<string, number> = {};
  for (const e of exitplan) for (const r of e.rejectReasons) rejectReasons[r] = (rejectReasons[r] ?? 0) + 1;

  return {
    baselineBest: selectBest(base),
    exitplanBest: selectBest(exitplan),
    baseline: base,
    exitplan,
    report: {
      rule: SEARCH_RULE,
      selectionRule: SELECTION_RULE,
      quoter: quoter.name,
      R: R.toString(),
      tokens: diag,
      quoteCalls,
      quoteFailures: failures,
      candidates: { baseline: base.length, exitplan: exitplan.length, pairsOnly: R > 0n ? 1 : 0, none: 1 },
      truncated,
      feasible: { baseline: base.filter((e) => e.feasible).length, exitplan: exitplan.filter((e) => e.feasible).length },
      rejectReasons,
      elapsedMs: Math.round(performance.now() - t0),
    },
  };
}
