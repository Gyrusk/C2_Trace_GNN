# C2-TRACE: launch video

**What it is:** a temporal graph neural network that finds malware-infected computers from the timing and shape of their network traffic, never its content. It is built on 13 real CTU-13 recordings, with an investigation dashboard.
**For:** examiners and security folks. They should come away knowing what it detects, how, and how well.
**What sets it apart:** it reads the stream of connections over time (memory per computer). It is tested on malware families it never saw, and it reports its baselines honestly.
**Hook:** "Malware can hide what it says. It can't hide how it talks." Then a real bot's heartbeat draws itself.
**Angle:** show the rhythm, then prove it on live, real data.
**Tone:** polished, calm, editorial (matches the v3 site). Baby blue on paper; red marks only the bot.
**Format:** 1920×1080, **60 fps** (user request), about 66 s. That is longer than the slim default because the user asked for every feature and "not too simple".

**How it is made:**
- Headless Chrome records the real running app (`127.0.0.1:8765`) frame by frame.
- `work/clock.js` (reused from the user's TerrainMatch rig) makes the page clock virtual. GSAP, Lenis, Sigma particles and React timers then advance exactly 1/60 s per captured frame, so there is no stutter or tearing.
- `work/film.js` directs it: route changes under a white dip, a scripted cursor, camera crops and kinetic captions.

**Data:** all numbers come from the app's live API. The demo case is S10-w03 (Rbot), a real window with 289,175 flows. It is handed to "Pick a random case" so the take is repeatable. Its results are real: TGN 10/10, snapshot LSTM 0/10, flow MLP 0/10. Hosts appear only as pseudonyms. No personal data.

**Music:** 120 BPM in D minor, so a bar is 2 s. Every cut falls on a bar line: 0, 4, 14, 24, 40, 50, 60. SFX are soft whooshes into cuts, low sub hits, and blips on clicks, all in key.

| Time | Scene | On screen |
|---|---|---|
| 0–4 | Hook | Paper veil. "Malware can hide *what it says*." / "It can't hide **how it talks**." |
| 4–14 | Rhythm | Veil lifts onto the Overview hero. Scroll to the figure; the cursor clicks "Replay the hour" and the bot's check-ins and score draw in. The camera pushes in. Captions: "A real bot, checking in every 3.8 min" and "Flagged 52 s after infection". |
| 14–24 | How it works | Pipeline counts, then the model blocks (218,017 parameters), then the leave-one-family-out grid. Captions on each. |
| 24–40 | Live demo | The cursor adds the 3 other models, picks a case and runs detection. Stages tick, the results table and graph appear, then the reveal. The comparison shows TGN 10/10 against MLP 0/10. |
| 40–50 | Explore | A live communication graph. Click a malicious host, then "Open investigation", and the incident timeline appears. "Every alert comes with its story." |
| 50–60 | Results | 24/34 count-up, then comparison bars. The honest line: "Random Forest caught 33/34. We show that too." |
| 60–66 | Outro | C2-TRACE, a one-line description, `.\run.ps1`, the stack. |
