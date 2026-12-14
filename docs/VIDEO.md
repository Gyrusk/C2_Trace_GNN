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
node capture.mjs frames                       # 3960 full-viewport 2x JPEGs + frames/cams.json
..\..\.venv\Scripts\python.exe -X utf8 music.py
$env:POSTER = 744; ..\..\.venv\Scripts\python.exe -X utf8 render.py video ..\..\brag-output\brag.mp4   # crop + encode
```

Why two passes: Chrome's screenshot clip snaps the camera crop to whole pixels. On a slow push-in that shows up as a 1 px stair-step judder. So Chrome saves the whole viewport, and `render.py` crops every frame at sub-pixel precision (Lanczos with a fractional box). Scrolls work the same way: the page scrolls by whole pixels and the fractional remainder is carried into the crop. `POSTER` picks the frame that becomes frame 0 (the thumbnail).

The README GIFs in `docs/media/` come from a separate **no-zoom** take: the same script with `NOZOOM=1`. In that take there are no camera moves, every frame shows the full app view, and captions sit in a bottom subtitle strip. The launch video keeps its push-ins.

```powershell
cd tools\video
$env:NOZOOM = 1; node capture.mjs frames; Remove-Item Env:NOZOOM
..\..\.venv\Scripts\python.exe -X utf8 render.py video gif-source.mp4
# then cut each GIF from gif-source.mp4 with ffmpeg (fps 10-12, 640-760 px wide, palettegen/paletteuse)
```

Note that the launch-video render writes to the path given on the command line (`..\..\brag-output\brag.mp4`), not to the default.
