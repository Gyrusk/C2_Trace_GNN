# How the project was built, step by step

This is a chronological account of the implementation: what was done in each step, and why. Current numbers are in `PROJECT_STATUS.md` and `artifacts/metrics/results.json`; this file explains how they came to be.

## 0. Starting point (2026-12-13)
- The project had been presented in two review decks (Phase I and Phase II). They promised CTU-13 flows → time-ordered events → TGN → MLP score + threshold alert → flow history → investigation (first suspicious contact, related hosts, timeline) → a dashboard, with a GraphSAGE+LSTM baseline. The metrics promised were precision, recall, F1, false alerts, first-alert delay and processing time, on scenario-separated splits with no future leakage.
- The user then supplied a detailed requirements spec (condensed in `docs/SPEC.md`). It fixed the stack (FastAPI + React + Sigma.js instead of Streamlit), the splits, the evaluation protocol and strict honesty rules.
- The working folder was empty: no code and no PyTorch install.

## 1. Environment
- Python 3.12 venv with torch (CUDA 12.8), torch_geometric, polars, duckdb and scikit-learn; Node 24 for the frontend. `requirements.lock.txt` is a `pip freeze`.
- The CTU server sends an incomplete TLS chain. We fixed this with `truststore` (the OS trust store) rather than disabling verification.

## 2. Dataset acquisition — tag `dataset-ready`
- `scripts/download_dataset.py` fetches only each capture's labelled `.binetflow` file and its README, never executables or pcaps. It is resumable, writes `.part` files, retries, and records a SHA-256 per file.
- An archive mode exists: it streams the official tarball and extracts only flow and README members, with traversal, link and executable checks (`tests/test_extraction.py`).
- `scripts/inspect_dataset.py` profiles everything and writes it to `data/manifests/`; the website reads these counts and never hardcodes them. Result: 19,976,700 records in 13 scenarios.
- **Label decision:** an *infected host* is a source of From-Botnet flows **and** listed as infected in the capture README. This excludes 7 external P2P peers in S03/S12. A *normal workstation* is a From-Normal source that is listed in the README and is not a server. Background traffic is never assumed clean. Result: 35 infected hosts and 38 normal workstations. Details are in `docs/DATA.md`.

## 3. Preprocessing — tag `preprocessing-ready`
- `scripts/preprocess_dataset.py` removes unparsable rows, non-IPv4 flows (ARP) and exact duplicates; 19,975,082 events are kept, and the reasons are counted in `preprocess_report.json`.
- **Event time is the flow's end** (`avail_ts = StartTime + Dur`), because a flow's bytes and duration are only known when it closes. This one choice prevents a whole class of leakage.
- The ordering is deterministic, node ids are scenario-scoped, and the API and UI see only pseudonyms (`Sxx-hNNNNNN`).
- `scripts/build_checkpoints.py` creates a checkpoint every 120 s for each eligible host that was active in the interval: 9,932 checkpoints, with 26 strictly causal host features. Labels are 1 after the host's first malicious flow, 0 for normal hosts, and −1 (excluded) for infected hosts before that onset. `tests/test_features_causal.py` proves that future events never change past features.

## 4. Baselines — tag `baseline-ready`
- Random Forest on the 26 host features, and a non-temporal flow MLP whose host score is the maximum flow logit in the interval (`scripts/train_baselines.py`).

## 5. The TGN — tag `tgn-ready`
- Written directly in PyTorch (`ml/models/tgn.py`), following Rossi et al. 2020. It has per-node memory with a GRU, mean aggregation of messages that arrive at the same moment, a learned log-time encoding, attention over the 15 most recent neighbours, and an MLP head over the embedding plus host features, giving one logit.
- It trains by chronological replay, using truncated BPTT per checkpoint window and early stopping on validation AP. Memory resets for every capture. The model has 218,017 parameters.
- `tests/test_fresh_inference.py` checks that replaying a capture from its start reproduces the stored scores.

