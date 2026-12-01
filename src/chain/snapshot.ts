/**
 * Read + validate a complete pm-AMM group and a wallet's positions in ONE getMultipleAccounts
 * round (group/clock first, then legs+mints+vaults+wallet ATAs in a second batched call bound by
 * minContextSlot). Everything is checked: owner, discriminator, mint, token owner, decimals.
 */
import { type AccountInfo, type Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { BorshAccountsCoder, type Idl } from "@anchor-lang/core";
import idl from "@pm-amm/sdk/idl/pm_amm.json";
import { DEVNET, DISC, MIN_SECONDS_BEFORE_END } from "./config";
import type { MarketSnapshot } from "../domain/pmamm-quote";
import type { Holdings } from "../domain/payoff";

const coder = new BorshAccountsCoder(idl as unknown as Idl);
/** The coder returns IDL (snake_case) field names; normalise to camelCase. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function decode(name: string, data: Buffer): any {
  const raw = coder.decode(name, data) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
}
const eq = (a: Uint8Array, b: Uint8Array) => a.length >= b.length && b.every((x, i) => a[i] === x);
const big = (x: { toString(): string }) => BigInt(x.toString());

export interface LegSnapshot {
  index: number;
  market: PublicKey;
  name: string;
  authority: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  vault: PublicKey;
  creatorUsdc: PublicKey;
  creatorUsdcExists: boolean;
  amm: MarketSnapshot;
  userYes: PublicKey;
  userNo: PublicKey;
  userYesExists: boolean;
  userNoExists: boolean;
}

export interface GroupSnapshot {
  group: PublicKey;
  groupName: string;
  authority: PublicKey;
  endTs: bigint;
  legs: LegSnapshot[];
  wallet: PublicKey;
  holdings: Holdings;
  cash: bigint;
  userUsdc: PublicKey;
  userUsdcExists: boolean;
  daoUsdc: PublicKey;
  daoUsdcExists: boolean;
  solLamports: bigint;
  clockUnix: bigint;
  contextSlot: number;
  tokenDecimals: number;
  /** sha-256 of the canonical account bytes used (hex). */
  stateHash: string;
}

export class SnapshotError extends Error {
  constructor(public code: "not-found" | "unsupported" | "incomplete" | "wrong-mint" | "resolved" | "expiring" | "layout" | "decimals", msg: string) {
    super(msg);
  }
}

function decodeName(bytes: number[]): string {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(Uint8Array.from(end >= 0 ? bytes.slice(0, end) : bytes));
}

function tokenAmount(ai: AccountInfo<Buffer> | null, mint: PublicKey, owner: PublicKey): bigint | null {
  if (!ai) return null;
  if (!ai.owner.equals(TOKEN_PROGRAM_ID)) throw new SnapshotError("layout", "token account not owned by SPL Token");
  const t = AccountLayout.decode(ai.data);
  if (!new PublicKey(t.mint).equals(mint)) throw new SnapshotError("layout", "token account mint mismatch");
  if (!new PublicKey(t.owner).equals(owner)) throw new SnapshotError("layout", "token account owner mismatch");
  return BigInt(t.amount.toString());
}

function mintInfo(ai: AccountInfo<Buffer> | null): { supply: bigint; decimals: number } {
  if (!ai || !ai.owner.equals(TOKEN_PROGRAM_ID)) throw new SnapshotError("layout", "mint missing or not SPL Token");
  const m = MintLayout.decode(ai.data);
  return { supply: BigInt(m.supply.toString()), decimals: m.decimals };
}

