import { formatSigned, formatUnits } from "../domain/units";
export const D = 6;
export const usd = (raw: bigint, digits = 2) => formatUnits(raw, D, digits);
export const usdSigned = (raw: bigint, digits = 2) => formatSigned(raw, D, digits);
export const tok = (raw: bigint, digits = 2) => formatUnits(raw, D, digits);
export const sol = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(6);
export function stateLabel(key: string, legNames: string[]): string {
  if (key === "cancel") return "Cancelled — every NO pays";
  const i = Number(key.split(":")[1]);
  return `${legNames[i] ?? `Leg ${i + 1}`} wins`;
}
export const short = (s: string, n = 4) => `${s.slice(0, n)}…${s.slice(-n)}`;
