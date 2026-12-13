# C2-TRACE

Behaviour-based detection of malware command-and-control traffic with a temporal graph network, plus an
investigation dashboard. It is trained and evaluated on the public **CTU-13** botnet dataset (NetFlow records only).

> Research prototype. It runs locally, replays **recorded** traffic only, and has no functionality to operate malware,
> contact captured destinations, generate traffic or act on a live network.

## What it does
1. Turns CTU-13 bidirectional flow records into a stream of timestamped host-to-host events. Each event is dated at flow end, when its features become known.
2. Learns host behaviour with a **TGN + MLP**: a GRU memory per host, a time encoding, and attention over recent partners. It is compared against Random Forest, a non-temporal flow MLP, static GraphSAGE, and snapshot GraphSAGE + LSTM.
3. Scores every labelled workstation every 120 s. Two thresholds, chosen on validation captures only, map each score to **Legitimate / Suspicious / Malicious**.
4. **Investigation**: looks back over the stored score history and flows to estimate when the behaviour became elevated. It lists the destinations that were contacted repeatedly and finds related hosts, separating hosts the model itself flagged from hosts that only share a destination. It then builds an incident timeline and an exportable report (HTML, JSON or CSV).

## Quick start (Windows)
```powershell
.\setup.ps1 -Data -Train   # one time: venv, packages, frontend build, dataset download (~2 GB of .binetflow), training
.\run.ps1                  # offline: http://127.0.0.1:8765
```
Linux/macOS: `./setup.sh --data --train` then `./run.sh`. Add `-Cpu` / `--cpu` to install CPU-only PyTorch.
`run.*` never downloads anything or trains models. It refuses to start if prepared files are missing.

## Pages
| Page | Purpose |
|---|---|
| Overview | Communication graph of a scenario with risk tiers, timeline scrubber, headline held-out metrics |
| Live Demo | "Find the infected machine": pick a recorded case, replay it, compare models, reveal labels, investigate |
| How It Works | Records, then graph, then temporal memory, then detection and investigation, illustrated with real records |
| Traffic Explorer | Host directory, graph, inspector, flow table, investigation drawer |
| Model | Architecture, training curves, efficiency, calibration and risk-tier analysis |
| Results | Host- and checkpoint-level metrics, PR/ROC curves, detection delays, LOFO, ablations, CSV export |
| Research | Motivation, literature, contribution, research questions, limitations |

Every number in the app is read from generated files (`artifacts/metrics/results.json`, `data/manifests/*`).
Components that have not been run show "not evaluated".

## Evaluation protocol (short)
- **Config A**: train S01, S06, S09; validation S02, S08; test S03–S05, S10–S13. **Config B** reverses the roles.
- **LOFO**: six folds, each holding out one malware family entirely. S07 (Sogou) is an auxiliary stress test that is never used for selection.
- Host-level metrics are the primary result. A host is detected if any eligible checkpoint reaches Malicious. Checkpoint-level metrics are reported separately. PR-AUC means average precision. The reference onset is the first labelled malicious flow, not the infection time.

See `docs/MODEL.md`, `docs/INVESTIGATION.md`, `docs/DATA.md`, `DESIGN.md`, `docs/DEMO_GUIDE.md` and `PROJECT_STATUS.md`.

## Tests
```powershell
.\.venv\Scripts\python.exe -X utf8 -m pytest -q tests          # extraction safety, splits, metrics, causality, API
cd frontend; npx playwright test                               # 4 viewports; needs the app running
```

## Data and licence
CTU-13 by the Stratosphere Laboratory, Czech Technical University in Prague (García et al., *Computers & Security* 45, 2014), CC BY.
Only `.binetflow` files and README text are downloaded. Host addresses are shown as scenario-scoped pseudonyms (`S11-h001025`).
