"""Synthetic tests for metrics, thresholds and Wilson intervals."""
import sys
from pathlib import Path

import numpy as np
import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.evaluation.metrics import binary_report, host_table, select_thresholds, tier, wilson  # noqa: E402


def test_binary_report_counts():
    y = np.array([1, 1, 0, 0]); p = np.array([1, 0, 1, 0]); s = np.array([2., -1, 1, -2])
    r = binary_report(y, s, p)
    assert (r["tp"], r["fn"], r["fp"], r["tn"]) == (1, 1, 1, 1)
    assert r["precision"] == 0.5 and r["recall"] == 0.5 and r["fpr"] == 0.5


def test_wilson_bounds():
    lo, hi = wilson(15, 15)
    assert 0.78 < lo < 0.8 and hi == 1.0
    assert wilson(0, 0) is None


def test_thresholds_from_val_only_and_tiers():
    val = pl.DataFrame({"pseudonym": ["a"] * 100 + ["b"] * 10, "y": [0] * 100 + [1] * 10,
                        "logit": list(np.linspace(-5, 1, 100)) + [5.0] * 10})
    th = select_thresholds(val, {"max_val_fp_hosts": 0, "upper_ckpt_fpr": 0.001, "lower_ckpt_fpr": 0.02})
    assert th["upper_logit"] > 1.0  # above every validation normal logit
    assert th["lower_logit"] <= th["upper_logit"]
    t = tier(np.array([-10, th["lower_logit"], 10]), th)
    assert list(t) == [0, 1, 2]


def test_host_table_paired_delays():
    df = pl.DataFrame({"scenario_id": "S", "node_id": 1, "pseudonym": "h", "role": "infected",
                       "t": [10., 20., 30.], "y": [1, 1, 1], "logit": [0.5, 1.5, 3.0], "onset_ts": 5.0})
    ht = host_table(df, {"upper_logit": 2.0, "lower_logit": 1.0}).to_dicts()[0]
    assert ht["delay_suspicious_s"] == 15 and ht["delay_malicious_s"] == 25 and ht["warning_to_detection_s"] == 10