async function sha256Hex(chunks: Uint8Array[]): Promise<string> {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const buf = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function readGroupSnapshot(connection: Connection, group: PublicKey, wallet: PublicKey): Promise<GroupSnapshot> {
  const programId = DEVNET.programId;
  const first = await connection.getMultipleAccountsInfoAndContext([group, SYSVAR_CLOCK_PUBKEY, DEVNET.collateralMint], "confirmed");
  const [gAi, clockAi, usdcMintAi] = first.value;
  if (!gAi) throw new SnapshotError("not-found", "group account not found");
  if (!gAi.owner.equals(programId) || !eq(gAi.data, DISC.GroupMarket)) throw new SnapshotError("unsupported", "not a pm-AMM GroupMarket account");
  const g = decode("GroupMarket", gAi.data);
  const legCount: number = g.legCount;
  if (legCount < 2 || legCount > 3) throw new SnapshotError("unsupported", `MVP supports 2–3 legs; this group has ${legCount}`);
  const legKeys: PublicKey[] = (g.legs as PublicKey[]).slice(0, legCount);
  if (legKeys.some((k) => k.equals(PublicKey.default))) throw new SnapshotError("incomplete", "group is not fully attached");
  if (new Set(legKeys.map((k) => k.toBase58())).size !== legCount) throw new SnapshotError("unsupported", "duplicate legs");
  if (g.resolved) throw new SnapshotError("resolved", "group already resolved");
  const usdc = mintInfo(usdcMintAi);
  if (usdc.decimals !== DEVNET.collateralDecimals) throw new SnapshotError("decimals", "collateral decimals mismatch");
  const clockUnix = BigInt(clockAi!.data.readBigInt64LE(32));
  const endTs = big(g.endTs);
  if (endTs - clockUnix < BigInt(MIN_SECONDS_BEFORE_END)) throw new SnapshotError("expiring", "group ends too soon to send safely");

  const mAis = await connection.getMultipleAccountsInfo(legKeys, { commitment: "confirmed", minContextSlot: first.context.slot });
  const markets = mAis.map((ai, i) => {
    if (!ai || !ai.owner.equals(programId) || !eq(ai.data, DISC.Market)) throw new SnapshotError("unsupported", `leg ${i} is not a pm-AMM Market`);
    return decode("Market", ai.data);
  });
  markets.forEach((m, i) => {
    if (!(m.group as PublicKey).equals(group)) throw new SnapshotError("unsupported", `leg ${i} market.group does not point to this group`);
    if (!(m.collateralMint as PublicKey).equals(DEVNET.collateralMint)) throw new SnapshotError("wrong-mint", `leg ${i} collateral is not Devnet mUSDC`);
    if (m.resolved) throw new SnapshotError("resolved", `leg ${i} resolved`);
    if (big(m.endTs) !== endTs) throw new SnapshotError("unsupported", `leg ${i} endTs differs from group`);
    if (!(m.authority as PublicKey).equals(g.authority)) throw new SnapshotError("unsupported", `leg ${i} authority differs from group`);
  });

  const userUsdc = getAssociatedTokenAddressSync(DEVNET.collateralMint, wallet);
  const daoUsdc = getAssociatedTokenAddressSync(DEVNET.collateralMint, DEVNET.protocolDao, true);
  const keys: PublicKey[] = [wallet, userUsdc, daoUsdc, SYSVAR_CLOCK_PUBKEY];
  const per = markets.map((m) => {
    const creatorUsdc = getAssociatedTokenAddressSync(DEVNET.collateralMint, m.authority as PublicKey, true);
    const userYes = getAssociatedTokenAddressSync(m.yesMint, wallet);
    const userNo = getAssociatedTokenAddressSync(m.noMint, wallet);
    const base = keys.length;
    keys.push(m.yesMint, m.noMint, m.vault, userYes, userNo, creatorUsdc);
    return { base, creatorUsdc, userYes, userNo };
  });
  const rest = await connection.getMultipleAccountsInfoAndContext(keys, { commitment: "confirmed", minContextSlot: first.context.slot });
  const v = rest.value;
  const walletAi = v[0];
  // Clock from the same response as balances/markets-dependent accounts.
  const clockNow = v[3] ? BigInt(v[3].data.readBigInt64LE(32)) : clockUnix;
  const cash = tokenAmount(v[1], DEVNET.collateralMint, wallet);
  const daoAmt = v[2] ? tokenAmount(v[2], DEVNET.collateralMint, DEVNET.protocolDao) : null;
  const holdings: Holdings = { yes: [], no: [] };
  let tokenDecimals = -1;
  const legs: LegSnapshot[] = markets.map((m, i) => {
    const p = per[i];
    const ym = mintInfo(v[p.base]);
    const nm = mintInfo(v[p.base + 1]);
    if (ym.decimals !== nm.decimals || ym.decimals !== usdc.decimals) throw new SnapshotError("decimals", `leg ${i} outcome decimals ${ym.decimals}/${nm.decimals} ≠ collateral ${usdc.decimals}`);
    tokenDecimals = ym.decimals;
    const vaultAmt = tokenAmount(v[p.base + 2], DEVNET.collateralMint, legKeys[i]);
    if (vaultAmt === null) throw new SnapshotError("layout", `leg ${i} vault missing`);
    const yes = tokenAmount(v[p.base + 3], m.yesMint, wallet);
    const no = tokenAmount(v[p.base + 4], m.noMint, wallet);
    const creatorAmt = v[p.base + 5] ? tokenAmount(v[p.base + 5], DEVNET.collateralMint, m.authority) : null;
    holdings.yes.push(yes ?? 0n);
    holdings.no.push(no ?? 0n);
    return {
      index: i,
      market: legKeys[i],
      name: decodeName(m.name),
      authority: m.authority,
      yesMint: m.yesMint,
      noMint: m.noMint,
      vault: m.vault,
      creatorUsdc: p.creatorUsdc,
      creatorUsdcExists: creatorAmt !== null,
      userYes: p.userYes,
      userNo: p.userNo,
      userYesExists: yes !== null,
      userNoExists: no !== null,
      amm: {
        lZero: big(m.lZero),
        reserveYes: big(m.reserveYes),
        reserveNo: big(m.reserveNo),
        totalLpShares: big(m.totalLpShares),
        lastAccrualTs: big(m.lastAccrualTs),
        endTs: big(m.endTs),
        resolved: m.resolved,
        vaultAmount: vaultAmt,
        yesSupply: ym.supply,
        noSupply: nm.supply,
        unclaimedExcessYes: big(m.unclaimedExcessYes),
        unclaimedExcessNo: big(m.unclaimedExcessNo),
      },
    };
  });
  // Clock (index 3) is excluded: it changes every slot and is not market/wallet state.
  const stateHash = await sha256Hex([gAi.data, ...mAis.map((a) => a!.data), ...v.filter((_, i) => i !== 3).map((a) => (a ? a.data : new Uint8Array([0])))]);
  return {
    group,
    groupName: decodeName(g.name),
    authority: g.authority,
    endTs,
    legs,
    wallet,
    holdings,
    cash: cash ?? 0n,
    userUsdc,
    userUsdcExists: cash !== null,
    daoUsdc,
    daoUsdcExists: daoAmt !== null,
    solLamports: BigInt(walletAi?.lamports ?? 0),
    clockUnix: clockNow,
    contextSlot: rest.context.slot,
    tokenDecimals,
    stateHash,
  };
}
