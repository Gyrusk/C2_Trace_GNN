# Models

All models score the same eligible hosts (infected hosts and normal workstations) at the same 120 s checkpoints.
They are compared under the same splits and the same validation-only threshold rule.

## TGN + MLP (proposed) — `ml/models/tgn.py`, `scripts/train_tgn.py`
- **Events**: one per flow, dated at `avail_ts = StartTime + Dur`. Edge features come from `ml/features/flow_features.py`: 7 numeric features standardised on train only, protocol and direction one-hots, 4 port categories, and a top-16 TCP state vocabulary.
- **Memory**: a 100-d vector per node, reset at the start of each capture. Each event produces messages for both endpoints, `[s_self, s_other, edge, φ(Δt)]`. Messages that arrive at the same moment are mean-aggregated, then a `GRUCell` updates the memory.
- **Time encoding**: `φ(Δt) = cos(ω·log(1+Δt) + b)`, 32-d, learned.
- **Embedding**: attention from the host's memory over its K=15 most recent neighbours. Each neighbour's input is its memory, the edge features and φ(time since contact).
- **Head**: an MLP over the embedding concatenated with the 26 causal host features (`ml/features/host_features.py`), giving one logit.
- **Training**: chronological replay. Loss is weighted BCE on labelled checkpoints (focal loss as an ablation), Adam at lr 1e-3. Truncated BPTT runs over one checkpoint interval, with memory detached after each window. Early stopping uses validation checkpoint PR-AUC (patience 3). The resumable state is in `last.pt`; the deployable bundle is `model_bundle.pt`.
- **Leakage controls**: featuriser and host scaler are fitted on training scenarios only. Features at time t use only events with `avail_ts ≤ t`; this is tested in `tests/test_features_causal.py`. Validation is never used for training, and S07 is never used for selection.

## Baselines
| Model | Input | Script |
|---|---|---|
| Random Forest | 26 host features per checkpoint, 300 trees, balanced | `scripts/train_baselines.py --model rf` |
| Non-temporal MLP | single flows; host score = max flow logit in (t−120 s, t] | `--model mlp_flow` |
| Static GraphSAGE | 2-hop snapshot graph of the checkpoint window, 2 SAGEConv layers + host features | `scripts/train_graph_baselines.py --model sage_static` |
| Snapshot GraphSAGE + LSTM | the same snapshots, LSTM over the host's last 8 embeddings | `--model sage_lstm` |

## Calibration and tiers — `ml/evaluation/metrics.py`
Thresholds are chosen in logit space on validation captures:
- **Upper (Malicious)**: just above max(highest score of any validation normal host, 99.9% quantile of validation normal checkpoints).
- **Lower (Suspicious)**: 98% quantile of validation normal checkpoints.

Temperature scaling (LBFGS on validation) is used only for reported probabilities and ECE. It is monotonic, so it never changes tiers.

## Ablations — `scripts/run_ablations.py` (Config A)
The variants are `no_time`, `no_edge`, `no_memory`, `no_beacon` (drops the beacon feature group), `no_hostfeat`, `k5`, `k30` and `focal`.
The Results page shows each one, or "Not evaluated" if it has not been run.

## Where the numbers live
- Each run: `artifacts/runs/<model>/<split>/<tag>/{evaluation.json, predictions.parquet, meta.json}`.
- Compiled: `artifacts/metrics/results.json` (`scripts/evaluate.py`).
- Held-out app predictions: `artifacts/predictions/heldout_<model>.parquet` (`scripts/prepare_demo.py`).
