# C2-TRACE — Project status

_Last updated: 2026-12-14 (session 1)_

Read `AGENTS.md` (rules), `docs/SPEC.md` (condensed requirements), `docs/DATA.md` (data/label rules).

## How to resume (each step is idempotent / resumable)
```powershell
cd W:\MinorProject\c2-trace
$py = ".\.venv\Scripts\python.exe"
& $py -X utf8 scripts\download_dataset.py        # skips files already downloaded
& $py -X utf8 scripts\extract_dataset.py         # manifest (+ safe archive extraction if archive mode)
& $py -X utf8 scripts\inspect_dataset.py         # profile -> data/manifests/dataset_profile.json
& $py -X utf8 scripts\preprocess_dataset.py      # -> data/processed/events|nodes/Sxx.parquet (~40 s total)
& $py -X utf8 scripts\build_checkpoints.py       # -> data/processed/checkpoints/Sxx.parquet (~3 s)
& $py -X utf8 scripts\run_experiments.py --models rf mlp_flow tgn sage_static sage_lstm --splits all   # skips finished runs
& $py -m pytest -q tests
```
TGN training resumes from `artifacts/runs/tgn/<split>/<tag>/last.pt` automatically.

## Environment (inspected)
- Windows 11, Ryzen 7 7435HS (8C/16T), 23.7 GB RAM, RTX 4060 Laptop 8 GB, W: ~340 GB free.
- Python 3.12.10 venv `.venv` (torch 2.11.0+cu128, CUDA OK; torch_geometric 2.8.1; polars 1.x; duckdb 1.x). `requirements.lock.txt` = pip freeze.
- Node 24.22 / npm 11.19; git 2.56. Remote `origin` = https://github.com/Gyrusk/C2_Trace_GNN.git. **Nothing pushed** (needs user approval).

## Decisions log
1. Download mode = official per-scenario `.binetflow` + README only (no executables/pcaps). Archive mode implemented as an option.
2. TLS via `truststore` (server chain incomplete); verification never disabled.
3. Infected host = From-Botnet source **and** README-listed infected IP (excludes 7 external P2P peers in S03/S12). Normal workstation = From-Normal source, non-server label, README-listed.
4. Event time = flow end (`StartTime + Dur`), because flow features are only known at flow close.
5. Checkpoints: 120 s grid, eligible host active in the interval; label −1 before reference onset.
6. TGN implemented directly in PyTorch (`ml/models/tgn.py`): memory+GRU, mean message aggregation over simultaneous sub-batches, temporal attention over K recent neighbours, MLP head with causal host features. TBPTT = one checkpoint interval.
7. Thresholds chosen in logit space on validation only (upper: above every validation normal host's max and 99.9% of normal checkpoints; lower: 98% quantile of normal checkpoints). Temperature scaling fitted on validation for reported probabilities/ECE only.
8. Non-temporal MLP = per-flow classifier, host score = max flow logit in the interval (documented aggregation).

## Milestones
- [x] M1 Dataset — all 13 scenarios downloaded & verified (`data/manifests/dataset_manifest.json`), profiled. 19,976,700 records; 444,699 From-Botnet flows; 6,021 C&C-labelled; 35 infected / 38 normal workstations (README-verified). Tag `dataset-ready`.
- [x] M2 Preprocessing — 19,975,082 events retained (1,618 non-IPv4 removed, 0 duplicates), 9,932 checkpoints, 26 causal host features in registry. Tag `preprocessing-ready`.
- [x] M3 Baselines RF + flow-MLP implemented and run on Config A.
- [x] M4 TGN implemented, smoke-tested, full Config A trained (early stop epoch 3 by val AP; ~13 s/epoch on GPU).
- [ ] M5 Running: Config B + 6 LOFO folds for rf, tgn, mlp_flow (`artifacts/experiments_main.log`). GraphSAGE static / snapshot+LSTM implemented (`scripts/train_graph_baselines.py`), static smoke-tested; full runs pending. Ablations pending (`--set use_time_encoding=false`, `use_memory=false`, `use_edge_features=false`, `drop_feature_groups=[beacon]`, `neighbours=5/30`, `loss=focal`, `use_host_features=false`).
- [ ] M6 Investigation module
- [ ] M7 FastAPI backend
- [ ] M8 React frontend
- [ ] M9 Integration, Playwright tests, offline demo, docs

## Results so far (genuine; full tables in artifacts/runs/*/evaluation.json)
Config A test (20 infected / 21 normal hosts), Malicious tier:
| Model | Detected | FP hosts | Host AP | Ckpt F1 | Ckpt AP |
|---|---|---|---|---|---|
| Random Forest | 9/20 | 2/21 | 0.884 | 0.499 | 0.846 |
| TGN + MLP | 5/20 | 0/21 | 0.849 | 0.412 | 0.786 |
| Flow MLP (non-temporal) | 0/20 | 1/21 | 0.595 | 0.0 | 0.724 |
Observation: Config A trains on only 3 scenarios (12 infected/9 normal hosts); TGN overfits (train AP 0.999). Its upper threshold is strict (0 val FP hosts). LOFO folds train on 7–9 scenarios and RF does much better there (e.g. Neris held-out 12/12, 0/8 FP).

## Blockers
None. Known weakness: small host counts → wide confidence intervals.
