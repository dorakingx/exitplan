// Shared Devnet helpers for ExitPlan scripts (Node, CommonJS — @anchor-lang/core is CJS).
// Test keypairs live OUTSIDE the repo in ~/.config/exitplan/devnet/ and are never committed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = "https://api.devnet.solana.com";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const KEY_DIR = path.join(os.homedir(), ".config", "exitplan", "devnet");

function loadOrCreate(name) {
  fs.mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
  const p = path.join(KEY_DIR, `${name}.json`);
  if (fs.existsSync(p)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
  const kp = Keypair.generate();
  fs.writeFileSync(p, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

async function connect() {
  const connection = new Connection(RPC, "confirmed");
  const gh = await connection.getGenesisHash();
  if (gh !== DEVNET_GENESIS) throw new Error(`Refusing: genesis ${gh} is not Devnet`);
  return connection;
}

function clientFor(connection, kp) {
  const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
}

const STATE = path.join(__dirname, "..", "..", "artifacts", "runs", "devnet-state.json");
function readState() { return fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {}; }
function writeState(s) { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 2) + "\n"); }

module.exports = { RPC, DEVNET_GENESIS, PROGRAM_ID, USDC_MINT, KEY_DIR, loadOrCreate, connect, clientFor, readState, writeState };
