"""Evaluation framework shared by every model (spec §16-17).

Input: a predictions table with columns
    scenario_id, node_id, pseudonym, role, t, y (1/0/-1), logit, partition (val|test|aux)
Calibration is fitted on partition == "val" only; metrics are computed on "test" (and "aux").

PR-AUC is reported as **average precision** (sklearn.average_precision_score), not a
trapezoidal area. Thresholds are selected in **logit space** (no probability saturation).
"""
from __future__ import annotations

import math

import numpy as np
import polars as pl
import torch
from sklearn.metrics import average_precision_score, roc_auc_score, roc_curve, precision_recall_curve


# ---------------------------------------------------------------- calibration
def fit_temperature(logits: np.ndarray, y: np.ndarray) -> float:
    """Temperature scaling on validation logits (monotonic: does not change rankings)."""
    if len(np.unique(y)) < 2:
        return 1.0
    z = torch.tensor(logits, dtype=torch.float64)
    t = torch.tensor(y, dtype=torch.float64)
    log_T = torch.zeros(1, dtype=torch.float64, requires_grad=True)
    opt = torch.optim.LBFGS([log_T], lr=0.1, max_iter=200)

    def closure():
        opt.zero_grad()
        loss = torch.nn.functional.binary_cross_entropy_with_logits(z / log_T.exp(), t)
        loss.backward()
        return loss

    opt.step(closure)
    return float(log_T.exp().item())


def ece(prob: np.ndarray, y: np.ndarray, bins: int = 10) -> tuple[float, list[dict]]:
    edges = np.linspace(0, 1, bins + 1)
    out, total = [], 0.0
    for i in range(bins):
        m = (prob >= edges[i]) & (prob < edges[i + 1] if i < bins - 1 else prob <= 1)
        if m.sum() == 0:
            out.append({"bin": i, "lo": edges[i], "hi": edges[i + 1], "n": 0, "conf": None, "acc": None})
            continue
        conf, acc = float(prob[m].mean()), float(y[m].mean())
        total += m.sum() / len(prob) * abs(conf - acc)
        out.append({"bin": i, "lo": edges[i], "hi": edges[i + 1], "n": int(m.sum()), "conf": conf, "acc": acc})
    return float(total), out


def select_thresholds(val: pl.DataFrame, cfg: dict) -> dict:
    """Upper (Malicious) and lower (Suspicious) thresholds in logit space from validation only."""
    v = val.filter(pl.col("y") >= 0)
    neg = v.filter(pl.col("y") == 0)
    neg_logit = np.sort(neg["logit"].to_numpy())
    # host-level FP budget: an upper threshold above the k-th largest per-host max normal logit
    host_max = np.sort(neg.group_by("pseudonym").agg(pl.col("logit").max())["logit"].to_numpy())[::-1]
    k = int(cfg.get("max_val_fp_hosts", 0))
    host_bound = host_max[k] if k < len(host_max) else -np.inf
    ck_bound = np.quantile(neg_logit, 1 - cfg.get("upper_ckpt_fpr", 0.001)) if len(neg_logit) else -np.inf
    upper = float(np.nextafter(max(host_bound, ck_bound), np.inf))
    lower = float(np.quantile(neg_logit, 1 - cfg.get("lower_ckpt_fpr", 0.02))) if len(neg_logit) else upper
    lower = min(lower, upper)
    return {"upper_logit": upper, "lower_logit": lower,
            "rule": {"upper": f"> max(per-host max normal logit #{k}, {1-cfg.get('upper_ckpt_fpr',0.001):.4f} quantile of normal checkpoints) on validation",
                     "lower": f"{1-cfg.get('lower_ckpt_fpr',0.02):.3f} quantile of validation normal-checkpoint logits"}}


def tier(logit: np.ndarray, th: dict) -> np.ndarray:
    return np.where(logit >= th["upper_logit"], 2, np.where(logit >= th["lower_logit"], 1, 0))


# ---------------------------------------------------------------- metrics
def wilson(k: int, n: int, z: float = 1.96) -> list[float] | None:
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [max(0.0, c - h), min(1.0, c + h)]


def _safe(fn, *a):
    try:
        return float(fn(*a))
    except ValueError:
        return None


