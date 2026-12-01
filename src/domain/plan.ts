/**
 * Plans and the difference-constraint check.
 *
 *   G_min      = R + Σ m_i                (R: pair-redemption collateral, m_i: minOutput of sell i, net of fee)
 *   ΔW_min(s)  = G_min − payout_s(D)      (D: every token burned or sold by this plan)
 *   accept iff G_min ≥ required_cash_increase  and  ∀s: ΔW_min(s) ≥ −allowed_loss[s]
 *
 * The guarantee is about the DIFFERENCE this one transaction makes, not the wallet's future balance.
 */
import { type Holdings, type OutcomeState, type Side, emptyHoldings, outcomeStates, payout, stateKey } from "./payoff";

export interface SellStep {
  leg: number;
  side: Side;
  /** Raw outcome tokens sold. */
  amount: bigint;
  /** Estimated net collateral received (after the 2% fee). Informational, never used for acceptance. */
  expectedOut: bigint;
  /** minOutput passed to the program; applied on-chain to the post-fee user_receives. */
  minOut: bigint;
  /** Estimated fee (gross − net). */
  feeEstimate: bigint;
}

export type PlanKind = "none" | "pairs" | "sell1" | "sell2";

export interface Plan {
  id: string;
  kind: PlanKind;
  /** pairs[i] = YES+NO of leg i redeemed (same amount of each). */
  pairs: bigint[];
  sells: SellStep[];
}

export interface Constraints {
  requiredCash: bigint;
  /** allowed_loss keyed by stateKey ("win:0", …, "cancel"). Non-negative raw units. */
  allowedLoss: Record<string, bigint>;
}

export interface StateDelta {
  state: string;
  minDelta: bigint;
  expectedDelta: bigint;
  allowed: bigint;
  ok: boolean;
}

export interface Evaluation {
  plan: Plan;
  valid: boolean;
  invalidReason?: string;
  R: bigint;
  gMin: bigint;
  gExpected: bigint;
  burned: Holdings;
  deltas: StateDelta[];
  cashOk: boolean;
  feasible: boolean;
  /** max over states of max(0, −ΔW_min(s)). */
  maxReduction: bigint;
  feeEstimate: bigint;
  instructionCount: number;
  rejectReasons: string[];
}

export function planInstructionCount(p: Plan): number {
  return p.pairs.filter((x) => x > 0n).length + p.sells.length;
}

/** Burned/sold token vector D for a plan. */
export function burnedTokens(p: Plan, legCount: number): Holdings {
  const d = emptyHoldings(legCount);
  p.pairs.forEach((q, i) => {
    d.yes[i] += q;
    d.no[i] += q;
  });
  for (const s of p.sells) {
    if (s.side === "yes") d.yes[s.leg] += s.amount;
    else d.no[s.leg] += s.amount;
  }
  return d;
}

export function evaluatePlan(p: Plan, holdings: Holdings, c: Constraints): Evaluation {
  const n = holdings.yes.length;
  const burned = burnedTokens(p, n);
  let invalidReason: string | undefined;
  for (let i = 0; i < n && !invalidReason; i++) {
    if (p.pairs[i] < 0n) invalidReason = `negative pair amount on leg ${i}`;
    if (burned.yes[i] > holdings.yes[i]) invalidReason = `uses more YES of leg ${i} than held`;
    if (burned.no[i] > holdings.no[i]) invalidReason = `uses more NO of leg ${i} than held`;
  }
  const legsSold = new Set<number>();
  for (const s of p.sells) {
    if (s.amount <= 0n) invalidReason ??= "sell amount must be > 0";
    if (s.minOut < 0n) invalidReason ??= "minOut must be ≥ 0";
    if (legsSold.has(s.leg)) invalidReason ??= `duplicate sell on leg ${s.leg}`;
    legsSold.add(s.leg);
  }
  if (p.sells.length > 2) invalidReason ??= "more than two sells";

  const R = p.pairs.reduce((a, b) => a + b, 0n);
  const gMin = R + p.sells.reduce((a, s) => a + s.minOut, 0n);
  const gExpected = R + p.sells.reduce((a, s) => a + s.expectedOut, 0n);
  const feeEstimate = p.sells.reduce((a, s) => a + s.feeEstimate, 0n);
  const states: OutcomeState[] = outcomeStates(n);
  const deltas: StateDelta[] = states.map((s) => {
    const k = stateKey(s);
    const lost = payout(burned, s);
    const allowed = c.allowedLoss[k];
    if (allowed === undefined || allowed < 0n) throw new Error(`allowed loss missing/negative for ${k}`);
    const minDelta = gMin - lost;
    return { state: k, minDelta, expectedDelta: gExpected - lost, allowed, ok: minDelta >= -allowed };
  });
  const cashOk = gMin >= c.requiredCash;
  const rejectReasons: string[] = [];
  if (invalidReason) rejectReasons.push(`invalid: ${invalidReason}`);
  if (!cashOk) rejectReasons.push("cash below target");
  for (const d of deltas) if (!d.ok) rejectReasons.push(`reduction exceeds limit in ${d.state}`);
  const maxReduction = deltas.reduce((m, d) => (-d.minDelta > m ? -d.minDelta : m), 0n);
  return {
    plan: p,
    valid: !invalidReason,
    invalidReason,
    R,
    gMin,
    gExpected,
    burned,
    deltas,
    cashOk,
    feasible: !invalidReason && cashOk && deltas.every((d) => d.ok),
    maxReduction,
    feeEstimate,
    instructionCount: planInstructionCount(p),
    rejectReasons,
  };
}

/**
 * Selection rule (fixed before any comparison, identical for baseline and ExitPlan):
 *   1. feasible only
 *   2. smallest maximum per-outcome reduction (ΔW_min)
 *   3. smallest estimated fee
 *   4. fewest program instructions
 *   5. largest G_min
 *   6. plan id (deterministic)
 */
export const SELECTION_RULE = [
  "feasible only",
  "smallest maximum per-outcome reduction of cash+payout (ΔW_min)",
  "smallest estimated swap fee",
  "fewest pm-AMM instructions",
  "largest guaranteed cash G_min",
  "plan id (deterministic tie-break)",
] as const;

export function comparePlans(a: Evaluation, b: Evaluation): number {
  const cmp = (x: bigint, y: bigint) => (x < y ? -1 : x > y ? 1 : 0);
  return (
    cmp(a.maxReduction, b.maxReduction) ||
    cmp(a.feeEstimate, b.feeEstimate) ||
    a.instructionCount - b.instructionCount ||
    cmp(b.gMin, a.gMin) ||
    (a.plan.id < b.plan.id ? -1 : a.plan.id > b.plan.id ? 1 : 0)
  );
}

export function selectBest(evals: Evaluation[]): Evaluation | undefined {
  return evals.filter((e) => e.feasible).sort(comparePlans)[0];
}
