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

## 2026-12-14 — Newer-dataset survey (research only)
- Looked for a dataset newer than CTU-13 (2011). Findings in `docs/DATASET_SURVEY.md`. Nothing downloaded, no code changed.
- No public dataset combines a shared multi-host network, host-level C2 labels with onset, and many modern families.
- Best candidates: CTU-SME-11 (2023, same lab, 11 real devices; its archives bundle pcaps, so it needs the user's decision under the no-pcap rule) and DEDALE (2025, 30 workstations, one APT with C2 beaconing; Zeek logs downloadable without pcaps). CESNET-CC25 was judged a poor fit (lab VMs vs ISP backbone, folder-level labels).

## 2026-12-14 — Minor project report (Word + PDF)
- Output: `report/C2-TRACE_Minor_Project_Report.docx` and `.pdf` (57 pages). This is a joint report of the two-student team, course MCN461P, M.Tech CNE, 2026-27. Title: "Behaviour-Based Detection of Malware Command-and-Control Traffic Using Graph Neural Networks".
- Layout follows the RVCE 2024/2025 templates: cover, certificate, declaration, acknowledgement, abstract, TOC, lists of figures and tables, glossary, chapters 1-9, references (IEEE, 30 entries), Appendix A and a plagiarism-report placeholder. Body text is Times New Roman 12 pt, 1.5 spacing, margins L1.5" R/T/B1".
- Rebuild steps, run from `report/build`:
  - `.\.venv\Scripts\python.exe -X utf8 report\build\make_facts_and_charts.py` (from the repo root). It writes `facts.json` and the charts in `fig/`.
  - `node render_diagrams.mjs`
  - `node capture_app.mjs` (needs the app running on port 8765)
  - `node build_report.js`
  - `powershell -ExecutionPolicy Bypass -File finalize_word.ps1` (Word COM updates the TOC and fields, then exports the PDF)
- Every number in the report comes from `results.json`, the manifests or `facts.json`.
- Still for the user to do: signatures on the certificate and declaration, and the plagiarism report attachment.
- Later the same day the user asked for the layout of the department's internship report (an internship report in the user's Downloads) to be copied. The report was reformatted to match it (now 59 pages). Changes:
  - Margins are L/R 1700 twips.
  - Front pages have a thick-thin page border and a "Page n" footer.
  - Body pages have the title above a thick-thin rule and the footer "M.Tech, Dept of CSE, RVCE | 2026-2027 | Page x of y".
  - Chapters open with "CHAPTER n" on the left and the title centred below it. Section headings are in capitals.
  - Bullets are ➢ arrows and captions are bold ("Figure x.y:").
  - The contents and the lists of figures and tables are borderless tables. Their page numbers are PAGEREF fields on bookmarks, which `finalize_word.ps1` updates, including in the footers.
- Then, at the user's request, the report was cut from 59 to 34 pages: 9 front pages, 22 chapter pages, 2 pages of references and 1 plagiarism page.
  - All nine chapters are kept, rewritten in a plainer voice. The glossary and the appendix were dropped.
  - Author order on the title page was changed. The acknowledgement no longer thanks the CTU-13 authors.
  - The references are the 16 papers from the PPTs, with HADGA (Sun et al.) as the base paper.
  - The cover, certificate and declaration have more slack, so they don't spill onto a second page in Word.
  - Next, references were cut to 9 at the user's request: HADGA [1], the 7 other survey papers from the PPTs, and the TGN paper (Rossi et al.). Citation numbers [n] now appear only in the literature survey (section 1.2); the user doesn't want them anywhere else. The report is now 33 pages. The ➢ bullets stay: the RVCE guide says nothing about bullet style.
  - `build_report.js` honours a `REPORT_OUT` environment variable, and `finalize_word.ps1` takes `-Docx`. This lets you build to another path while the report is open in Word.
  - Final report layout (32 pages):
    - From chapter 1 on, margins are 2.0 / 1.8 / 2.2 / 2.0 cm (left / right / top / bottom), with the header 1.0 cm and the footer 0.9 cm from the edge. The footer year is centred.
    - Type sizes: chapter titles 16 pt, section headings (6.1 …) 14 pt, sub-sections 12 pt bold, body 12 pt.
    - One-page chapters show a single page number in the contents. `finalize_word.ps1` freezes those cells and always closes the document, even after an error.
    - A copy is in the user's `Downloads\MinorProjectDocsClg\MinorProjectReport_Final.docx/.pdf`.

