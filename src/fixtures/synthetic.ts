/**
 * Synthetic explainer fixture (NOT market data): fixed sell prices, 2% fee, no price impact.
 * Holdings: YES A = 100, YES B = 100, NO C = 100, cash 0. Prices: YES A 0.30, YES B 0.30, NO C 0.60.
 * Target cash ≥ 20. Allowed reduction: A wins 20, B wins 20, C wins 0, cancel 10.
 */
import type { Holdings } from "../domain/payoff";
import type { Constraints } from "../domain/plan";
import { fixedPriceQuoter } from "../domain/quote";

export const SYN_DECIMALS = 6;
const u = (x: number) => BigInt(x) * 1_000_000n;

export const SYN_LEGS = ["A", "B", "C"] as const;
export const synHoldings: Holdings = { yes: [u(100), u(100), 0n], no: [0n, 0n, u(100)] };
export const synConstraints: Constraints = {
  requiredCash: u(20),
  allowedLoss: { "win:0": u(20), "win:1": u(20), "win:2": 0n, cancel: u(10) },
};
export const synPrices = [
  { yes: 3000n, no: 7000n },
  { yes: 3000n, no: 7000n },
  { yes: 4000n, no: 6000n },
];
export const synQuoter = () => fixedPriceQuoter(synPrices, 0n);
