# Data acquisition, preprocessing and labelling

All numbers referenced here are generated into `data/manifests/*.json` by the scripts; this document
describes the rules, not the counts.

## Acquisition (`scripts/download_dataset.py`)
- Source: official CTU Malware Capture Facility, `https://mcfp.felk.cvut.cz/publicDatasets/CTU-Malware-Capture-Botnet-{42..54}/detailed-bidirectional-flow-labels/`.
  The `.binetflow` filename in each directory is discovered from the server index.
- Only the labelled `.binetflow` and the capture `README.md/.html` are downloaded. Malware
  executables (`*.exe.zip`), pcaps and the full tarball are never fetched in the default mode.
- Resumable (`Range`), `.part` temp files, 8 retries with back-off, connect/read timeouts, size check
  against `Content-Length`, SHA-256 recorded in `data/manifests/downloads.json`.
- `--mode archive` downloads `CTU-13-Dataset.tar.bz2`, verifies the bzip2 stream end-to-end and
  `extract_dataset.py` extracts only flow/README members with traversal, link and executable checks.
- Licence: CC BY 2.0 — Garcia, S. et al., Stratosphere Lab / CTU Prague.

## Scenario ↔ family (verified against each capture README "Probable Name")
| Scenario | Capture | Family | Note |
|---|---|---|---|
| S01, S02, S09 | 42, 43, 50 | Neris | |
| S03, S04, S10, S11 | 44, 45, 51, 52 | Rbot | |
| S05, S13 | 46, 54 | Virut | |
| S06 | 47 | DonBot/Menti | CTU-13 table says Menti; capture README says DonBot. Both kept. |
| S07 | 48 | Sogou | auxiliary stress test only |
| S08 | 49 | Murlo | |
| S12 | 53 | NSIS.ay | |

## Preprocessing (`scripts/preprocess_dataset.py`)
1. Removal rules (counts in `preprocess_report.json`): unparsable time; unparsable numeric fields;
   non-IPv4 source/destination (ARP flows carry MAC addresses); exact duplicates (all 15 fields).
   Broadcast/multicast IPv4 is kept.
2. **Availability time** `avail_ts = StartTime + Dur`. Argus bidirectional flows report duration,
   bytes and packets only when the flow is closed, so every event (and every alert that depends on
   it) is dated at flow end. Timestamps are capture-local wall clock treated as naive.
3. Order: `(avail_ts, start_ts, original row)`; `event_id` is the rank — deterministic ties.
4. Scenario-scoped node ids by first appearance; the same IP in two scenarios is two nodes.
   Pseudonyms `Sxx-hNNNNNN` are what the API/UI show; raw IPs stay in `data/processed/nodes`.

## Labels (kept as separate concepts)
| Concept | Definition |
|---|---|
| Original flow label | verbatim `Label` (without `flow=`) in `orig_label` |
| label_group | `botnet_from`, `botnet_to`, `normal_from`, `normal_to`, `background` (README: only *From-Botnet* is malicious; *To-* flows are not malicious per se) |
| C&C label | `is_cc` = From-Botnet label containing a `CC` token. Botnet ≠ C&C. |
| Binary flow label | `y_flow = 1` iff `botnet_from` |
| Host infection status | **infected** = source of From-Botnet flows **and** listed as infected in the capture README. Other From-Botnet sources (external P2P peers in S03/S12) → `botnet_peer_external`, not evaluated. **normal_ws** = source of From-Normal flows, label not a server (web/DNS/Matlab), and listed in the README normal hosts. Background hosts are **never** assumed clean. |
| Active-infection interval | from the host's first From-Botnet flow `avail_ts` (*reference onset*) to capture end. The onset is the first **observed** malicious flow, not the infection time. |
| Checkpoint label | infected & t ≥ onset → 1; normal_ws → 0; infected & t < onset → −1 (excluded from training and metrics). |
| Model prediction / risk tier | logit → tier by validation thresholds (Legitimate / Suspicious / Malicious) |

## Checkpoints and host features (`scripts/build_checkpoints.py`)
Grid every 120 s from the scenario start; a checkpoint exists for an eligible host when it has ≥ 1
event (either direction) with `avail_ts` in `(t−120, t]`. Features use only events with
`avail_ts ≤ t` (strictly causal). Definitions: `artifacts/metrics/feature_registry.json`;
group `beacon` is removed in the beacon-timing ablation.

## Splits (`configs/splits.yaml`, checked by `ml/data/splits.py` + `tests/test_splits.py`)
Config A/B are scenario splits. Config A happens to keep Rbot, Virut and NSIS.ay entirely in test
(train families: Neris, DonBot/Menti, Murlo; val: Neris, Murlo), but it is reported as a scenario
split, not as the unseen-family evaluation. LOFO folds hold out complete families from train, val
and calibration. S07 is never used for training, validation or calibration.
