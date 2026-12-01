import { PublicKey } from "@solana/web3.js";

/**
 * Devnet allow-list. The same program id also exists on mainnet, so the program id alone never
 * identifies the cluster: every send boundary checks the genesis hash, program, collateral mint and wallet.
 * Genesis hash: confirmed 2026-12-01 against https://api.devnet.solana.com getGenesisHash
 * and Solana's published devnet genesis (see docs/sources.md).
 */
export const DEVNET = {
  rpc: "https://api.devnet.solana.com",
  genesisHash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  collateralMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  collateralDecimals: 6,
  protocolDao: new PublicKey("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph"),
  explorerTx: (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`,
  explorerAccount: (a: string) => `https://solscan.io/account/${a}?cluster=devnet`,
} as const;

export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/** Account discriminators from the pinned IDL (@pm-amm/sdk 0.2.0, sha256 c1b26cbf…). */
export const DISC = {
  GroupMarket: Uint8Array.from([64, 120, 105, 242, 92, 182, 3, 113]),
  Market: Uint8Array.from([219, 190, 213, 55, 0, 227, 198, 154]),
  swap: Uint8Array.from([248, 198, 158, 145, 225, 117, 135, 200]),
  redeemPair: Uint8Array.from([157, 102, 125, 192, 31, 48, 165, 114]),
} as const;

/** Minimum seconds before endTs to allow a send (time for signature + confirmation). */
export const MIN_SECONDS_BEFORE_END = 600;
/** SOL fee policy. */
export const PRIORITY_MICROLAMPORTS_MAX = 50_000;
export const CU_LIMIT_CAP = 1_400_000;
