# C2-TRACE — start here

This file is the entry point for anyone, human or AI, picking up this project cold. Read it first, then follow the reading order below.

## What this is
An M.Tech minor project: **"Behaviour-Based Detection of Malware Command-and-Control Traffic Using Graph Neural Networks"**. The app is called **C2-TRACE**.

- **Model.** A Temporal Graph Network (TGN) with an MLP head reads recorded network flows (the public CTU-13 botnet dataset) as a continuous-time event stream. Every 2 minutes it gives each computer a threat score, and validation thresholds turn that score into a tier: Legitimate, Suspicious or Malicious.
- **Baselines.** Four baselines are evaluated on the same splits: Random Forest, a non-temporal flow MLP, static GraphSAGE, and snapshot GraphSAGE+LSTM. The main test is leave-one-malware-family-out (LOFO).
- **Investigation.** For a flagged host it reconstructs the incident: estimated onset, repeated destinations, related hosts, a timeline and an export.
- **App.** A local web app (FastAPI + React) shows all of this. It has 5 tabs: Overview, How it works, Live demo, Explore and Results.

Everything is offline and local. The API binds to 127.0.0.1 only.

## Reading order
1. `AGENTS.md`: you are here. Rules, layout, how to run, current state.
2. `PROJECT_STATUS.md`: milestones, decisions log, genuine results, and a dated log of every work session. It is the source of truth for "what is done".
3. `docs/HISTORY.md`: the implementation story, step by step and in order, with the reasons behind each choice.
4. `docs/ARCHITECTURE.md`: code map, data flow, generated files, API endpoints, frontend pages.
5. `docs/SPEC.md`: the condensed requirements. Section numbers like "spec §15" refer to it. **Its UI section (H–J) is superseded by `DESIGN.md`.** See "Deliberate deviations" below.
6. `docs/DATA.md`, `docs/MODEL.md` and `docs/INVESTIGATION.md`: the method in detail.
7. `DESIGN.md`: the current UI design (v3) and how to restore older looks.
8. `docs/DEMO_GUIDE.md` (examiner walkthrough), `docs/VIDEO.md` (launch video) and `README.md` (the public face).

## Hard rules (from the spec and from the user; do not break them)
- **Never fabricate or hardcode results or dataset counts.** The UI reads generated JSON (`artifacts/metrics`, `artifacts/demo_cache`, `data/manifests`). If something hasn't been run, it shows "not evaluated" or "unavailable".
- **Never download or extract malware executables or pcaps.** Only CTU-13 `.binetflow` flow files and README text.
- **No leakage.** Features are causal only: an event counts at time t only if `avail_ts ≤ t`, where `avail_ts` is the flow's end time. Preprocessors are fitted on training scenarios only. S07 (Sogou) is never used for training, validation, calibration or model selection.
- **Families:**

  | Family | Scenarios |
  |---|---|
  | Neris | S01, S02, S09 |
  | Rbot | S03, S04, S10, S11 |
  | Virut | S05, S13 |
  | DonBot/Menti | S06 |
  | Murlo | S08 |
  | NSIS.ay | S12 |
  | Sogou | S07 (auxiliary only) |

  Never split a family across folds.
- **Privacy.** Hosts appear only as scenario-scoped pseudonyms `Sxx-hNNNNNN`. Raw IPs and payloads are never returned by the API. Raw-IP files are never committed: `data/manifests/hosts_labelled.json` is gitignored.
- **No personal names** (students or guide) anywhere in the app UI.
- **No offensive functionality.** The app takes no network actions and has no shell, file or exec endpoints.
- **Never disable TLS verification.** The CTU server sends an incomplete certificate chain, so Python uses `truststore`.
- **Git.** The remote is `origin` = https://github.com/Gyrusk/C2_Trace_GNN. Push only with the user's explicit approval.
- **Model binaries are never committed.** `artifacts/**/*.pt|pkl` are generated and gitignored.
- **Keep `PROJECT_STATUS.md` updated** after every meaningful step. The user asked for frequent documentation.

