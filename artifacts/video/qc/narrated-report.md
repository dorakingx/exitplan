# QC — narrated cut (2026-12-02)

File: `artifacts/video/exitplan-demo.narrated.mp4` (not tracked; large media). Captions: `exitplan-demo.narrated.srt` (external track, not burned in).

| Check | Target | Result |
|---|---|---|
| Duration | ≤ 180 s (pitch video 3 min max) | 178.73 s |
| Video | 1920×1080, 30 fps, H.264 | ok |
| Audio | AAC, 48 kHz, stereo | ok (160 kbps) |
| Integrated loudness (final file, re-measured) | −16 ± 1 LUFS | −16.03 LUFS |
| True peak | ≤ −1.5 dBTP | −2.57 dBTP |
| First speech after each scene start | ≤ 0.5 s | 0.35–0.44 s (silencedetect −40 dB) |
| Captions | no overlaps, readable | 22 cues, max 16.1 cps, last cue ends 178.11 s |
| End card | live URL shown | "exitplan-phi.vercel.app" + repo; old "Public URL: not yet published" replaced (s8 re-recorded with `ONLY=s8-ask`) |
| Held last frames | where the voice is longer than the clip | s1 0.86 s, s7 2.37 s, s8 1.20 s |

Narration: Gemini `gemini-3.8-flash-tts`, voice Kore, 8 requests on 2026-12-02 08:03–08:06 UTC, all HTTP 200 on the first attempt (details in `artifacts/audio/narration-meta.json`). AI-generated voice; disclosed in the video description.

Not checked: automatic speech recognition against the script (no local ASR); listening was not done by a human.
