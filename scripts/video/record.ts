// Records the DRAFT demo scenes from the production build at 1920×1080 (silent; narration on hold).
// Captions and corner labels are injected into the recording context only — never into product code.
// Numbers on screen come from the real app; evidence cards are generated from artifacts/runs/benchmark-summary.json.
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const root = path.join(import.meta.dirname, "..", "..");
const scenes = JSON.parse(fs.readFileSync(path.join(root, "docs", "demo-scenes.json"), "utf8")).scenes as Scene[];
const bench = JSON.parse(fs.readFileSync(path.join(root, "artifacts", "runs", "benchmark-summary.json"), "utf8"));
const rawDir = path.join(root, "artifacts", "video", "raw");
const BASE = "http://localhost:4173/";
interface Scene { id: string; kind: string; min_seconds: number; text: string; mode: string; data: string }
const W = 1920, H = 1080;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function cues(text: string, dur: number) {
  const parts = text.match(/[^.!?]+[.!?]+/g)?.map((s) => s.trim()) ?? [text];
  const weights = parts.map((p) => p.length);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = 0.35;
  const span = dur - 0.35 - 0.65;
  return parts.map((p, i) => { const d = (span * weights[i]) / total; const c = { start: t, end: t + d, text: p }; t += d; return c; });
}

async function overlay(page: Page, label: string) {
  await page.addStyleTag({ content: `
    #rec-label{position:fixed;top:18px;right:22px;z-index:99999;background:rgba(16,39,58,.92);color:#eef3f8;font:600 18px/1.2 system-ui;padding:8px 12px;border-radius:8px}
    #rec-cap{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:99999;max-width:1500px;background:rgba(10,20,30,.88);color:#fff;font:600 30px/1.35 system-ui;padding:12px 20px;border-radius:10px;text-align:center}
    #rec-cap:empty{display:none}
    html.rec-app{zoom:1.4} html.rec-app body{padding-bottom:170px}` });
  await page.evaluate((l) => {
    if (document.querySelector("#root")) document.documentElement.classList.add("rec-app");
    const a = document.createElement("div"); a.id = "rec-label"; a.textContent = l; document.body.appendChild(a);
    const c = document.createElement("div"); c.id = "rec-cap"; document.body.appendChild(c);
  }, label);
}
async function caption(page: Page, s: string) { await page.evaluate((t) => { const e = document.getElementById("rec-cap"); if (e) e.textContent = t; }, s).catch(() => undefined); }
async function zoom(page: Page, selector: string | null, scale: number) {
  await page.evaluate(([sel, sc]) => {
    const m = document.querySelector("main") as HTMLElement;
    m.style.transition = "transform 0.9s ease";
    if (!sel) { m.style.transform = ""; return; }
    const r = document.querySelector(sel as string)!.getBoundingClientRect();
    const mr = m.getBoundingClientRect();
    m.style.transformOrigin = `${r.left + r.width / 2 - mr.left}px ${r.top + r.height / 2 - mr.top}px`;
    m.style.transform = `scale(${sc})`;
  }, [selector, scale] as const);
}

async function center(page: Page, sel: string, dy = 0) {
  await page.evaluate(([q, d]) => { document.querySelector(q as string)!.scrollIntoView({ block: "start" }); window.scrollBy(0, -40 - (d as number)); }, [sel, dy] as const);
}

function card(title: string, lines: string[], foot: string) {
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;background:#0b1c2a;color:#eef3f8;font-family:system-ui;display:grid;place-items:center;height:100vh">
  <div style="width:1500px;border:2px solid #2b5675;border-radius:18px;padding:56px 64px;background:#10273a">
  <h1 style="margin:0 0 28px;font-size:52px">${title}</h1>
  <ul style="font-size:34px;line-height:1.5;margin:0;padding-left:40px">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>
  <p style="margin-top:32px;font-size:24px;color:#9fb6c8">${foot}</p></div></body></html>`)}`;
}

