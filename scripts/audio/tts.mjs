// Gemini TTS for the demo narration (Interactions API, non-streaming).
// The API key is read from the macOS Keychain (service GEMINI_API_KEY) through a pipe, kept in memory only,
// and sent only as the x-goog-api-key header. It is never printed, logged, written to disk or put in a URL/argv.
// No hidden retries: each logical request is sent at most twice (first try + one retry on 429/5xx).
//
// Usage:
//   node scripts/audio/tts.mjs models                 # list all model pages, check the TTS model
//   node scripts/audio/tts.mjs scene <id> [<id>...]   # generate artifacts/audio/scenes/<id>.wav
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(import.meta.dirname, "..", "..");
const API = "https://generativelanguage.googleapis.com/v1beta";
const MODEL = process.env.TTS_MODEL ?? "gemini-3.8-flash-tts";
const MIN_GAP_MS = 21_000; // observed 3 RPM in earlier sessions; respected unless the API asks for longer
const metaPath = path.join(root, "artifacts", "audio", "narration-meta.json");
const outDir = path.join(root, "artifacts", "audio", "scenes");

function readKey() {
  let key = "";
  try {
    key = execFileSync("security", ["find-generic-password", "-a", os.userInfo().username, "-s", "GEMINI_API_KEY", "-w"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    throw new Error("Keychain lookup failed (item GEMINI_API_KEY). Audio step stopped.");
  }
  if (!key) throw new Error("Keychain item GEMINI_API_KEY is empty. Audio step stopped.");
  return key;
}

const KEY = readKey();
const headers = () => ({ "x-goog-api-key": KEY, "Content-Type": "application/json" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeBody = async (res) => { try { return (await res.text()).slice(0, 600); } catch { return ""; } };

async function listModels() {
  const all = [];
  let pageToken = "";
  for (let page = 0; page < 50; page++) {
    const u = new URL(`${API}/models`);
    u.searchParams.set("pageSize", "1000");
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    const res = await fetch(u, { headers: headers() });
    if (!res.ok) throw new Error(`models list HTTP ${res.status}: ${await safeBody(res)}`);
    const j = await res.json();
    all.push(...(j.models ?? []));
    pageToken = j.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return all;
}

function parseWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12, fmt = null, dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), len = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { format: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === "data") dataLen = len;
    off += 8 + len + (len % 2);
  }
  if (!fmt || !dataLen) return null;
  return { ...fmt, seconds: dataLen / (fmt.rate * fmt.channels * (fmt.bits / 8)) };
}

function pcmToWav(pcm, rate = 24000, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * bits / 8, 28); h.writeUInt16LE(channels * bits / 8, 32); h.writeUInt16LE(bits, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function loadMeta() {
  try { const m = JSON.parse(fs.readFileSync(metaPath, "utf8")); if (Array.isArray(m.attempts)) return m; } catch { /* fresh */ }
  return { attempts: [], scenes: {} };
}
function saveMeta(m) { m.updated = new Date().toISOString(); fs.writeFileSync(metaPath, JSON.stringify(m, null, 2) + "\n"); }

async function generate(scene, cfg, meta) {
  const body = {
    model: MODEL,
    input: [{ type: "user_input", content: [{ type: "text", text: scene.text, annotations: [{ type: "speech_metadata", style: cfg.style }] }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice: cfg.voice }] },
    stream: false,
    store: false,
  };
  const textHash = crypto.createHash("sha256").update(scene.text).digest("hex").slice(0, 16);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = Date.now();
    const res = await fetch(`${API}/interactions`, { method: "POST", headers: headers(), body: JSON.stringify(body) });
    const rec = { scene: scene.id, model: MODEL, voice: cfg.voice, textHash, attempt, at: new Date(t0).toISOString(), http: res.status, ms: Date.now() - t0 };
    if (res.ok) {
      const j = await res.json();
      const audio = [];
      for (const step of j.steps ?? j.outputs ?? []) {
        if (step.type && step.type !== "model_output") continue;
        for (const c of step.content ?? []) if (c.type === "audio" && c.data) audio.push(c);
      }
      rec.status = j.status ?? j.state ?? "unknown";
      rec.audioBlocks = audio.map((a) => ({ mime: a.mime_type ?? a.mimeType ?? null, bytes: Buffer.from(a.data, "base64").length }));
      meta.attempts.push(rec); saveMeta(meta);
      if (audio.length !== 1) throw new Error(`${scene.id}: expected exactly 1 audio block, got ${audio.length} (status ${rec.status}); keys: ${Object.keys(j).join(",")}`);
      let buf = Buffer.from(audio[0].data, "base64");
      let info = parseWav(buf), container = "wav";
      if (!info) {
        const mime = String(rec.audioBlocks[0].mime ?? "");
        const m = /audio\/(l16|pcm)/i.test(mime) ? mime.match(/rate=(\d+)/i) : null;
        if (!m) throw new Error(`${scene.id}: audio is neither RIFF/WAVE nor declared PCM (mime ${mime || "none"}); not saved`);
        buf = pcmToWav(buf, Number(m[1])); info = parseWav(buf); container = "pcm→wav";
      }
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, `${scene.id}.wav`), buf);
      meta.scenes[scene.id] = { model: MODEL, voice: cfg.voice, textHash, container, ...info, generatedAt: rec.at };
      saveMeta(meta);
      console.log(`${scene.id}: ok ${info.seconds.toFixed(2)} s ${info.rate} Hz ${info.channels}ch ${info.bits}bit (${container})`);
      return;
    }
    rec.error = await safeBody(res);
    meta.attempts.push(rec); saveMeta(meta);
    if ([402, 403].includes(res.status)) throw new Error(`${scene.id}: HTTP ${res.status} — audio step stopped (no purchase/permission change). ${rec.error}`);
    if (res.status === 429 || [500, 502, 503, 504].includes(res.status)) {
      if (attempt === 2) throw new Error(`${scene.id}: HTTP ${res.status} twice — stopped. ${rec.error}`);
      const ra = Number(res.headers.get("retry-after")) * 1000;
      const wait = Math.max(MIN_GAP_MS, Number.isFinite(ra) ? ra : 0);
      console.log(`${scene.id}: HTTP ${res.status}, one retry after ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      continue;
    }
    throw new Error(`${scene.id}: HTTP ${res.status} — not retried. ${rec.error}`);
  }
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === "models") {
    const models = await listModels();
    const tts = models.filter((m) => /tts/i.test(m.name));
    console.log(`models listed: ${models.length}; TTS: ${tts.map((m) => `${m.name} [${(m.supportedGenerationMethods ?? []).join("/")}]`).join(", ") || "none"}`);
  } else if (cmd === "scene") {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, "artifacts", "audio", "narration.json"), "utf8"));
    const meta = loadMeta();
    let first = true;
    for (const id of args) {
      const scene = cfg.scenes.find((s) => s.id === id);
      if (!scene) throw new Error(`unknown scene ${id}`);
      if (!first) await sleep(MIN_GAP_MS);
      first = false;
      await generate(scene, cfg, meta);
    }
  } else {
    console.log("usage: tts.mjs models | scene <id>...");
  }
} catch (e) {
  console.error(String(e.message).replaceAll(KEY, "[redacted]"));
  process.exitCode = 1;
}
