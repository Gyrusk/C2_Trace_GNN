# C2-TRACE — Project status

_Last updated: 2026-12-14 (session 3)_

New here? Start with `AGENTS.md` (rules, layout, how to run, reading order), then `docs/HISTORY.md` (step-by-step story) and `docs/ARCHITECTURE.md` (code map).

## How to resume (each step is idempotent / resumable)
```powershell
cd W:\MinorProject\c2-trace
$py = ".\.venv\Scripts\python.exe"
& $py -X utf8 scripts\download_dataset.py        # skips files already downloaded
& $py -X utf8 scripts\extract_dataset.py         # manifest (+ safe archive extraction if archive mode)
& $py -X utf8 scripts\inspect_dataset.py         # profile -> data/manifests/dataset_profile.json
& $py -X utf8 scripts\preprocess_dataset.py      # -> data/processed/events|nodes/Sxx.parquet (~40 s total)
& $py -X utf8 scripts\build_checkpoints.py       # -> data/processed/checkpoints/Sxx.parquet (~3 s)
& $py -X utf8 -W ignore scripts\run_experiments.py --models rf tgn mlp_flow --splits all          # skips finished runs
& $py -X utf8 -W ignore scripts\run_experiments.py --models sage_static sage_lstm --splits all
& $py -X utf8 -W ignore scripts\run_ablations.py   # 8 TGN variants on Config A; skips finished
& $py -X utf8 scripts\evaluate.py                # -> artifacts/metrics/results.json
& $py -X utf8 scripts\prepare_demo.py            # -> artifacts/predictions/heldout_*.parquet, demo_cache/
& $py -X utf8 -m pytest -q -p no:warnings tests  # 25 tests
cd frontend; npm run build; npx playwright test; cd ..   # app must be running (.\run.ps1)
.\run.ps1                                        # offline app on http://127.0.0.1:8765
```
TGN training resumes from `artifacts/runs/tgn/<split>/<tag>/last.pt` automatically.
After `prepare_demo.py` restart the backend so it reloads predictions.

## Environment (inspected)
- Windows 11, Ryzen 7 7435HS (8C/16T), 23.7 GB RAM, RTX 4060 Laptop 8 GB, W: ~340 GB free.
- Python 3.12.10 venv `.venv` (torch 2.11.0+cu128, CUDA OK; torch_geometric 2.8.1; polars 1.x; duckdb 1.x). `requirements.lock.txt` = pip freeze.
- Node 24.22 / npm 11.19; git 2.56. Remote `origin` = https://github.com/Gyrusk/C2_Trace_GNN.git. Pushed 2026-12-14 (see the log at the end); further pushes need the user's approval.
- Frontend: Vite 8, React 19, TS, d3 7, **sigma 3** (sigma 4 is a rewrite with a different API; pinned to ^3), graphology + ForceAtlas2, IBM Plex bundled via @fontsource (no runtime font requests).

## Decisions log
1. Download mode = official per-scenario `.binetflow` + README only (no executables/pcaps). Archive mode implemented as an option.
2. TLS via `truststore` (server chain incomplete); verification never disabled.
3. Infected host = From-Botnet source **and** README-listed infected IP (excludes 7 external P2P peers in S03/S12). Normal workstation = From-Normal source, non-server label, README-listed.
4. Event time = flow end (`StartTime + Dur`), because flow features are only known at flow close.
5. Checkpoints: 120 s grid, eligible host active in the interval; label −1 before reference onset.
6. TGN implemented directly in PyTorch (`ml/models/tgn.py`): memory+GRU, mean message aggregation over simultaneous sub-batches, temporal attention over K recent neighbours, MLP head with causal host features. TBPTT = one checkpoint interval.
7. Thresholds chosen in logit space on validation only (upper: above every validation normal host's max and 99.9% of normal checkpoints; lower: 98% quantile of normal checkpoints). Temperature scaling fitted on validation for reported probabilities/ECE only.
8. Non-temporal MLP = per-flow classifier, host score = max flow logit in the interval (documented aggregation).
9. App predictions are **held-out**: each scenario's scores come from the LOFO fold that tested it (S07 from the Neris fold's aux partition). The API defaults to TGN; until TGN held-out predictions exist it falls back to the first available model (`store.default_model()`), and the investigation response names the model used.
10. Demo behaviour categories are descriptive filters on recorded traffic; `low_volume` matches every case (CTU-13 hosts mostly send small flows) — documented, not hidden. DGA category disabled (no DNS query names in binetflow).

