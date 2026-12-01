import type { Holdings as H } from "../domain/payoff";
import { tok, usd } from "./format";

export function HoldingsTable({ holdings, cash, legNames, prices, caption }: { holdings: H; cash: bigint; legNames: string[]; prices?: (number | undefined)[]; caption: string }) {
  return (
    <div className="table-wrap" tabIndex={0} aria-label="Holdings">
      <table className="holdings">
        <caption>{caption}</caption>
        <thead>
          <tr><th scope="col">Outcome</th><th scope="col" className="r">YES</th><th scope="col" className="r">NO</th>{prices && <th scope="col" className="r">YES price</th>}</tr>
        </thead>
        <tbody>
          {legNames.map((n, i) => (
            <tr key={n + i}>
              <th scope="row">{n}</th>
              <td className="r num">{tok(holdings.yes[i])}</td>
              <td className="r num">{tok(holdings.no[i])}</td>
              {prices && <td className="r num">{prices[i] !== undefined ? prices[i]!.toFixed(3) : "—"}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot><tr><th scope="row">mUSDC cash</th><td className="r num" colSpan={prices ? 3 : 2}>{usd(cash)}</td></tr></tfoot>
      </table>
    </div>
  );
}
