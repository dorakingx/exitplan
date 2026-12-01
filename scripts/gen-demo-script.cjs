// Generate docs/demo-script.md from docs/demo-scenes.json (the single source of truth).
const fs = require("fs");
const path = require("path");
const s = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "demo-scenes.json"), "utf8"));
let t = 0;
const out = [`# Demo script (generated from demo-scenes.json — do not edit by hand)`, ``, `${s.title}`, ``, `Draft values: ${s.draft_values.target_seconds}s target, ${s.draft_values.language}, ${s.draft_values.format}. Captions: ${s.draft_values.captions}. ${s.draft_values.note}`, ``, `| # | id | start (min) | min s | data | mode | one point | judging |`, `|---|---|---|---|---|---|---|---|`];
s.scenes.forEach((x, i) => { out.push(`| ${i + 1} | ${x.id} | ${t}s | ${x.min_seconds} | ${x.data} | ${x.mode} | ${x.one_point} | ${x.judging.join(", ")} |`); t += x.min_seconds; });
out.push(``, `Minimum total: ${t}s. Real operation first appears at scene 2 (≤ 20 s).`, ``);
for (const x of s.scenes) {
  out.push(`## ${x.id} — ${x.kind}`, ``, `- **Source / operation:** ${x.source}`, `- **Corner label:** ${x.mode}`, `- **Evidence:** ${x.evidence}`, ``, `> ${x.text}`, ``);
}
fs.writeFileSync(path.join(__dirname, "..", "docs", "demo-script.md"), out.join("\n"));
console.log("wrote docs/demo-script.md, min total", t, "s");