## 6. Graph baselines, experiments and ablations — tag `evaluation-ready`
- Static GraphSAGE and snapshot GraphSAGE+LSTM (`scripts/train_graph_baselines.py`) use the same checkpoint targets.
- `scripts/run_experiments.py` runs all 5 models on Config A, Config B and 6 LOFO folds (one per family). S07 is never used for selection.
- Thresholds are chosen on validation only, in logit space. Upper: above every validation normal host. Lower: the 98% quantile of normal checkpoints. Temperature scaling is used for the reported probabilities only.
- 8 TGN ablations run on Config A (`scripts/run_ablations.py`).
- **Outcome, reported honestly:** the TGN is competitive but not the best. On unseen families it catches 24/34 infected hosts with 4/35 false alarms; Random Forest on host features catches 33/34 with 3/35. Host features carry most of the signal. The app states this plainly.

## 7. Investigation module
`ml/investigation/investigate.py` handles the investigation:
- the detection point, and a look-back estimate of onset (the start of elevated scores, not the infection time);
- repeated destinations, with interval regularity;
- related hosts, separated into "flagged by model" and "shares destination only";
- a timeline, plus HTML/JSON/CSV exports.

No claims of patient zero or exfiltration are made.

## 8. Backend — tag `backend-ready`
- FastAPI app (`backend/`) with every endpoint from the spec plus `/api/story`. It binds to 127.0.0.1 and validates inputs.
- Responses are anonymised, and the API has no file or command endpoints.
- `scripts/prepare_demo.py` assembles **held-out** predictions: each scenario is scored by the LOFO model that never saw its family. These are what the app shows.

## 9. Frontend v1 — tags `frontend-ready`, `demo-ready`
- React + Vite + TS with 7 pages in the spec's green/IBM Plex style; Sigma.js WebGL graph; D3 charts.
- Playwright tests at 4 viewports, plus `setup.ps1/.sh` and `run.ps1/.sh`.
- The code is kept in `archive/dashboard-v1/` and tag `dashboard-v1`.

## 10. Redesign v2 — tag `dashboard-v2-pastel`
The user asked for fewer tabs (3–4), light airy colours such as baby blue, and a "cool" feel. v2 used 4 tabs, a pastel palette and a Vanta WebGL background. The user rejected it as looking AI-generated.

## 11. Redesign v3 (current) — tag `dashboard-v3`
- Modelled on checklist.design, as the user suggested.
- The user then asked for **5 tabs** with real numbers and graphs that are "not too easy, not too complex", and later for **one colour** and no "AI-looking" elements (status pills, badges, chips).
- Result: paper ground, Hanken Grotesk, a single baby-blue accent, red only for the bot. The 5 tabs are Overview, How it works (new), Live demo, Explore and Results.
- New hero figure: `scripts/prepare_story.py` picks, by a stated rule, the most regular detected bot (S13 Virut, 13 check-ins 3.8 min apart). The figure shows its hour of traffic against a normal computer, with the TGN score crossing the line 52 s after infection.
- `DESIGN.md` documents v3 and how to restore v1 or v2.

## 12. Launch video and README
- A 66 s, 1920×1080, 60 fps video recorded **frame by frame from the real app** (`tools/video/`):
  - a virtual page clock, so every animation advances exactly 1/60 s per frame;
  - a scripted cursor, captions and route cuts;
  - a synthesised soundtrack in which the bot's real check-ins become pings.
  
  The demo case is a real recorded window (S10-w03, Rbot).
- The README was rewritten in the style of the user's other project: GIFs from the video, a plain-language results table, and a "For the technically curious" dropdown.

## 13. Smoothness fix
- The user saw judder. Chrome's screenshot crop snapped to whole pixels, and the smooth-scroll library occasionally fought the scripted scroll.
- Fix: capture full 2× frames plus a camera log, crop at sub-pixel precision in `tools/video/render.py`, and switch off Lenis while recording. Verified on the decoded MP4: 0 stalls.
- The investigation drawer also gained a dimmed backdrop, because the page behind it looked cluttered.

## 14. First push to GitHub
Before the first push, git history was rewritten so that no commit contains model binaries (about 96 MB) or the raw-IP host manifest. Those files stay on the local disk only. `master` and all milestone tags were pushed.

## 15. No-zoom video and handoff docs
- The user found the camera push-ins in the README GIFs distracting. A `NOZOOM` switch in `tools/video/film.js` records a take with no camera moves: every frame shows the full app view, and captions sit in a bottom subtitle strip so they never cover content. Only the GIFs were re-cut from that take. The user approved the launch video as it was, so it keeps its push-ins.
- These handoff docs were added (`AGENTS.md`, `docs/ARCHITECTURE.md`, this file), so the project can be picked up cold.
