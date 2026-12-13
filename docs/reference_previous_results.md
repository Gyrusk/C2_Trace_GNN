# Reference only — results reported by a previous, separate implementation

These figures were supplied by the user from another implementation of this project (spec §18).
They are **not** results of C2-TRACE, are **not** verified, and must never be shown in the application
or used to tune data, labels, thresholds or splits.

| Metric | Previously reported |
|---|---:|
| Retained events | 19,904,888 |
| Botnet flows | 444,699 |
| Config A test hosts (infected/normal) | 27 (15/12) |
| Checkpoints | 13,387 |
| Host detection | 15/15 |
| Host false positives | 2/12 |
| Host precision / F1 / ROC-AUC / PR-AUC | 0.8824 / 0.9375 / 0.9500 / 0.9299 |
| Checkpoint P / R / F1 / PR-AUC / ROC-AUC | 0.9997 / 0.9378 / 0.9678 / 0.9971 / 0.9958 |
| Median Suspicious / Malicious delay (s) | 584.88 / 9,066.21 |
| Non-temporal MLP checkpoint F1 / host detection | 0.2576 / 0.80 |

Known issues with those results: collapsed Suspicious band (thresholds ≈ 0.999998), wrong family grouping in LOFO,
2 test false positives despite 0 validation false positives, small host samples, correlated checkpoints,
slow median Malicious detection, weak baselines.
