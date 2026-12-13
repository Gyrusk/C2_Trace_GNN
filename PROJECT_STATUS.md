# C2-TRACE — Project status

_Last updated: 2026-12-13 (session 1)_

## How to resume
```powershell
cd W:\MinorProject\c2-trace
.\.venv\Scripts\python.exe -X utf8 scripts\download_dataset.py      # idempotent, resumes .part files
```
Then continue with the first unchecked milestone below.

## Environment (inspected)
- Windows 11, Ryzen 7 7435HS (8C/16T), 23.7 GB RAM, RTX 4060 Laptop 8 GB (driver 621.40), W: 346 GB free.
- Python 3.12.10 venv at `.venv`; Node 24.22 / npm 11.19; git 2.56.
- Git: local repo initialised, remote `origin` = https://github.com/Gyrusk/C2_Trace_GNN.git (empty). **Nothing pushed** (needs user approval).

## Decisions log
1. **Download mode.** Default is per-scenario official flow files (`CTU-Malware-Capture-Botnet-42..54/detailed-bidirectional-flow-labels/*.binetflow`) plus README text, discovered from the server index. Reason: the capture directories (and likely the full archive) contain malware executables and pcaps; spec §7 forbids putting those on disk. `--mode archive` remains implemented with safe extraction.
2. **TLS.** Server chain is incomplete; we use `truststore` (Windows trust store) instead of disabling verification.

## Milestones
- [x] Environment inspected, repo scaffolded, venv created
- [ ] M1 Dataset: download all 13 scenarios (S08 verified; S01–S13 running), manifest, profile, family verification
- [ ] M2 Preprocessing
- [ ] M3 Baselines (RF, MLP)
- [ ] M4 TGN + MLP
- [ ] M5 Calibration, Config A/B, LOFO, S07 stress test, GraphSAGE / GraphSAGE+LSTM, ablations
- [ ] M6 Investigation module
- [ ] M7 FastAPI backend
- [ ] M8 React frontend
- [ ] M9 Integration, tests, offline demo, docs

## Results
None yet. No metrics have been produced.

## Blockers
None.
