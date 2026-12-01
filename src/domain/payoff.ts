/**
 * Payoff model for a complete multi-outcome group of N binary legs.
 *
 * Outcome states: "win:i" for each leg i (leg i YES pays, all other legs' NO pay),
 * and "cancel" (pm-AMM cancel_group_market: every attached leg resolves to Side::No,
 * so every NO pays and every YES pays 0).
 * One raw outcome-token unit pays exactly one raw collateral unit when it wins
 * (redeem_pair: 1 YES + 1 NO = 1 USDC, same raw amount).
 */

export type Side = "yes" | "no";

export interface Holdings {
  /** yes[i], no[i] raw token amounts for leg i. */
  yes: bigint[];
  no: bigint[];
}

export type OutcomeState = { kind: "win"; leg: number } | { kind: "cancel" };

export function outcomeStates(legCount: number): OutcomeState[] {
  const s: OutcomeState[] = [];
  for (let i = 0; i < legCount; i++) s.push({ kind: "win", leg: i });
  s.push({ kind: "cancel" });
  return s;
}

export function stateKey(s: OutcomeState): string {
  return s.kind === "cancel" ? "cancel" : `win:${s.leg}`;
}

/** Does a token of (leg, side) pay 1 in state s? */
export function pays(leg: number, side: Side, s: OutcomeState): boolean {
  if (s.kind === "cancel") return side === "no";
  return s.leg === leg ? side === "yes" : side === "no";
}

/** Settlement payout of a holding vector in state s (raw collateral units). */
export function payout(h: Holdings, s: OutcomeState): bigint {
  let total = 0n;
  for (let i = 0; i < h.yes.length; i++) {
    if (pays(i, "yes", s)) total += h.yes[i];
    if (pays(i, "no", s)) total += h.no[i];
  }
  return total;
}

/** Payout matrix: rows = states, value = cash + payout. */
export function valueByState(h: Holdings, cash: bigint, legCount: number): Map<string, bigint> {
  const m = new Map<string, bigint>();
  for (const s of outcomeStates(legCount)) m.set(stateKey(s), cash + payout(h, s));
  return m;
}

export function emptyHoldings(n: number): Holdings {
  return { yes: Array.from({ length: n }, () => 0n), no: Array.from({ length: n }, () => 0n) };
}

export function cloneHoldings(h: Holdings): Holdings {
  return { yes: [...h.yes], no: [...h.no] };
}
