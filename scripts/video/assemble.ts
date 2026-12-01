// Assemble the silent DRAFT: per-scene H.264 encode with 0.125 s dark fades, concat, SRT + timeline.
// Output names say "draft"; this is not a rule-checked or narrated master.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const root = path.join(import.meta.dirname, "..", "..");
const vdir = path.join(root, "artifacts", "video");
// Default: no burned-in captions (SRT uploaded separately). BURN=1 assembles the local QA preview with captions.
const BURN = process.env.BURN === "1";
// Uniform playback speed so the cut fits the 3-minute pitch-video limit (UI recordings tolerate a small speed-up; captions are re-timed).
const SPEED = Number(process.env.SPEED ?? "1.06");
const rawFile = JSON.parse(fs.readFileSync(path.join(vdir, BURN ? "timeline.raw.burn.json" : "timeline.raw.json"), "utf8"));
const raw = Array.isArray(rawFile) ? rawFile : rawFile.scenes;
const probe = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const encDir = path.join(vdir, BURN ? "raw-burn" : "raw", "enc");
fs.mkdirSync(encDir, { recursive: true });
const clips: string[] = [];
const timeline: unknown[] = [];
const srt: string[] = [];
let t = 0, n = 1;
const ts = (s: number) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3.6e6), m = Math.floor((ms % 3.6e6) / 6e4), sec = Math.floor((ms % 6e4) / 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };
for (const sc of raw) {
  if (sc.status === "pending") { timeline.push(sc); continue; }
  const src = path.join(root, sc.file);
  const dur = probe(src);
  const lead = Math.max(0, dur - sc.recordedSeconds); // context start → scene t0
  const inT = lead, outT = Math.min(dur, lead + sc.plannedSeconds);
  const len = (outT - inT) / SPEED;
  const out = path.join(encDir, `${sc.id}.mp4`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", inT.toFixed(3), "-to", outT.toFixed(3), "-i", src,
    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
    "-vf", `setpts=PTS/${SPEED},fps=30,scale=1920:1080:flags=lanczos,fade=t=in:st=0:d=0.125:color=0x0b1c2a,fade=t=out:st=${(len - 0.125).toFixed(3)}:d=0.125:color=0x0b1c2a,format=yuv420p`,
    "-map", "0:v", "-map", "1:a", "-shortest", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-profile:v", "high", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", out]);
  clips.push(out);
  for (const c of sc.captions) { srt.push(String(n++), `${ts(t + c.start / SPEED)} --> ${ts(t + c.end / SPEED)}`, c.text, ""); }
  timeline.push({ id: sc.id, source: sc.file, in: inT, out: outT, editStart: t, editEnd: t + len, label: sc.label, data: sc.data, actions: sc.actions, captions: sc.captions.map((c: { start: number; end: number; text: string }) => ({ ...c, start: t + c.start / SPEED, end: t + c.end / SPEED })), zoom: sc.actions.filter((a: { what: string }) => a.what.startsWith("zoom")), speed: SPEED, fade: { in: 0.125, out: 0.125, color: "#0b1c2a" }, narration: null });
  t += len;
}
const list = path.join(encDir, "list.txt");
fs.writeFileSync(list, clips.map((c) => `file '${c}'`).join("\n"));
const master = path.join(vdir, BURN ? "exitplan-demo.draft.captions-preview.mp4" : "exitplan-demo.draft.mp4");
execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", master]);
fs.writeFileSync(path.join(vdir, "exitplan-demo.srt"), srt.join("\n"));
const tlName = BURN ? "timeline.captions-preview.json" : "timeline.json";
fs.writeFileSync(path.join(vdir, tlName), JSON.stringify({ draft: true, burnedCaptions: BURN, captions: { delivery: "external SRT (YouTube caption track)", file: "artifacts/video/exitplan-demo.srt", language: "en" }, totalSeconds: Number(t.toFixed(3)), scenes: timeline }, null, 2));
console.log("draft", master, t.toFixed(2), "s");
