# Launch video and README GIFs

The video (`brag-output/brag.mp4`, 1920×1080, 60 fps, 66 s) is a recording of the real running app, not a mock-up.

## How it is made
- `tools/video/clock.js` replaces the page clock: `requestAnimationFrame`, `performance.now`, `Date.now`, long timers and CSS/WAAPI animations. GSAP, Lenis, Sigma.js and React timers therefore advance exactly 1/60 s per captured frame. That gives smooth 60 fps with no dropped frames or tearing, however slow the capture is.
- `tools/video/film.js` directs the app:
  - route changes under a short dip to paper
  - a scripted cursor with clicks
  - scrolling through Lenis
  - a 2D camera crop for push-ins
  - kinetic captions

  All numbers are read from the live API.
- `tools/video/capture.mjs` drives headless Chrome over the DevTools protocol. It renders at 1600×900 CSS px with DPR 2 and saves each frame as a 1920×1080 JPEG.
- `tools/video/music.py` synthesises the soundtrack: 120 BPM, with every cut on a bar line. The bot's real check-ins become soft pings, timed to the dots drawing in.
- The demo case is S10-w03, a real Rbot window. It is handed to "Pick a random case" so the take is repeatable. Its results are the real recorded results.

## Rebuild
The scripts live in `tools/video/` (the plan is `tools/video/PLAN.md`). With the app running (`.\run.ps1`):

```powershell
cd tools\video
node capture.mjs frames                       # ~4k JPEG frames
..\..\.venv\Scripts\python.exe -X utf8 music.py
ffmpeg -framerate 60 -i frames/f_%05d.jpg -i music.wav -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -shortest ..\..\brag-output\brag.mp4
```

The GIFs in `docs/media/` are cut from the same frames with an ffmpeg palette pass (`palettegen`/`paletteuse`).
