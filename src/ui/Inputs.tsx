import { useId } from "react";
import { parseDecimal } from "../domain/units";
import type { Constraints } from "../domain/plan";
import { D, stateLabel } from "./format";

export interface InputState { cash: string; limits: Record<string, string> }

export function parseInputs(s: InputState): { ok: true; c: Constraints } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  let requiredCash = 0n;
  try { requiredCash = parseDecimal(s.cash, D); if (requiredCash <= 0n) errors.cash = "Enter an amount above 0."; } catch (e) { errors.cash = (e as Error).message; }
  const allowedLoss: Record<string, bigint> = {};
  for (const [k, v] of Object.entries(s.limits)) {
    try { allowedLoss[k] = parseDecimal(v, D); } catch (e) { errors[k] = (e as Error).message; }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, c: { requiredCash, allowedLoss } };
}

export function Inputs({ value, onChange, legNames, errors, disabled }: { value: InputState; onChange: (v: InputState) => void; legNames: string[]; errors: Record<string, string>; disabled?: boolean }) {
  const id = useId();
  return (
    <fieldset className="inputs" disabled={disabled}>
      <legend className="sr-only">Conditions</legend>
      <div className="field field-cash">
        <label htmlFor={`${id}-cash`}>Cash to receive now</label>
        <div className="with-unit">
          <input id={`${id}-cash`} inputMode="decimal" autoComplete="off" value={value.cash} aria-invalid={!!errors.cash} aria-describedby={`${id}-cash-h`} onChange={(e) => onChange({ ...value, cash: e.target.value })} />
          <span className="unit">mUSDC</span>
        </div>
        <p id={`${id}-cash-h`} className={errors.cash ? "err" : "hint"}>{errors.cash ?? "The minimum you need from this one transaction."}</p>
      </div>
      <div className="field-group">
        <p className="group-label" id={`${id}-lim`}>Maximum reduction by outcome</p>
        <p className="hint">How much your cash + final payout may drop in each outcome, including cancellation.</p>
        <div className="limits" role="group" aria-labelledby={`${id}-lim`}>
          {Object.keys(value.limits).map((k) => (
            <div className="field" key={k}>
              <label htmlFor={`${id}-${k}`}>{stateLabel(k, legNames)}</label>
              <div className="with-unit">
                <input id={`${id}-${k}`} inputMode="decimal" autoComplete="off" value={value.limits[k]} aria-invalid={!!errors[k]} onChange={(e) => onChange({ ...value, limits: { ...value.limits, [k]: e.target.value } })} />
                <span className="unit">mUSDC</span>
              </div>
              {errors[k] && <p className="err">{errors[k]}</p>}
            </div>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
