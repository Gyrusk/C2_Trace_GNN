"""Compile every finished run into artifacts/metrics/results.json (what the website shows).

Nothing is invented: a model/split/ablation without an evaluation.json is reported as
"not evaluated". LOFO mean/std are computed only over folds that exist, for metrics defined on
every fold (host detection rate, normal FPR, checkpoint AP).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.data.splits import all_split_names  # noqa: E402
from ml.training.common import ART  # noqa: E402

MODELS = {"tgn": "TGN + MLP (proposed)", "sage_lstm": "Snapshot GraphSAGE + LSTM", "sage_static": "Static GraphSAGE",
          "rf": "Random Forest", "mlp_flow": "Non-temporal MLP (per flow)"}
ABLATIONS = {
    "no_time": "TGN without time encoding", "no_edge": "TGN without edge features",
    "no_memory": "TGN without node memory", "no_beacon": "TGN without beacon-timing features",
    "no_hostfeat": "TGN without host features (graph only)", "k5": "TGN with 5 temporal neighbours",
    "k30": "TGN with 30 temporal neighbours", "focal": "TGN with focal loss",
}


def slim(ev: dict, part: str) -> dict | None:
    p = ev.get(part)
    if not p:
        return None
    h, c = p["host"], p["checkpoint"]
    return {"host": {k: h[k] for k in ["tp", "fp", "fn", "tn", "precision", "recall", "f1", "fpr", "pr_auc_ap", "roc_auc",
                                       "detected", "false_positive_hosts", "detection_rate_ci95", "normal_fpr_ci95",
                                       "positives", "negatives"]},
            "timing": h["timing"],
            "checkpoint": {"malicious": c["malicious"], "suspicious_or_above": c["suspicious_or_above"]},
            "tiers": p["calibration"]["tier_checkpoints"], "tiers_by_label": p["calibration"]["tier_checkpoints_by_label"],
            "hosts_entering": p["calibration"]["hosts_entering"], "ece": p["calibration"]["ece_temperature_scaled"]}


def load(model, split, tag="main"):
    d = ART / "runs" / model / split.replace(":", "_").replace("/", "-") / tag
    if not (d / "evaluation.json").exists():
        return None, None
    return json.load(open(d / "evaluation.json")), json.load(open(d / "meta.json"))


def efficiency(meta: dict) -> dict:
    i = meta.get("info", {})
    return {"train_seconds": meta.get("train_seconds", i.get("train_seconds")),
            "test_infer_seconds": meta.get("test_replay_seconds", meta.get("test_infer_seconds", i.get("infer_seconds"))),
            "parameters": meta.get("parameters"), "peak_rss_mb": meta.get("peak_rss_mb", i.get("peak_rss_mb")),
            "cuda_peak_mb": meta.get("cuda_peak_mb", i.get("cuda_peak_mb")), "bundle_bytes": meta.get("bundle_bytes"),
            "device": meta.get("device"), "hardware": meta.get("hardware")}


def main():
    res = {"models": MODELS, "splits": {}, "lofo": {}, "ablations": {}, "curves": {}, "calibration": {}, "training": {},
           "efficiency": {}, "hosts": {}}
    for split in all_split_names():
        res["splits"][split] = {}
        for m in MODELS:
            ev, meta = load(m, split)
            if ev is None:
                res["splits"][split][m] = {"status": "not evaluated"}
                continue
            res["splits"][split][m] = {"status": "ok", "test": slim(ev, "test"), "val": slim(ev, "val"),
                                       "aux": slim(ev, "aux"), "thresholds": ev["thresholds"],
                                       "temperature": ev["temperature"], "split_def": meta["split"]}
            if split == "config_a":
                res["curves"][m] = ev["test"]["curves"]
                res["calibration"][m] = {"thresholds": ev["thresholds"], "temperature": ev["temperature"],
                                         "val": ev["val"]["calibration"], "test": ev["test"]["calibration"]}
                res["training"][m] = meta.get("history") or meta.get("info", {}).get("history")
                res["efficiency"][m] = efficiency(meta)
                res["hosts"][m] = ev["test"]["hosts"]
                if m == "tgn":
                    res["tgn_model"] = {"parameters": meta.get("parameters"), "config": meta.get("config"),
                                        "best_epoch": meta.get("best_epoch"), "device": meta.get("device"),
                                        "train_seconds": meta.get("train_seconds"),
                                        "test_events_per_second": meta.get("test_events_per_second"),
                                        "bundle_bytes": meta.get("bundle_bytes"), "bundle_sha256": meta.get("bundle_sha256")}
    # LOFO summary
    for m in MODELS:
        folds, det, fpr, ap = {}, [], [], []
        for split in all_split_names():
            if not split.startswith("lofo:"):
                continue
            r = res["splits"][split][m]
            fam = split.split(":", 1)[1]
            if r["status"] != "ok":
                folds[fam] = {"status": "not evaluated"}
                continue
            t = r["test"]
            folds[fam] = {"status": "ok", "detected": t["host"]["detected"], "false_positive_hosts": t["host"]["false_positive_hosts"],
                          "detection_rate": t["host"]["recall"], "normal_fpr": t["host"]["fpr"], "host_ap": t["host"]["pr_auc_ap"],
                          "ckpt_ap": t["checkpoint"]["malicious"]["pr_auc_ap"],
                          "median_delay_malicious_s": t["timing"]["delay_malicious_s"]["median"],
                          "test_scenarios": r["split_def"]["test"]}
            det.append(t["host"]["recall"]); fpr.append(t["host"]["fpr"]); ap.append(t["checkpoint"]["malicious"]["pr_auc_ap"])
        agg = lambda v: {"mean": float(np.mean(v)), "std": float(np.std(v, ddof=1)) if len(v) > 1 else None, "folds": len(v)} if v and None not in v else None  # noqa: E731
        res["lofo"][m] = {"folds": folds, "detection_rate": agg(det), "normal_fpr": agg(fpr), "ckpt_ap": agg(ap)}
        # S07 auxiliary stress test (from the Neris fold, never used for selection)
        r = res["splits"].get("lofo:Neris", {}).get(m, {})
        res["lofo"][m]["s07_auxiliary"] = r.get("aux") if r.get("status") == "ok" else None
    for tag, label in ABLATIONS.items():
        ev, meta = load("tgn", "config_a", tag)
        res["ablations"][tag] = {"label": label, "status": "ok" if ev else "not evaluated",
                                 "test": slim(ev, "test") if ev else None,
                                 "efficiency": efficiency(meta) if meta else None,
                                 "config": meta.get("config") if meta else None}
    ev, meta = load("tgn", "config_a")
    res["ablations"]["full"] = {"label": "TGN + MLP (full)", "status": "ok" if ev else "not evaluated",
                                "test": slim(ev, "test") if ev else None, "efficiency": efficiency(meta) if meta else None}
    out = ART / "metrics" / "results.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    json.dump(res, open(out, "w"), indent=1, default=float)
    print("wrote", out)


if __name__ == "__main__":
    main()