const timeline: unknown[] = [];
const browser = await chromium.launch();
for (const sc of scenes) {
  if (sc.mode === "PENDING") { timeline.push({ id: sc.id, status: "pending", reason: "no real Devnet execution yet" }); continue; }
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: rawDir, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  const dur = sc.min_seconds;
  const cs = cues(sc.text, dur);
  const actions: { at: number; what: string }[] = [];
  const t0 = Date.now();
  const at = () => (Date.now() - t0) / 1000;
  let runCaptions: Promise<void> = Promise.resolve();
  const startCaptions = () => { runCaptions = (async () => { for (const c of cs) { const wait = c.start * 1000 - (Date.now() - t0); if (wait > 0) await sleep(wait); await caption(page, c.text); } })(); };
  if (sc.id === "s4-fork-proof") {
    const held = bench.filter((r: { kind: string }) => r.kind === "held-out");
    const only = held.filter((r: { verdict: string }) => r.verdict.startsWith("feasibility")).length;
    const value = held.filter((r: { verdict: string }) => r.verdict.startsWith("value")).length;
    const same = held.length - only - value;
    const fin = held.map((r: { finished: { cu: string; size: number } | null }) => r.finished).filter(Boolean) as { cu: string; size: number }[];
    const twoSell = fin.filter((f) => Number(f.cu) > 1e6);
    const cuMin = Math.min(...twoSell.map((f) => Number(f.cu))), cuMax = Math.max(...twoSell.map((f) => Number(f.cu)));
    const szMax = Math.max(...twoSell.map((f) => f.size));
    await page.goto(card("Local fork of the real pm-AMM program", [
      `Pairs + 2 sells in ONE transaction: ${(cuMin / 1e6).toFixed(2)}–${(cuMax / 1e6).toFixed(2)}M CU (cap 1.4M), ≤ ${szMax} bytes (cap 1,232)`,
      "2nd sale short of its minimum → whole transaction reverts; tokens unchanged",
      `${held.length} test cases fixed before running: only ExitPlan feasible in ${only}, more value kept in ${value}, equal in ${same}`,
    ], "Recorded result · Local fork (LiteSVM) of Devnet state, 2026-12-01 · not a Devnet execution"));
    await overlay(page, sc.mode); startCaptions();
  } else if (sc.id === "s7-scope") {
    await page.goto(card("Verified vs not yet verified", ["Verified on a local fork: fits, atomic, beats single sales on fixed snapshots", "Pending: execution on Devnet (needs Devnet SOL)", "Not measured: real user demand"], "Devnet only · mUSDC is mock USDC"));
    await overlay(page, sc.mode); startCaptions();
  } else if (sc.id === "s8-ask") {
    await page.goto(card("Hold multi-outcome positions on pm-AMM?", ["Try ExitPlan on Devnet", "Tell us which limits you would set"], "Public URL: not yet published"));
    await overlay(page, sc.mode); startCaptions();
  } else {
    await page.goto(BASE);
    await page.waitForSelector("text=Compare plans");
    await overlay(page, sc.mode); startCaptions();
    if (sc.id === "s1-problem") { await sleep(6000); await center(page, ".holdings"); actions.push({ at: at(), what: "scroll to holdings" }); }
    if (sc.id === "s2-inputs") {
      await center(page, ".inputs");
      const cash = page.getByLabel("Cash to receive now");
      await sleep(1500); await cash.click(); await cash.fill(""); await sleep(400); await cash.pressSequentially("20", { delay: 180 }); actions.push({ at: at(), what: "type cash 20" });
      await sleep(1200); await zoom(page, ".limits", 1.15); actions.push({ at: at(), what: "zoom limits" });
    }
    if (sc.id === "s3-compare") {
      await center(page, "button.primary");
      await sleep(1500); await page.getByRole("button", { name: "Compare plans" }).click(); actions.push({ at: at(), what: "click Compare plans" });
      await sleep(800); await center(page, ".outcomes", 40); actions.push({ at: at(), what: "show outcome table" });
      await sleep(5000); await zoom(page, ".row-cancel", 1.2); actions.push({ at: at(), what: "zoom cancel row" });
      await sleep(9000); await zoom(page, null, 1); await sleep(1000); await center(page, ".plans", 40); actions.push({ at: at(), what: "show plans" });
    }
    if (sc.id === "s6-failure") {
      await center(page, ".inputs");
      const cash = page.getByLabel("Cash to receive now");
      await sleep(1000); await cash.fill(""); await cash.pressSequentially("1000", { delay: 150 }); await sleep(500);
      await page.getByRole("button", { name: "Compare plans" }).click(); actions.push({ at: at(), what: "compare with cash 1000" });
      await sleep(600); await center(page, ".verdict", 60); actions.push({ at: at(), what: "show no-plan verdict" });
    }
  }
  await runCaptions;
  const left = dur * 1000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  const recorded = at();
  if (recorded > dur + 1) console.warn(`scene ${sc.id} ran ${recorded.toFixed(1)}s > planned ${dur}s`);
  const v = page.video()!;
  await ctx.close();
  const file = path.join(rawDir, `${sc.id}.webm`);
  await v.saveAs(file);
  timeline.push({ id: sc.id, file: path.relative(root, file), plannedSeconds: dur, recordedSeconds: Number(recorded.toFixed(2)), label: sc.mode, data: sc.data, captions: cs, actions, narration: null });
  console.log("recorded", sc.id, recorded.toFixed(1), "s");
}
await browser.close();
fs.writeFileSync(path.join(root, "artifacts", "video", "timeline.raw.json"), JSON.stringify(timeline, null, 2));
