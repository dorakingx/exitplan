/**
 * Off-chain ESTIMATE of pm-AMM sells (YesToUsdc / NoToUsdc), mirroring the order of operations in
 * anchor/programs/pm_amm/src/instructions/swap.rs @ d5b407b:
 *   1. accrual::accrue_first(now): price at OLD reserves with L_eff(lastAccrualTs), then reserves
 *      re-derived at L_eff(now) via reserves_from_price (only if totalLpShares > 0 and lZero > 0)
 *   2. L_eff = lZero·√(endTs − now)
 *   3. sell YES Δ: z' = clamp(((y − x) − Δ)/L, ±5.9), y' = L(z'Φ(z')+φ(z')), gross = y − y'
 *      sell NO  Δ: z' = clamp(((y − x) + Δ)/L, ±5.9), x' = L(z'Φ(z')+φ(z')−z'), gross = x − x'
 *   4. fee_out = floor(gross·200/10000); user_receives = gross − fee_out; minOutput applies to user_receives
 *   5. vault ≥ gross, and the solvency guard
 *
 * The program uses I80F48 fixed point and lookup tables (lut::phi_lut / cdf_lut). This module uses
 * double-precision Φ, so results are estimates. Acceptance never relies on them: it uses minOutput,
 * which the program enforces, and the finished transaction is simulated before signing.
 * Note: the SDK's estimateSwapOutput only covers buys (USDC → YES/NO) and ignores the fee.
 */
import { capitalPhi, phi, phiInv } from "@pm-amm/sdk/math";
import type { Side } from "./payoff";
import { type Quoter, type QuoteResult, feeOf } from "./quote";

const TWO_48 = 2 ** 48;
const Z_CLAMP = 5.9;
const P_LO = 0.0001;
const P_HI = 0.9999;

/** Exact-enough conversion of an I80F48 raw (bigint) into a double. */
export function i80f48(raw: bigint): number {
  const SCALE = 1n << 48n;
  return Number(raw / SCALE) + Number(raw % SCALE) / TWO_48;
}

export interface MarketSnapshot {
  /** I80F48 raw values as bigint. */
  lZero: bigint;
  reserveYes: bigint;
  reserveNo: bigint;
  totalLpShares: bigint;
  lastAccrualTs: bigint;
  endTs: bigint;
  resolved: boolean;
  vaultAmount: bigint;
  yesSupply: bigint;
  noSupply: bigint;
  unclaimedExcessYes: bigint;
  unclaimedExcessNo: bigint;
}

export interface AccruedState {
  x: number;
  y: number;
  lEff: number;
}

export function accruedReserves(m: MarketSnapshot, now: bigint): AccruedState | { error: string } {
  if (m.resolved) return { error: "market resolved" };
  if (m.lZero <= 0n) return { error: "no liquidity (lZero = 0)" };
  const tRemNow = m.endTs - now;
  if (tRemNow <= 0n) return { error: "market expired" };
  const l0 = i80f48(m.lZero);
  let x = i80f48(m.reserveYes);
  let y = i80f48(m.reserveNo);
  const lNow = l0 * Math.sqrt(Number(tRemNow));
  const dt = now - m.lastAccrualTs;
  if (m.totalLpShares > 0n && dt > 0n) {
    const tRemOld = m.endTs - m.lastAccrualTs;
    const lOld = l0 * Math.sqrt(Number(tRemOld));
    const p = Math.min(P_HI, Math.max(P_LO, capitalPhi((y - x) / lOld)));
    const u = phiInv(p);
    const ph = phi(u);
    x = lNow * (u * p + ph - u);
    y = lNow * (u * p + ph);
  }
  return { x, y, lEff: lNow };
}

/** YES price (probability) after accrual at `now`. */
export function yesPrice(m: MarketSnapshot, now: bigint): number | undefined {
  const a = accruedReserves(m, now);
  if ("error" in a) return undefined;
  return capitalPhi((a.y - a.x) / a.lEff);
}

export function quotePmAmmSell(m: MarketSnapshot, side: Side, amount: bigint, now: bigint): QuoteResult {
  if (amount <= 0n) return { ok: false, reason: "amount must be > 0" };
  const a = accruedReserves(m, now);
  if ("error" in a) return { ok: false, reason: a.error };
  const { x, y, lEff } = a;
  const d = Number(amount);
  let gross: number;
  let xn: number;
  let yn: number;
  if (side === "yes") {
    const z = Math.min(Z_CLAMP, Math.max(-Z_CLAMP, (y - x - d) / lEff));
    yn = lEff * (z * capitalPhi(z) + phi(z));
    xn = yn - lEff * z;
    gross = y - yn;
  } else {
    const z = Math.min(Z_CLAMP, Math.max(-Z_CLAMP, (y - x + d) / lEff));
    xn = lEff * (z * capitalPhi(z) + phi(z) - z);
    yn = xn + lEff * z;
    gross = x - xn;
  }
  if (!Number.isFinite(gross)) return { ok: false, reason: "numeric failure" };
  const grossOut = BigInt(Math.max(0, Math.floor(gross)));
  if (grossOut <= 0n) return { ok: false, reason: "InsufficientOutput (zero output)" };
  if (m.vaultAmount < grossOut) return { ok: false, reason: "InsufficientVault (vault < gross output)" };
  // Solvency guard (approximate — reserves are estimates).
  const postYs = side === "yes" ? m.yesSupply - amount : m.yesSupply;
  const postNs = side === "no" ? m.noSupply - amount : m.noSupply;
  const postVault = m.vaultAmount - grossOut;
  const owedY = postYs + BigInt(Math.max(0, Math.floor(xn))) + m.unclaimedExcessYes;
  const owedN = postNs + BigInt(Math.max(0, Math.floor(yn))) + m.unclaimedExcessNo;
  const obligation = owedY > owedN ? owedY : owedN;
  if (postVault < obligation) return { ok: false, reason: "InsufficientVault (solvency guard, estimated)" };
  const fee = feeOf(grossOut);
  return { ok: true, grossOut, fee, netOut: grossOut - fee };
}

export function pmAmmQuoter(markets: MarketSnapshot[], now: bigint, slippageBps: bigint): Quoter {
  return {
    name: `pm-AMM estimate @ ${now} (slippage ${slippageBps} bps)`,
    slippageBps,
    quoteSell(leg, side, amount) {
      const m = markets[leg];
      if (!m) return { ok: false, reason: "unknown leg" };
      return quotePmAmmSell(m, side, amount, now);
    },
  };
}

/**
 * Redeeming pairs burns equal YES+NO and pays the same raw collateral from the vault; it does not
 * touch reserves, L or accrual (redeem_pair.rs). Applying it to the snapshot only updates
 * supplies and the vault.
 */
export function applyRedeemToSnapshot(m: MarketSnapshot, amount: bigint): MarketSnapshot {
  return { ...m, yesSupply: m.yesSupply - amount, noSupply: m.noSupply - amount, vaultAmount: m.vaultAmount - amount };
}
