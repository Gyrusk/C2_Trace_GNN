# C2-TRACE requirements (condensed from the user's full spec, 2026-12-13)

Section numbers match the original spec. Keep this file in sync if the user changes requirements.

**Title:** Behaviour-Based Detection of Malware Command-and-Control Traffic Using Graph Neural Networks. **App:** C2-TRACE.
**Story:** Observe traffic → learn temporal host behaviour → detect suspicious communication → investigate → present evidence.
**Tagline:** "Malware often has to phone home. We study the pattern of the communication, not just its contents."

## A. Research (§2–4)
- Base paper: N. Sun, L. Chen, G. Han, "HADGA: Hierarchical Attention-Based Dynamic GNN Algorithm for IoT Botnet Detection," IEEE IoT J., vol. 12, no. 16, pp. 33520–33532, 2025, doi:10.1109/JIOT.2025.3576710. Inspired-by only; no claimed exact comparison.
- Method foundation: Rossi et al., Temporal Graph Networks, arXiv:2006.10637 (not IEEE).
- Old architecture: snapshots → GraphSAGE → LSTM → MLP (now a baseline). New: events → TGN → MLP → threat tiers → investigation.
- Contribution = integration + evaluation (continuous-time host detection, investigation-oriented risk, trace-back, related hosts, incident reconstruction, held-out-family evaluation). Nothing claimed as globally novel.

## B. Architecture (§5)
Events → TGN (memory, time encoding, temporal neighbours) → host embeddings → MLP → scores → validation calibration → Legitimate/Suspicious/Malicious → storage → investigation → FastAPI → React.
Baselines: Random Forest, non-temporal MLP, static GraphSAGE, snapshot GraphSAGE+LSTM, proposed TGN+MLP; comparable splits/metrics.

## C. Data (§6–12)
- Official source only (mcfp.felk.cvut.cz). Robust downloader (exists check, disk check, progress, resume, .part, retries, integrity, checksum manifest). Safe extraction; never extract/download executables or pcaps.
- data/{downloads,raw/S01..S13,processed,manifests,demo}. Manifest: origin, file, scenario, size, sha256, rows, status.
- Profile (JSON+CSV, read by the website): totals, retained/removed + reasons, durations, unique hosts, label & protocol distributions, infected/normal workstation counts, C&C flow counts, malformed values. Never hardcode counts.
- Families: Neris S01,S02,S09; Rbot S03,S04,S10,S11; Virut S05,S13; DonBot/Menti S06 (keep naming note); Murlo S08; NSIS.ay S12; Sogou S07 auxiliary (excluded from LOFO & model selection). Never split a family across folds.
- Preprocessing: chunked/Polars, timestamps, scenario-scoped host ids, validation, normalisation, deterministic ordering, duplicate policy, documented filters, partitioned Parquet. Event = event_id, scenario_id, timestamp, src/dst node ids, numeric & categorical feats, original label, evaluation label. No shortcut features (ids, scenario, labels). Completed-flow features ⇒ availability time = flow end.
- Features: flow (dur, pkts, bytes, src/dst bytes, bytes/pkt, dir, proto, port category, state); historical host (prior connections, distinct dsts, recent in/out counts, bytes/pkts, frequency, time since last, destination diversity, repeated contacts); temporal (inter-arrival, mean/var intervals, repeated-contact stats, frequency change). Strictly causal; scalers fit on train only; feature registry; ablation without beacon-timing features.
- Labels kept separate: original flow label, binary flow label, host infection status, active-infection interval, prediction, risk tier. Background ≠ normal. C&C labels preserved separately; botnet ≠ C&C. Onset = first observed malicious flow, not infection time. Document all transformations.

## D. ML (§13–16)
- Real TGN (PyG or verified PyTorch): scenario-scoped memory (reset between scenarios), time encoding, messages, aggregation, memory update, temporal neighbour sampling, embeddings, MLP head (binary logit, BCEWithLogits or focal). No 3-class softmax. Defaults: mem/emb 64–128, time 16–32, neighbours 10–20, hidden 64, lr 1e-3, dropout, early stopping. TBPTT / detach. Consistent tie handling; no within-timestamp future info.
- Baselines: RF, non-temporal MLP, static GraphSAGE, snapshot GraphSAGE+LSTM. Aligned targets; explain flow→host aggregation. Unfinished ⇒ "unavailable".
- Splits: Config A test S03,S04,S05,S10,S11,S12,S13, pool S01,S02,S06,S08,S09; Config B reversed; LOFO 6 folds (Neris, Rbot, Virut, DonBot/Menti, Murlo, NSIS.ay). Scenario-separated validation inside pool. S07 isolated. Seeds + assignments in configs; automatic leakage checks.
- Calibration: save logits; thresholds in logit space; temperature scaling on validation; ECE/reliability; upper threshold from validation FP budget; lower from early-warning/false-alert trade-off; warning band must contain real observations; report honestly if infeasible. Reports: thresholds, band width, distributions, per-tier checkpoint & host counts, val/test FPs, per-host trajectories.