## UI performance pass (frontend)
- The user reported the UI as laggy, so it was tuned for 60, 144 and 200 Hz displays.
- What changed:
  - **Smooth scrolling (Lenis) removed.** Scrolling is native and runs on the compositor thread.
  - **The unused Vanta / three.js background removed.** The `three`, `vanta`, `lenis` and `@types/three` packages were uninstalled.
  - **Pages are lazy-loaded** and warmed in the background once the first page is up. The main bundle went from 799 KB to 437 KB; Sigma and D3 are now in their own chunks.
  - **The Overview rhythm chart draws about 10 binned `<path>`s** instead of 6,486 `<line>`s. That page went from 6,742 to 317 DOM elements.
  - **The nav bar is opaque** instead of using `backdrop-filter: blur`.
  - **The skeleton shimmer animates with `transform`** instead of `background-position`.
  - **The graph layout runs in a Web Worker** (`frontend/src/graph/fa2.worker.ts`), with a main-thread fallback.
  - **The graph's particle layer** draws one batched path per frame and skips frames with nothing to draw. It is sized by a ResizeObserver, and the fps label is updated without a React re-render.
- The backend now serves `index.html` with `Cache-Control: no-cache`, so a rebuilt frontend shows up on reload.
- Measured in the built-in browser on a 200 Hz panel, during scripted scrolling:
  - Overview went from about 112 to 196 fps. Method, Results and Explore hold 196–198 fps.
  - No long tasks while scrolling.
  - Switching recordings on Explore still has one 50–75 ms task: building the Sigma renderer, not the layout.

## Project guide PDF (for the team's viva prep)
- `report/guide/`: a 15-page A4 study guide written in plain language. It covers the idea, the problem, the pipeline, the model, how it is tested, honest results, architecture, a file map, install steps, an app tour, the investigation workflow, viva Q&A and a glossary.
- The source is `guide.html` + `guide.css`; images are in `img/`, resized from `report/build/fig`. Build it with `report/guide/print_guide.ps1` (headless Edge, `--print-to-pdf`).
- Every number comes from `report/build/facts.json` and `artifacts/metrics/results.json`. Some numbers are typed into the HTML: the LOFO grid, the result bars and the per-recording chart. Rebuild the guide if the results change.
- A copy is in the user's `Downloads\MinorProjectDocsClg\C2-TRACE_Project_Guide.pdf`. `report/guide/` is not committed yet.

## 2026-12-20 — Dashboard v4: three tabs, less text
- Why: the invigilators said the UI was good but had too much information and text. The app now has 3 tabs instead of 5:
  - **How it works** (`/`, `pages/Home.tsx`): headline, the bot-rhythm figure, three one-line steps, two buttons.
  - **Live demo** (`/demo`): case → Run detection (TGN + Random Forest, fixed) → Reveal the truth → Investigate. Shows the top 8 computers and a small graph. Starts on the selected recording (S11), so the first run has bots in it. No model chips, advanced settings or session tally.
  - **Results** (`/results`): LOFO headline (caught, false alarms, typical alert time), two bar charts for the 5 models, a three-point honest takeaway. All other metrics are under one folded "Full metrics for examiners" (`ResultsDetail`). The headline numbers are plain text, not a count-up, so a screenshot never shows a half-counted value.
- The investigation drawer shows a summary, 4 key facts, the score chart and the top 3 servers. The timeline, tables and limitations are under "Full investigation details".
- Old links redirect: `/method`, `/how`, `/model` → `/`; `/explore`, `/explorer` → `/demo`; `/research` → `/results`.
- Removed pages: Story, Method, Model, Explorer, Research.
- **Backup of v3:**
  - branch `backup/ui-v3-original` and tag `ui-v3-before-revamp` (both at 9ab3d6f);
  - source zip `W:\MinorProject\C2-TRACE_UI_v3_original_backup.zip`.
  - Revert the frontend: `git checkout ui-v3-before-revamp -- frontend`, then `npm run build`.
- Tests:
  - `frontend/tests/app.spec.ts` was rewritten for 3 tabs. 7 tests × 4 viewports = 28 passed.
  - pytest: 27 passed.
- `tools/video/film.js` and `report/build/capture_app.mjs` still target the v3 UI. The video, report and deck were made from v3 and were not re-rendered.

## 2026-12-20 — UI v2 "one line per computer" (branch `ui-v2` only)
- **Branches.** `master` keeps the original 5-tab UI. `ui-v2` holds the redesigned UI. The two are kept apart on purpose and are never merged. Switching branches changes the served UI only after `npm run build`.
- **Why.** Feedback: five models is too many to compare. Compare ours with the base paper, add a small novelty, and show why ours is better, in 3–4 tabs.
- **Design.** Follows the antialgorithm skill's interface rules: the layout comes from the question each screen answers, not the stat-card dashboard default. The skill was read, not installed.
  - White background, ink type, hairlines instead of rounded panels.
  - Colour carries meaning only: red = malicious / false alarm, amber = suspicious, blue = our model's marks.
  - One large statement per tab.
