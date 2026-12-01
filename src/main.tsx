import "./polyfill";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { DEVNET } from "./chain/config";
import { App } from "./ui/App";
import "./ui/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConnectionProvider endpoint={DEVNET.rpc} config={{ commitment: "confirmed" }}>
      {/* wallets=[]: Wallet Standard wallets (Phantom, Solflare, Backpack…) are detected automatically */}
      <WalletProvider wallets={[]} autoConnect={false}>
        <App />
      </WalletProvider>
    </ConnectionProvider>
  </StrictMode>,
);