def binary_report(y: np.ndarray, score: np.ndarray, pred: np.ndarray) -> dict:
    tp = int(((pred == 1) & (y == 1)).sum()); fp = int(((pred == 1) & (y == 0)).sum())
    fn = int(((pred == 0) & (y == 1)).sum()); tn = int(((pred == 0) & (y == 0)).sum())
    prec = tp / (tp + fp) if tp + fp else None
    rec = tp / (tp + fn) if tp + fn else None
    f1 = 2 * prec * rec / (prec + rec) if prec and rec else (0.0 if prec is not None and rec is not None else None)
    return {"n": int(len(y)), "positives": int((y == 1).sum()), "negatives": int((y == 0).sum()),
            "prevalence": float((y == 1).mean()) if len(y) else None,
            "tp": tp, "fp": fp, "fn": fn, "tn": tn, "precision": prec, "recall": rec, "f1": f1,
            "fpr": fp / (fp + tn) if fp + tn else None,
            "pr_auc_ap": _safe(average_precision_score, y, score), "roc_auc": _safe(roc_auc_score, y, score)}


def checkpoint_metrics(df: pl.DataFrame, th: dict) -> dict:
    d = df.filter(pl.col("y") >= 0)
    y, z = d["y"].to_numpy(), d["logit"].to_numpy()
    return {"malicious": binary_report(y, z, (z >= th["upper_logit"]).astype(int)),
            "suspicious_or_above": binary_report(y, z, (z >= th["lower_logit"]).astype(int))}


def host_table(df: pl.DataFrame, th: dict) -> pl.DataFrame:
    """One row per host: max logit over eligible checkpoints + timing (paired per host)."""
    d = df.filter(pl.col("y") >= 0)
    rows = []
    for (sid, nid), g in d.group_by(["scenario_id", "node_id"], maintain_order=True):
        g = g.sort("t")
        z, t = g["logit"].to_numpy(), g["t"].to_numpy()
        infected = g["role"][0] == "infected"
        onset = float(g["onset_ts"][0]) if infected else None
        sus = np.nonzero(z >= th["lower_logit"])[0]
        mal = np.nonzero(z >= th["upper_logit"])[0]
        first_s = float(t[sus[0]]) if sus.size else None
        first_m = float(t[mal[0]]) if mal.size else None
        rows.append({
            "scenario_id": sid, "node_id": int(nid), "pseudonym": g["pseudonym"][0], "role": g["role"][0],
            "y_host": int(infected), "max_logit": float(z.max()), "n_checkpoints": len(z),
            "pred_malicious": int(mal.size > 0), "ever_suspicious": int(sus.size > 0),
            "onset_ts": onset, "first_suspicious_ts": first_s, "first_malicious_ts": first_m,
            "delay_suspicious_s": (first_s - onset) if (infected and first_s is not None) else None,
            "delay_malicious_s": (first_m - onset) if (infected and first_m is not None) else None,
            "warning_to_detection_s": (first_m - first_s) if (first_s is not None and first_m is not None) else None,
        })
    return pl.DataFrame(rows)


def _dist(vals: list) -> dict:
    v = [x for x in vals if x is not None]
    if not v:
        return {"n": 0, "median": None, "min": None, "max": None}
    return {"n": len(v), "median": float(np.median(v)), "min": float(np.min(v)), "max": float(np.max(v))}


def host_metrics(ht: pl.DataFrame) -> dict:
    y, s, p = ht["y_host"].to_numpy(), ht["max_logit"].to_numpy(), ht["pred_malicious"].to_numpy()
    rep = binary_report(y, s, p)
    inf, nor = ht.filter(pl.col("y_host") == 1), ht.filter(pl.col("y_host") == 0)
    rep["detected"] = f"{rep['tp']}/{inf.height}"
    rep["false_positive_hosts"] = f"{rep['fp']}/{nor.height}"
    rep["detection_rate_ci95"] = wilson(rep["tp"], inf.height)
    rep["normal_fpr_ci95"] = wilson(rep["fp"], nor.height)
    rep["timing"] = {
        "delay_suspicious_s": _dist(inf["delay_suspicious_s"].to_list()),
        "delay_malicious_s": _dist(inf["delay_malicious_s"].to_list()),
        "warning_to_detection_s": _dist(inf["warning_to_detection_s"].to_list()),
        "never_suspicious": int((inf["ever_suspicious"] == 0).sum()),
        "never_malicious": int((inf["pred_malicious"] == 0).sum()),
    }
    return rep


