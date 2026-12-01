import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { LiveFlow } from "./LiveFlow";
import { SyntheticDemo } from "./SyntheticDemo";
import { short } from "./format";

export function App() {
  const [mode, setMode] = useState<"synthetic" | "live">("synthetic");
  const { publicKey, disconnect, connected } = useWallet();
  return (
    <>
      <header className="top">
        <div className="top-inner">
          <div className="brand">
            <span className="logo" aria-hidden>⇥</span>
            <span className="name">ExitPlan</span>
            <span className="badge" title="Solana Devnet only. mUSDC is mock USDC with no value.">DEVNET · mock USDC</span>
          </div>
          <nav aria-label="Mode" className="modes">
            <button aria-pressed={mode === "synthetic"} onClick={() => setMode("synthetic")}>Synthetic example</button>
            <button aria-pressed={mode === "live"} onClick={() => setMode("live")}>Live Devnet</button>
          </nav>
          {connected && publicKey && (
            <div className="acct"><span className="mono">{short(publicKey.toBase58())}</span> <button className="link" onClick={() => disconnect()}>Disconnect</button></div>
          )}
        </div>
      </header>
      <main>
        <div className="intro">
          <h1>Cash out of a multi-outcome position without guessing which outcome you are giving up.</h1>
          <p>Say how much mUSDC you need now and how much each outcome — including cancellation — may lose. ExitPlan compares pair redemption plus one sale against up to two sales in a single atomic transaction on pm-AMM.</p>
        </div>
        {mode === "synthetic" ? <SyntheticDemo /> : <LiveFlow />}
      </main>
      <footer className="foot">
        <p>Devnet only · pm-AMM program GV1F…N16y · No forecasts, no auto-trading. Guarantees cover this transaction’s difference, not future balances, settlement timing or resolver decisions.</p>
      </footer>
    </>
  );
}
