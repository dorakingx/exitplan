// Assemble the NARRATED cut: per-scene video (same source windows as assemble.ts, uniform SPEED),
// Gemini narration WAV placed 0.35 s into its scene, scene held on its last frame when the voice needs longer,
// 48 kHz mix, two-pass loudnorm (-16 LUFS, TP <= -1.5 dBTP), SRT re-timed to the narration. No burned-in captions.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.join(import.meta.dirname, "..", "..");
const vdir = path.join(root, "artifacts", "video");
const adir = path.join(root, "artifacts", "audio");
const SPEED = Number(process.env.SPEED ?? "1.06");
const LEAD = 0.35, TAIL = 0.65, FADE = 0.125;
const rawFile = JSON.parse(fs.readFileSync(path.join(vdir, "timeline.raw.json"), "utf8"));
const raw = (Array.isArray(rawFile) ? rawFile : rawFile.scenes).filter((s: { status?: string }) => s.status !== "pending");
const narration = JSON.parse(fs.readFileSync(path.join(adir, "narration.json"), "utf8")) as { scenes: { id: string; text: string }[] };
const run = (args: string[]) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args], { stdio: ["ignore", "pipe", "pipe"] });
const probe = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const ts = (s: number) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3.6e6), m = Math.floor((ms % 3.6e6) / 6e4), sec = Math.floor((ms % 6e4) / 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };

const work = path.join(vdir, "raw", "narrated");
fs.mkdirSync(work, { recursive: true });
const vclips: string[] = [], aclips: string[] = [], srt: string[] = [], timeline: unknown[] = [];
let t = 0, n = 1;
for (const sc of raw) {
  const nar = narration.scenes.find((s) => s.id === sc.id);
  const wav = path.join(process.env.NARR_DIR ?? path.join(adir, "scenes"), `${sc.id}.wav`);
  if (!nar || !fs.existsSync(wav)) throw new Error(`missing narration for ${sc.id}`);
  const A = probe(wav);
  const src = path.join(root, sc.file);
  const dur = probe(src);
  const inT = Math.max(0, dur - sc.recordedSeconds), outT = Math.min(dur, inT + sc.plannedSeconds);
  const V = (outT - inT) / SPEED;
  const L = Math.max(V, LEAD + A + TAIL);
  const hold = L - V;
  const vout = path.join(work, `${sc.id}.mp4`);
  run(["-ss", inT.toFixed(3), "-to", outT.toFixed(3), "-i", src,
    "-vf", `setpts=PTS/${SPEED},fps=30,scale=1920:1080:flags=lanczos${hold > 0.01 ? `,tpad=stop_mode=clone:stop_duration=${hold.toFixed(3)}` : ""},fade=t=in:st=0:d=${FADE}:color=0x0b1c2a,fade=t=out:st=${(L - FADE).toFixed(3)}:d=${FADE}:color=0x0b1c2a,format=yuv420p`,
    "-an", "-t", L.toFixed(3), "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-profile:v", "high", vout]);
  const aout = path.join(work, `${sc.id}.wav`);
  run(["-i", wav, "-af", `aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo,adelay=${Math.round(LEAD * 1000)}:all=1,apad,atrim=0:${L.toFixed(3)}`, "-ar", "48000", "-ac", "2", aout]);
  vclips.push(vout); aclips.push(aout);
  // Captions: the narration split into sentences, timed by character share across the real voice duration.
  const sentences = nar.text.match(/[^.?!]+[.?!]+/g)?.map((s) => s.trim()) ?? [nar.text];
  const chars = sentences.reduce((a, s) => a + s.length, 0);
  let c0 = LEAD;
  const caps = sentences.map((s) => { const d = (A * s.length) / chars; const cap = { start: c0, end: c0 + d, text: s }; c0 += d; return cap; });
  for (const c of caps) srt.push(String(n++), `${ts(t + c.start)} --> ${ts(t + c.end)}`, c.text, "");
  timeline.push({ id: sc.id, source: sc.file, in: inT, out: outT, speed: SPEED, editStart: t, editEnd: t + L, heldLastFrame: Number(hold.toFixed(3)), label: sc.label, data: sc.data, actions: sc.actions,
    narration: { file: `artifacts/audio/scenes/${sc.id}.wav`, seconds: Number(A.toFixed(3)), placedAt: t + LEAD }, captions: caps.map((c) => ({ ...c, start: t + c.start, end: t + c.end })), fade: { in: FADE, out: FADE, color: "#0b1c2a" } });
  console.log(`${sc.id}: video ${V.toFixed(2)} s, voice ${A.toFixed(2)} s, scene ${L.toFixed(2)} s${hold > 0.01 ? ` (held ${hold.toFixed(2)} s)` : ""}`);
  t += L;
}
const vlist = path.join(work, "v.txt"), alist = path.join(work, "a.txt");
fs.writeFileSync(vlist, vclips.map((c) => `file '${c}'`).join("\n"));
fs.writeFileSync(alist, aclips.map((c) => `file '${c}'`).join("\n"));
const video = path.join(work, "video.mp4"), mix = path.join(work, "mix.wav");
run(["-f", "concat", "-safe", "0", "-i", vlist, "-c", "copy", video]);
run(["-f", "concat", "-safe", "0", "-i", alist, "-c", "pcm_s16le", "-ar", "48000", mix]);
// Two-pass loudnorm on the finished mix (pass 1 prints its measurement JSON on stderr).
const p1 = spawnSync("ffmpeg", ["-hide_banner", "-i", mix, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
const err = p1.stderr;
const m = JSON.parse(err.slice(err.lastIndexOf("{"), err.lastIndexOf("}") + 1));
const master = path.join(vdir, "exitplan-demo.narrated.mp4");
run(["-i", video, "-i", mix, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
  "-af", `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_LRA=${m.input_lra}:measured_TP=${m.input_tp}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`,
  "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-shortest", "-movflags", "+faststart", master]);
fs.writeFileSync(path.join(vdir, "exitplan-demo.narrated.srt"), srt.join("\n"));
fs.writeFileSync(path.join(vdir, "timeline.narrated.json"), JSON.stringify({ narrated: true, burnedCaptions: false, speed: SPEED, loudnormPass1: m, totalSeconds: Number(t.toFixed(3)), captions: { delivery: "external SRT (YouTube caption track)", file: "artifacts/video/exitplan-demo.narrated.srt", language: "en" }, scenes: timeline }, null, 2));
console.log("narrated", master, t.toFixed(2), "s");