def curves(df: pl.DataFrame, max_points: int = 200) -> dict:
    d = df.filter(pl.col("y") >= 0)
    y, z = d["y"].to_numpy(), d["logit"].to_numpy()
    if len(np.unique(y)) < 2:
        return {}
    fpr, tpr, thr = roc_curve(y, z)
    pr, rc, pthr = precision_recall_curve(y, z)
    def thin(*arrs):
        n = len(arrs[0]); idx = np.unique(np.linspace(0, n - 1, min(n, max_points)).astype(int))
        return [np.asarray(a)[idx].tolist() for a in arrs]
    f, t_, th = thin(fpr, tpr, np.clip(thr, -1e6, 1e6))
    p_, r_, pth = thin(pr[:-1], rc[:-1], pthr)
    return {"roc": {"fpr": f, "tpr": t_, "threshold": th}, "pr": {"precision": p_, "recall": r_, "threshold": pth}}


def evaluate_predictions(pred: pl.DataFrame, cal_cfg: dict) -> dict:
    """Full evaluation: calibrate on val, report test (+aux) at checkpoint and host level."""
    val = pred.filter(pl.col("partition") == "val")
    th = select_thresholds(val, cal_cfg)
    vv = val.filter(pl.col("y") >= 0)
    T = fit_temperature(vv["logit"].to_numpy(), vv["y"].to_numpy())
    out = {"thresholds": th, "temperature": T}
    for part in ["val", "test", "aux"]:
        d = pred.filter(pl.col("partition") == part)
        if d.height == 0:
            continue
        ht = host_table(d, th)
        yv = d.filter(pl.col("y") >= 0)
        prob = 1 / (1 + np.exp(-yv["logit"].to_numpy() / T))
        e, rel = ece(prob, yv["y"].to_numpy())
        tiers = tier(yv["logit"].to_numpy(), th)
        out[part] = {
            "checkpoint": checkpoint_metrics(d, th),
            "host": host_metrics(ht),
            "hosts": ht.to_dicts(),
            "calibration": {
                "ece_temperature_scaled": e, "reliability": rel,
                "tier_checkpoints": {"legitimate": int((tiers == 0).sum()), "suspicious": int((tiers == 1).sum()),
                                     "malicious": int((tiers == 2).sum())},
                "tier_checkpoints_by_label": {
                    str(lbl): {"legitimate": int(((tiers == 0) & (yv["y"].to_numpy() == lbl)).sum()),
                               "suspicious": int(((tiers == 1) & (yv["y"].to_numpy() == lbl)).sum()),
                               "malicious": int(((tiers == 2) & (yv["y"].to_numpy() == lbl)).sum())}
                    for lbl in (0, 1)},
                "hosts_entering": {"suspicious": int(ht["ever_suspicious"].sum()), "malicious": int(ht["pred_malicious"].sum())},
                "logit_histogram": _hist(yv),
            },
            "curves": curves(d),
        }
    wb = out.get("test", {}).get("calibration", {}).get("tier_checkpoints", {}).get("suspicious", 0)
    th["warning_band_width_logit"] = th["upper_logit"] - th["lower_logit"]
    th["warning_band_nonempty_val"] = out["val"]["calibration"]["tier_checkpoints"]["suspicious"] > 0
    th["warning_band_nonempty_test"] = wb > 0
    return out


def _hist(d: pl.DataFrame, bins: int = 40) -> dict:
    z = d["logit"].to_numpy(); y = d["y"].to_numpy()
    lo, hi = float(np.percentile(z, 0.5)), float(np.percentile(z, 99.5))
    if hi <= lo:
        hi = lo + 1
    edges = np.linspace(lo, hi, bins + 1)
    return {"edges": edges.tolist(),
            "normal": np.histogram(np.clip(z[y == 0], lo, hi), edges)[0].tolist(),
            "infected": np.histogram(np.clip(z[y == 1], lo, hi), edges)[0].tolist()}
