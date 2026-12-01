/**
 * Integer money/quantity helpers. All amounts are raw base units held as bigint.
 * No JavaScript floating point is used for amount comparison.
 */

const DECIMAL_RE = /^\s*(\d+)(?:\.(\d*))?\s*$/;

/** Parse a non-negative decimal string ("20", "20.5", "0.000001") into raw units. Rejects excess precision. */
export function parseDecimal(input: string, decimals: number): bigint {
  const m = DECIMAL_RE.exec(input);
  if (!m) throw new Error(`Not a non-negative decimal number: "${input}"`);
  const whole = m[1];
  const frac = m[2] ?? "";
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimal places are allowed`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Format raw units as a fixed decimal string. `digits` limits fractional digits (truncating toward zero). */
export function formatUnits(raw: bigint, decimals: number, digits = decimals): string {
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  let frac = (abs % base).toString().padStart(decimals, "0").slice(0, digits);
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "−" : ""}${wholeStr}${digits > 0 ? "." + frac : ""}`;
}

/** Signed formatting with explicit "+" for positive values. */
export function formatSigned(raw: bigint, decimals: number, digits = 2): string {
  if (raw > 0n) return "+" + formatUnits(raw, decimals, digits);
  if (raw === 0n) return formatUnits(0n, decimals, digits);
  return formatUnits(raw, decimals, digits);
}

export const minBig = (a: bigint, b: bigint) => (a < b ? a : b);
export const maxBig = (a: bigint, b: bigint) => (a > b ? a : b);

/** floor(a * num / den) for non-negative a. */
export function mulDivFloor(a: bigint, num: bigint, den: bigint): bigint {
  if (den <= 0n) throw new Error("den must be > 0");
  return (a * num) / den;
}