## Environment and gotchas
- The developer machine: Windows 11, PowerShell 5.1, Python 3.12 venv at `.venv` (torch with CUDA 12.8), Node 24 / npm 11, RTX 4060 Laptop 8 GB, 24 GB RAM. CPU fallback must keep working.
- Always run Python as `.\.venv\Scripts\python.exe -X utf8 ...`.
- **Do not edit files with PowerShell `Get-Content -Raw` + `WriteAllText` or `Set-Content`.** PS 5.1 reads BOM-less UTF-8 as cp1252 and garbles `·`, `§`, `→` and similar characters. Edit with a proper editor or with Python using `encoding='utf-8'`.
- After `scripts/prepare_demo.py` (or any change to `artifacts/`), restart the backend so it reloads the predictions.

## How to run
Prerequisites: Python 3.12 and Node 20+ on PATH, about 9 GB of free disk (2.5 GB raw flows, 0.5 GB processed, about 5 GB venv), and internet access for the one-time setup only. A GPU is recommended for training; on CPU, training takes several hours.

```powershell
.\setup.ps1                  # venv + Python packages (requirements.lock.txt) + frontend build
.\setup.ps1 -Data            # + download CTU-13 flows, verify, profile, preprocess, build checkpoints
.\setup.ps1 -Data -Train     # + train all 5 models on all splits, ablations, compile results, demo cache
.\run.ps1                    # offline app on http://127.0.0.1:8765 (checks that the prepared files exist first)
```

On Linux or macOS use `./setup.sh --data --train`, then `./run.sh`. Add `-Cpu` / `--cpu` for CPU-only PyTorch. Every pipeline step is resumable and skips finished work. The individual commands are listed in `PROJECT_STATUS.md` under "How to resume".

**What is in git and what is generated:**
- In git: the code, configs, `data/manifests/*` (except the raw-IP host file), `artifacts/metrics/*.json`, and each run's `evaluation.json` and `meta.json`.
- Generated, never in git: raw and processed data, model checkpoints, held-out predictions (`artifacts/predictions`), the demo cache (`artifacts/demo_cache`) and the incident DB.

A fresh clone therefore needs `setup -Data -Train` before `run` works.

**Tests:**
```powershell
.\.venv\Scripts\python.exe -X utf8 -m pytest -q -p no:warnings tests   # 27 tests, needs processed data for the API ones
cd frontend; npx playwright test; cd ..                                 # 32 tests (8 x 4 viewports), needs the app running
```

## Current state (2026-12-14)
- **Complete:** data pipeline, all 5 models on Config A, Config B and the 6 LOFO folds, 8 TGN ablations, calibration, investigation, backend, frontend (v3 design), tests, docs, and the launch video with README GIFs.
- **Pushed** to GitHub. History was rewritten before the first push, so no commit contains model binaries or the raw-IP manifest.
- **Honest headline:** the TGN is competitive but not the best. On unseen families it catches 24/34 infected hosts with 4/35 false alarms; Random Forest on the same host features catches 33/34 with 3/35. The app and README report this as measured. Details are in `PROJECT_STATUS.md` → "Results".

## Deliberate deviations (agreed with the user; don't "fix" them back)
- **UI.** The spec's palette (green accent, IBM Plex Sans) and its 7-tab layout were replaced at the user's request: first by v2 (pastel), then by **v3** (paper ground, Hanken Grotesk, one baby-blue accent, 5 tabs). `DESIGN.md` describes v3, and old routes redirect. The user explicitly disliked "AI-looking" UI: no status pills, badges, eyebrows, gradients or decorative WebGL.
- **Stack.** The project's earlier Phase I/II presentations proposed NetworkX + Streamlit. The detailed spec replaced that with FastAPI + React + Sigma.js, which is what is built.
- **README GIFs have no camera zoom.** The user found push-ins distracting in the GIFs, so they come from a separate no-zoom take: the full app view, with captions in a bottom subtitle strip (`NOZOOM=1`, see docs/VIDEO.md). The launch video (`brag-output/brag.mp4`, not in git) keeps its push-ins: the user approved it as it is, so don't re-render it.
