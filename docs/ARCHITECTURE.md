# Architecture and code map

## End-to-end data flow
```
CTU-13 .binetflow (13 captures, official server)
  │ scripts/download_dataset.py     resumable, .part files, SHA-256 → data/raw/Sxx/, data/manifests/downloads.json
  │ scripts/extract_dataset.py      verify + index (safe extraction in archive mode) → data/manifests/dataset_manifest.*
  │ scripts/inspect_dataset.py      profile + host labels → data/manifests/dataset_profile.*, hosts_labelled.json (raw IPs, gitignored)
  │ scripts/preprocess_dataset.py   clean, avail_ts = start + dur, deterministic order, pseudonyms
  │                                  → data/processed/events/Sxx.parquet, data/processed/nodes/Sxx.parquet
  │ scripts/build_checkpoints.py    120 s grid × eligible hosts, 26 causal host features
  │                                  → data/processed/checkpoints/Sxx.parquet, artifacts/metrics/feature_registry.json
  ▼
Training (scripts/run_experiments.py drives the per-model scripts over every split)
  │ scripts/train_tgn.py             TGN + MLP (ml/models/tgn.py)
  │ scripts/train_baselines.py       rf, mlp_flow
  │ scripts/train_graph_baselines.py sage_static, sage_lstm
  │ scripts/run_ablations.py         8 TGN variants on Config A
  │   → artifacts/runs/<model>/<split>/<tag>/{evaluation.json, meta.json, predictions.parquet, last.pt|model.pkl, model_bundle.pt}
  ▼
  │ scripts/evaluate.py      compile every run → artifacts/metrics/results.json   (what the Results page shows)
  │ scripts/prepare_demo.py  held-out predictions per model → artifacts/predictions/heldout_<model>.parquet,
  │                          demo windows → artifacts/demo_cache/case_index.json
  │ scripts/prepare_story.py hero-figure data → artifacts/demo_cache/story.json
  ▼
backend/ (FastAPI, 127.0.0.1:8765) ── serves /api/* and the built frontend (frontend/dist)
  ▼
frontend/ (React + Vite + TS) ── 5 tabs
```
Splits are defined in `configs/splits.yaml` and checked automatically by `ml/data/splits.py`. Hyperparameters, the checkpoint grid and the calibration rule are in `configs/default.yaml`. Dataset sources are in `configs/dataset.yaml`.

## Python packages
| Path | Role |
|---|---|
| `ml/data/ctu13.py` | `.binetflow` parsing; label taxonomy (`label_group`, `is_cc`, `y_flow`) |
| `ml/data/splits.py` | Config A/B and the 6 LOFO folds, with leakage checks (no family across partitions, S07 isolated) |
| `ml/features/flow_features.py` | Per-flow edge features (numeric standardised on train, protocol/direction/port/state one-hots) |
| `ml/features/host_features.py` | The checkpoint table and the 26 causal host features, in groups (one group, `beacon`, is dropped for that ablation) |
| `ml/models/tgn.py` | TGN in plain PyTorch: per-node memory + GRU, mean message aggregation, learned time encoding, attention over K recent neighbours, MLP head → 1 logit |
| `ml/training/common.py` | Loading checkpoints, assembling prediction tables, saving runs |
| `ml/evaluation/metrics.py` | Validation-only thresholds in logit space, temperature scaling, ECE, checkpoint and host metrics, Wilson CIs, timing |
| `ml/investigation/investigate.py` | Incident reconstruction from stored scores and flow records (see `docs/INVESTIGATION.md`) |
| `backend/main.py` | App factory; readiness states; warms the default scenario; mounts `frontend/dist` |
| `backend/api/routes.py` | All endpoints: validated inputs, bounded and anonymised outputs |
| `backend/services/store.py` | Read-only access to generated files; pseudonyms only, never raw IPs |
| `backend/services/inference.py` | Fresh TGN inference: replays a scenario from its start with the LOFO model that held that family out |
| `backend/services/incidents.py` | Incident storage (`artifacts/app.sqlite`) and report export (HTML, JSON, CSV) |
| `backend/services/state.py` | Readiness: starting → loading dataset → loading model → preparing cache → ready/error |

## API (all under `/api`, localhost only)
`GET status · dataset/summary · scenarios · families · models · graph · hosts · hosts/{id} · hosts/{id}/timeline · hosts/{id}/neighbours · story · demo/cases · demo/random · results · results/lofo · results/curves · results/ablations · results/calibration · results/hosts · training/history · incidents · incidents/{id}/report?format=html|json|csv`
`POST demo/run · incidents/investigate`

`tests/test_api.py` checks that responses contain no IPv4 addresses and that bad inputs are rejected.

## Frontend (`frontend/src`)
| File | Role |
|---|---|
| `main.tsx`, `App.tsx` | Fonts (bundled @fontsource), TanStack Query, routes and old-route redirects |
| `api/client.ts` | Typed fetch helpers |
| `components/Nav.tsx` | Top nav with the GSAP underline; shows "Backend offline" only on error |
| `components/Investigation.tsx` | Investigation drawer (with a dimmed backdrop) and exports |
| `components/common.tsx` | Panels, formatters, error boxes |
| `charts/Charts.tsx` | D3/SVG charts |
| `graph/NetworkGraph.tsx` | Sigma.js 3 + graphology WebGL communication graph |
| `fx/motion.tsx` | GSAP + Lenis (smooth scroll), Reveal and CountUp; exposes `window.__gsap` and `window.__lenis` for the video recorder |
| `pages/Story.tsx` | **Overview** `/`: hero "rhythm" figure from `/api/story`, key numbers, honest comparison, limits |
| `pages/Method.tsx` | **How it works** `/method`: pipeline counts, model blocks, LOFO grid, ablation bars, training curve; folds `Model.tsx` |
| `pages/Demo.tsx` | **Live demo** `/demo`: random case → run models (recorded or fresh) → reveal → comparison → investigate |
| `pages/Explorer.tsx` | **Explore** `/explore`: host directory, graph, inspector, flows, investigation |
| `pages/Results.tsx` | **Results** `/results`: headline numbers, 4 comparison bar charts, family table; folds `ResultsDetail.tsx` and `Research.tsx` |
| `styles/tokens.css`, `fx.css`, `app.css` | Design tokens (v3), component styles, base layout |

Tests are in `frontend/tests/app.spec.ts` (Playwright, 4 viewports). They check console errors, overflow, raw IPv4 addresses, `undefined`/`NaN` and external requests.

## Other folders
- `archive/dashboard-v1/`: the original v1 UI, kept for reference (restore notes are in `DESIGN.md`).
- `tools/video/`: launch-video recorder (see `docs/VIDEO.md`). Not part of the app.
- `docs/media/`: README GIFs.