## Milestones
- [x] M1 Dataset — 13 scenarios downloaded & verified, profiled. 19,976,700 records; 444,699 From-Botnet flows; 6,021 C&C-labelled; 35 infected / 38 normal workstations. Tag `dataset-ready`.
- [x] M2 Preprocessing — 19,975,082 events, 9,932 checkpoints, 26 causal host features. Tag `preprocessing-ready`.
- [x] M3 Baselines RF + flow-MLP. Tag `baseline-ready`.
- [x] M4 TGN implemented and trained on Config A and B.
- [x] M5 Experiments — all 5 models on Config A, Config B and 6 LOFO folds; 8 TGN ablations; `evaluate.py` + `prepare_demo.py` done.
- [x] M6 Investigation module (`ml/investigation/investigate.py`).
- [x] M7 FastAPI backend (`backend/`), all spec endpoints. Tag `backend-ready`.
- [x] M8 React frontend. v1 had 7 pages (tag `frontend-ready`); the current v3 has 5 tabs (see DESIGN.md, tag `dashboard-v3`).
- [~] M9 Integration: 25 pytest tests pass (extraction, splits, metrics, feature causality, API anonymisation/validation); Playwright 36/36 at 1366×768, 1600×900, 1920×1080, 390×844 (screenshots in `frontend/test-results/shots/`); `run.ps1/sh`, `setup.ps1/sh` written. Docs written (README, DESIGN, docs/MODEL, docs/INVESTIGATION, docs/DEMO_GUIDE). `tests/test_fresh_inference.py`: fresh replay reproduces stored Neris-fold scores (atol 1e-3). Demo fresh mode verified via API (S01, 184,889 events replayed on CUDA in 3.2 s). Final refresh done: all 5 models have held-out predictions, `results.json` complete, 26 pytest + 36 Playwright pass on final data. Tags `tgn-ready`, `evaluation-ready`, `demo-ready`. (Test counts have changed since: now 27 pytest and 32 Playwright = 8 tests × 4 viewports.) Pushed to GitHub on 2026-12-14.

## Results so far (genuine; full tables in artifacts/runs/*/evaluation.json)
Config A test (20 infected / 21 normal hosts), Malicious tier:
| Model | Detected | FP hosts | Host AP | Ckpt F1 | Ckpt AP |
|---|---|---|---|---|---|
| Random Forest | 9/20 | 2/21 | 0.884 | 0.499 | 0.846 |
| TGN + MLP | 5/20 | 0/21 | 0.849 | 0.412 | 0.786 |
| Flow MLP (non-temporal) | 0/20 | 1/21 | 0.595 | 0.0 | 0.724 |

Config B test (14 infected / 14 normal): RF 14/14, 8/14 FP; TGN 14/14, 9/14 FP, host AP 0.896 — validation thresholds do not transfer (same physical normal machines, other days).

LOFO (held-out family; detected / normal FP):
| Fold | RF | TGN |
|---|---|---|
| Neris | 12/12, 0/8 | 2/12, 0/8 (host AP 1.0, threshold too strict) |
| Rbot | 15/15, 1/12 | 15/15, 0/12 |
| Virut | 2/2, 0/6 | 2/2, 1/6 |
| DonBot/Menti | 1/1, 0/3 | 1/1, 1/3 |
| Murlo | 1/1, 2/3 | 1/1, 2/3 (host AP 0.33) |
| NSIS.ay | 2/3, 0/3 | 3/3, 0/3 |

Non-temporal flow MLP LOFO: Neris 0/12, Rbot 12/15 (7/12 FP), Virut 0/2, DonBot 0/1, Murlo 0/1, NSIS 0/3 — its validation thresholds are mostly too strict to fire. Config B: 14/14, 7/14 FP.
All runs complete (2026-12-14). Final LOFO mean detection / normal-host FPR / ckpt AP: TGN 86%±34% / 19% / 0.888; snapshot GraphSAGE+LSTM 86%±30% / 11% / 0.799; static GraphSAGE 86%±34% / 22% / 0.925; RF 94%±14% / 13% / 0.972; flow MLP 13%±33% / 15% / 0.846.

Config A (5 of 20 hosts for TGN, sage_lstm, sage_static; RF 9/20; all graph models 0/21 FP). Host PR-AUC: sage_static 0.914, RF 0.884, TGN 0.849, sage_lstm 0.844, flow MLP 0.595.

Ablations (Config A, host AP / detected / FP): full 0.849, 5/20, 0/21 · no_time 0.831, 6/20, 2/21 · no_edge 0.957, 4/20, 0/21 · no_memory 0.825, 6/20, 2/21 · no_beacon 0.923, 7/20, 0/21 · no_hostfeat 0.671, 4/20, 3/21 · k5 0.950, 6/20, 0/21 · k30 0.696, 7/20, 3/21 · focal 0.902, 6/20, 0/21. Host features carry most of the signal; with only 3 training captures, single-run differences between variants are within noise (one seed each).

