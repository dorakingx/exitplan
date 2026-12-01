/**
 * Sell quoters. A quoter maps (leg, side, raw amount) → estimated gross/fee/net collateral.
 * Failures (expired market, solvency guard, zero output…) are explicit — never folded into "0 output".
 */
import type { Side } from "./payoff";

export type QuoteResult =
  | { ok: true; grossOut: bigint; fee: bigint; netOut: bigint }
  | { ok: false; reason: string };

export interface Quoter {
  readonly name: string;
  quoteSell(leg: number, side: Side, amount: bigint): QuoteResult;
  /** minOut = floor(netOut × (10000 − slippageBps) / 10000). */
  readonly slippageBps: bigint;
}

/** pm-AMM swap fee: 2% of the USDC leg, floor(amount·200/10000) (swap.rs fee_of). */
export const SWAP_FEE_BPS = 200n;
export const feeOf = (gross: bigint) => (gross * SWAP_FEE_BPS) / 10_000n;

export function minOutFor(q: Quoter, netOut: bigint): bigint {
  return (netOut * (10_000n - q.slippageBps)) / 10_000n;
}

/**
 * Fixed-price quoter for the synthetic explainer fixture. Ignores price impact, time and liquidity.
 * priceBps[leg][side] is the sell price in basis points of 1 collateral unit per token unit.
 */
export function fixedPriceQuoter(priceBps: { yes: bigint; no: bigint }[], slippageBps = 0n): Quoter {
  return {
    name: "fixed-price (synthetic, no price impact)",
    slippageBps,
    quoteSell(leg, side, amount) {
      if (amount <= 0n) return { ok: false, reason: "amount must be > 0" };
      const p = priceBps[leg]?.[side];
      if (p === undefined) return { ok: false, reason: "no price" };
      const gross = (amount * p) / 10_000n;
      if (gross <= 0n) return { ok: false, reason: "zero output" };
      const fee = feeOf(gross);
      return { ok: true, grossOut: gross, fee, netOut: gross - fee };
    },
  };
}