## E. Evaluation (§17–19)
- Checkpoint level: P, R, F1, PR-AUC (state AP vs trapezoid), ROC-AUC, FPR, confusion, prevalence; note correlation.
- Host level (primary): host Malicious if any eligible checkpoint ≥ upper. Detection rate, P, R, F1, normal-host FPR, PR-AUC, ROC-AUC, confusion, Wilson CIs, counts like "15/15".
- Timing: reference onset, first Suspicious, first Malicious, delays (median/min/max, undetected hosts), paired per-host warning→detection intervals.
- Previous-implementation numbers (§18) are reference only — store in docs/reference_previous_results.md, never use in UI. Known issues to address: collapsed suspicious band, wrong LOFO grouping, test FPs despite 0 val FPs, small samples, correlated checkpoints, slow detection, weak baselines.
- Ablations: no time encoding, no edge feats, no memory, no beacon-timing feats, neighbour count, BCE vs focal, static vs temporal, snapshot vs continuous. Metrics incl. train/infer time, peak memory. Unrun ⇒ "Not evaluated".

## F. Investigation (§20)
Incident: id, scenario, host, detection time, score, tier, first contact with relevant destination, estimated onset (from score look-back algorithm, not ground truth), relevant destinations, related hosts (flagged vs shared-destination vs labelled — distinguish), repeated counts, timing stats, history, timeline (first connection, repeated comms, score increase, thresholds crossed, related host, investigation opened), summary. No patient zero / exfil claims. Export JSON, CSV, print HTML, PDF if practical.

## G. Stack (§21–24)
Frontend: React + Vite + TS, D3, Sigma.js+Graphology (WebGL), React Router, TanStack Query, CSS variables, Lucide (sparingly). Backend: FastAPI, Pydantic, Uvicorn, PyTorch, sklearn, Polars/Pandas, PyArrow, DuckDB, SQLite. Parquet, versioned checkpoints, JSON summaries. Fully local.
Endpoints: /api/status, /api/dataset/summary, /api/scenarios, /api/families, /api/models, /api/graph, /api/hosts, /api/hosts/{id}, /api/hosts/{id}/timeline, /api/hosts/{id}/neighbours, /api/demo/cases, POST /api/demo/run, /api/results, /api/results/lofo, /api/results/curves, /api/results/ablations, /api/results/calibration, /api/training/history, /api/incidents, POST /api/incidents/investigate, /api/incidents/{id}/report. Validation, limits, pagination, structured errors, model versions, localhost bind, no path/command exposure.
Inference modes: recorded replay (cached genuine predictions) and fresh inference with correctly reconstructed memory (replay earlier events). Cache keys: model version, dataset version, scenario, time range, preprocessing config. Readiness states: starting, loading dataset, loading model, preparing cache, ready, error.

## H–J. UI (§25–35)
> **Superseded at the user's request (2026-12-14):** the palette, fonts and 7-page layout below were replaced by the v3 design in `DESIGN.md` (5 tabs, one baby-blue accent). The content requirements still hold: real data, denominators, no personal names, ground truth behind a toggle.

Editorial, minimal, light. No neon/dark/glass/gradients/emoji/fake terminals/marketing hero. Palette: background #F5F5F1, surface #FFF, surface-muted #EBEEEA, text #202723, text-secondary #59635D, border #D9DFD9, accent #2C675D (TGN + controls), accent-muted #E2EDE8, warning #B77928/#FFF3DD, danger #B3423E/#FBE8E5, normal #87968C, graph-edge #BAC4BC. IBM Plex Sans + Plex Mono, bundled locally. Title 30–34px, section 18–22, body 14–15, captions 12–13. 8px grid, 1px borders, radius 4–8. Target 1366×768.
Nav: C2-TRACE | Overview, Live Demo, How It Works, Traffic Explorer, Model, Results, Research | readiness, scenario. No personal names.
Pages: Overview (graph 65–75% area, left column w/ 4 real stats, start demo, attribution, timeline below; zoom/pan/reset/pause/select/scenario/scrubber; ground-truth toggle separate). Live Demo "Find the infected machine" (select case / random valid case, behaviour filters evidence-based or disabled, observation settings from server, run detection with 5 stages, reveal TP/missed/FA, model comparison table, session tally, Investigate host). How It Works (4 steps with real data widgets). Traffic Explorer (host directory, graph, inspector, evidence, flow table, incident drawer w/ export). Model (SVG architecture, real model info, real training curves, GraphSAGE+LSTM vs TGN, calibration plots). Results (glance w/ denominators, confusion host/checkpoint, model comparison, D3 ROC/PR, timing dot plot, LOFO table + S07 separate, efficiency, ablations, detailed tables + CSV). Research (motivation, literature, contribution flow, research questions linked to evidence, limitations, attribution/licence).
Graph: WebGL, 30–150 hosts, cached layouts, renderer animation loop, reduced motion, measured fps, keyboard alternatives.

## K–N. Ops (§36–45)
setup.ps1/sh (resumable: env, deps, download, extract, preprocess, train, evaluate, build, demo prep, verify); run.ps1/sh (offline: check artifacts, start backend serving built frontend, wait ready, open browser). Presenter safety (random valid case, resets, pause, cached replay <2 s benchmarked, restore last demo). Anonymise IPs per scenario (stable, collision-free). No offensive functionality.
Tests: backend/ML (§39 list incl. replay==evaluation test) and Playwright at 1366×768, 1600×900, 1920×1080, 390×844 with screenshots inspected.
Docs: README, DESIGN.md, PROJECT_STATUS.md (keep updated), examiner demo guide, resume commands. Git tags: dataset-ready, preprocessing-ready, baseline-ready, tgn-ready, evaluation-ready, backend-ready, frontend-ready, demo-ready. No push without approval.