**Honest conclusion:** on CTU-13 the TGN is competitive but not better than Random Forest on host features. Its graph-only variant is clearly weaker. This is what the app reports.

## Known issues / notes
- Never edit files via PowerShell `Get-Content -Raw`/`WriteAllText` (garbles UTF-8 on PS 5.1) — happened once, repaired.

## Blockers
None. Known weakness: small host counts → wide confidence intervals.


## 2026-12-14 — Dashboard v3 (editorial redesign)
- The user found v2 (pastel, Vanta) looked "AI-generated". Rebuilt in the style of checklist.design: paper ground, Hanken Grotesk, flat panels, one accent colour (baby blue), no status pills or badges.
- 5 tabs: Overview (`/`), How it works (`/method`, new), Live demo, Explore, Results (bar-chart comparison).
- New hero figure from real data: `scripts/prepare_story.py` writes `artifacts/demo_cache/story.json`, served at `GET /api/story` (anonymised; covered by tests/test_api.py).
- Checks: Playwright 32/32 at 4 viewports, pytest 27 passed.
- Revert: tag `dashboard-v2-pastel` (v2) or `dashboard-v1` / `archive/dashboard-v1` (v1). See DESIGN.md.
- Still NOT pushed to GitHub: waiting on the user's decision (large model files and README IPs in data/manifests/hosts_labelled.json).

## 2026-12-14 — Launch video and README
- 66 s, 1920×1080, 60 fps video recorded frame by frame from the real app (virtual clock, scripted cursor/camera/captions) with a synthesised soundtrack: `brag-output/brag.mp4` (not in git, 38 MB), poster `brag-output/brag.jpg`, share copy `brag-output/share-copy.txt`.
- Rebuild scripts in `tools/video/` (see docs/VIDEO.md). Verified: 3960 frames = 66 s × 60 fps.
- README rewritten (TerrainMatch style): rhythm/demo/investigate/method/results GIFs in `docs/media/`, results table, "For the technically curious" dropdown.
- `frontend/src/fx/motion.tsx` exposes `window.__gsap` / `window.__lenis` for the recorder.
- Still not pushed to GitHub.

## 2026-12-14 — Video smoothness fix + investigation clutter
- Judder fixed. Chrome's screenshot clip snapped the camera crop to whole pixels. Now Chrome saves full 2x frames plus a camera log (`frames/cams.json`), and `tools/video/render.py` crops each frame sub-pixel and pipes it to ffmpeg. Lenis is switched off while recording, and scrolls carry their fractional remainder in the crop. Full-frame shots pad the edge so that remainder isn't clamped away.
- Verified on the decoded MP4: 3960 frames at 60 fps, 0 stalls. The remaining frame-to-frame jumps are intended (clicks, cuts, reveal, outro).
- App: the investigation drawer now dims the page behind it (`.drawer-scrim`, click to close). The video frames the drawer flush right. Playwright 32/32.
- GIFs re-cut from the new MP4 (1.5–4 MB each).

## 2026-12-14 — First push to GitHub
- History was rewritten before the push, so no commit contains model binaries (`artifacts/**/*.pt|pkl`), `data/manifests/hosts_labelled.json` (raw CTU IPs) or old GIF versions. Repo pack is about 1.2 MB plus the 5 current GIFs. Those files stay on disk and are gitignored.
- Backup of the pre-rewrite history: `W:\MinorProject\c2-trace-pre-trim.bundle` (local only; contains the raw-IP manifest, so don't share it).
- Pushed `master` and all 11 milestone tags to github.com/Gyrusk/C2_Trace_GNN.

## 2026-12-14 — No-zoom video, handoff docs
- The user found the camera push-ins in the README GIFs distracting. New `NOZOOM=1` take (`tools/video/film.js` switch): no camera moves, full app view, captions in a bottom subtitle strip. Only the GIFs were re-cut from it (`tools/video/gif-source.mp4`). The launch video `brag-output/brag.mp4` is unchanged and was approved by the user, so don't re-render it.
- Added handoff docs so the project can be picked up cold: `AGENTS.md` (start here), `docs/HISTORY.md` (every step in order, with reasons), `docs/ARCHITECTURE.md` (code map, data flow, API, pages). Refreshed `docs/DEMO_GUIDE.md` for the v3 UI; marked the spec's UI section as superseded.
- The agent-specific notes file is kept local only (excluded via `.git/info/exclude`); `AGENTS.md` carries the same rules in the repo.