- **Models compared.**
  - Ours (TGN).
  - "Base paper approach" = snapshot GraphSAGE + LSTM, the closest model in this project to HADGA's snapshot-based dynamic GNN.
  - Random Forest.
  - The other two models stay in the folded examiner section (`ResultsDetail`).
- **Tabs.**
  1. **Overview** (`/`, `pages/Home.tsx`): headline, the bot-rhythm figure, and "What this project adds". The three additions: the confirmation rule, a memory with no cut-off, and an explanation for every alert.
  2. **How it works** (`/how`, `pages/How.tsx`): the same real hour drawn as each model sees it. The base paper approach sees 2-min snapshots and keeps the last 8 (from `scripts/train_graph_baselines.py`). Ours keeps a running memory. A time slider shows what each still remembers. Then the model steps and the leave-one-family-out grid.
  3. **Live demo** (`/demo`): ours vs the base paper approach on the same hour, one row per computer. Each 2-minute check is one cell coloured by tier. Then reveal (✓/✗ per model) and investigate. On S11, ours caught 3/3 and the base paper approach 2/3, with 0 false alarms each.
  4. **Results** (`/results`):
     - A rule switch: the confirmation rule (k tuned on validation) or the normal alarm line, plus a what-if k = 1..5.
     - A 3-column scoreboard.
     - 34 infected computers drawn as lines, with each model's alarm time on a log axis.
     - 35 normal computers drawn as squares, red for a false alarm.
     - A "What these numbers do not say" list. It states that Random Forest wins under the normal line (33/34), and that the rule delays our alert from 1.6 to 23 min.
- **Backend.** New `backend/services/alerts.py` and `GET /api/results/alerts?models=…`. They recompute the IEEE-paper rules per computer from `artifacts/runs/<model>/lofo_<fam>/main/predictions.parquet`. Results match the paper:

  | Model | Normal rule (caught, false alarms) | Confirmation rule (caught, false alarms) |
  |---|---|---|
  | Ours (TGN) | 24/34, 4/35 | 28/34, 4/35 |
  | Base paper approach | 24/34, 4/35 | 22/34, 6/35 |
  | Random Forest | 33/34, 3/35 | 21/34, 3/35 |

- **Tests.**
  - pytest: new `test_results_alerts_match_lofo_counts`; 28 passed.
  - Playwright: rewritten for 4 tabs; 8 tests × 4 viewports = 32 passed.
- **Later on 2026-12-20:**
  - The model called "Base paper approach" is now **"Snapshot GNN"** in the UI. Its subtitle reads "the base paper's method: the network as 2-min snapshots". The user preferred a plain name over the HADGA acronym (Hierarchical Attention-based Dynamic GNN Algorithm).
  - The fair-test grid on How it works is now one round at a time: Learn from / Set the alarm line on / Test on boxes, with a round picker that auto-advances.
  - README rewritten for ui-v2 (new screenshots in `docs/media/v2/`, made by `frontend/tests/capture_readme.mjs`). `master` keeps the old README.
  - "Full metrics" (was "Full metrics for examiners") is now a single table: 5 models × normal rule / confirmation rule (caught, false alarms, typical alert) + ranking quality. `ResultsDetail.tsx` is no longer used by the UI.

## 2026-12-20 - Prepared-files release (run without training or a GPU)
- `scripts/make_prepared_bundle.py` zips every git-ignored file under data/processed, artifacts/runs, artifacts/predictions and artifacts/demo_cache (181 files, 660 MB unpacked, 611 MB zip, SHA-256 eeef1a1a...a9b7). Raw CTU-13 download, raw-IP host manifest, logs and app.sqlite are left out.
- `scripts/fetch_prepared.py` downloads it from release `data-v1` (or uses `--zip PATH`), checks the SHA-256, only writes the allowed folders, refuses to overwrite without `--force`.
- `setup.ps1 -Prepared [-Cpu]` / `-Zip PATH`; `setup.sh --prepared` / `--zip=PATH`. README Try-it section updated.
- Tested: app with CUDA hidden (`CUDA_VISIBLE_DEVICES=-1`) loads all 5 models; fresh TGN replay S11 0.85 s, S03 4.25 s on CPU. Clean worktree + `--zip` install + CPU API check passed.
