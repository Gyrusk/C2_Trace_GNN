"""Baselines 1-2 (spec §14).

rf       Random Forest on causal host-checkpoint features (no graph, no learned memory).
mlp_flow Non-temporal MLP: classifies each individual flow from its own flow features only
         (no history, no graph). Host-checkpoint score = max flow logit over the host's
         outgoing flows in (t - interval, t]; checkpoints with no outgoing flow get the
         minimum logit. This is the documented flow->host aggregation.

Both write predictions in the common format and are evaluated with ml.evaluation.metrics.

Usage: python scripts/train_baselines.py --model rf --split config_a [--drop-groups beacon]
"""
from __future__ import annotations

import argparse
import pickle
import sys
import time
from pathlib import Path

import numpy as np
import polars as pl
import torch
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.data.splits import get_split  # noqa: E402
from ml.evaluation.metrics import evaluate_predictions  # noqa: E402
from ml.features.flow_features import FlowFeaturizer  # noqa: E402
from ml.features.host_features import FEATURE_NAMES, feature_index  # noqa: E402
from ml.training.common import (PROCESSED, PeakMem, device, hardware, load_checkpoints, run_dir,  # noqa: E402
                                save_run, set_seed)

CFG = yaml.safe_load(open(Path(__file__).resolve().parents[1] / "configs" / "default.yaml"))


def assemble(split, parts_scores) -> pl.DataFrame:
    out = []
    for part, (ck, logit) in parts_scores.items():
        if ck.height:
            out.append(ck.select("scenario_id", "node_id", "pseudonym", "role", "t", "y", "onset_ts")
                       .with_columns(logit=pl.Series(logit.astype(np.float64)), partition=pl.lit(part)))
    return pl.concat(out)


def run_rf(split: dict, drop_groups: list[str]):
    from sklearn.ensemble import RandomForestClassifier
    cols = [FEATURE_NAMES[i] for i in feature_index(drop_groups)]
    parts = {p: load_checkpoints(split[k]) for p, k in [("train", "train"), ("val", "val"), ("test", "test"), ("aux", "auxiliary")]}
    tr = parts["train"].filter(pl.col("y") >= 0)
    clf = RandomForestClassifier(n_estimators=300, min_samples_leaf=2, class_weight="balanced_subsample",
                                 n_jobs=-1, random_state=CFG["seed"])
    with PeakMem() as pm:
        clf.fit(tr.select(cols).to_numpy(), tr["y"].to_numpy())
    train_s = pm.seconds
    scores = {}
    t0 = time.time()
    for p, ck in parts.items():
        if ck.height == 0:
            continue
        prob = clf.predict_proba(ck.select(cols).to_numpy())[:, 1]
        prob = np.clip(prob, 1e-4, 1 - 1e-4)
        scores[p] = (ck, np.log(prob / (1 - prob)))
    infer_s = time.time() - t0
    n_inf = sum(ck.height for ck, _ in scores.values())
    imp = dict(zip(cols, clf.feature_importances_.round(5).tolist()))
    return scores, clf, {"train_seconds": train_s, "infer_seconds": infer_s, "infer_ms_per_checkpoint": 1000 * infer_s / max(n_inf, 1),
                         "peak_rss_mb": pm.rss_mb, "features": cols, "feature_importance": imp,
                         "n_train_checkpoints": tr.height}


class MLP(torch.nn.Module):
    def __init__(self, d, h=64, p=0.2):
        super().__init__()
        self.net = torch.nn.Sequential(torch.nn.Linear(d, h), torch.nn.ReLU(), torch.nn.Dropout(p),
                                       torch.nn.Linear(h, h), torch.nn.ReLU(), torch.nn.Dropout(p),
                                       torch.nn.Linear(h, 1))

    def forward(self, x):
        return self.net(x).squeeze(-1)


def _host_flows(sids, featurizer=None):
    """Outgoing flows of eligible hosts with flow label (1 = From-Botnet, 0 = From-Normal)."""
    out = []
    for s in sids:
        nodes = pl.read_parquet(PROCESSED / "nodes" / f"{s}.parquet").filter(pl.col("role").is_in(["infected", "normal_ws"]))
        ev = pl.read_parquet(PROCESSED / "events" / f"{s}.parquet").filter(pl.col("src").is_in(nodes["node_id"].implode()))
        ev = ev.filter(pl.col("label_group").is_in(["botnet_from", "normal_from"]))
        out.append(ev)
    return pl.concat(out) if out else pl.DataFrame()


def run_mlp_flow(split: dict):
    set_seed(CFG["seed"])
    dev = device()
    tr_f = _host_flows(split["train"])
    fz = FlowFeaturizer().fit(tr_f)
    Xtr = torch.tensor(fz.transform(tr_f), dtype=torch.float32)
    ytr = torch.tensor(tr_f["y_flow"].to_numpy(), dtype=torch.float32)
    va_f = _host_flows(split["val"])
    Xva = torch.tensor(fz.transform(va_f), dtype=torch.float32).to(dev)
    yva = va_f["y_flow"].to_numpy()
    model = MLP(Xtr.shape[1]).to(dev)
    pos = ytr.mean().item()
    lossf = torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor((1 - pos) / max(pos, 1e-6), device=dev))
    opt = torch.optim.Adam(model.parameters(), lr=1e-3, weight_decay=1e-5)
    from sklearn.metrics import average_precision_score
    best, best_state, bad, hist = -1, None, 0, []
    with PeakMem() as pm:
        for ep in range(30):
            model.train()
            perm = torch.randperm(len(Xtr))
            tot = 0.0
            for i in range(0, len(perm), 4096):
                idx = perm[i:i + 4096]
                opt.zero_grad()
                loss = lossf(model(Xtr[idx].to(dev)), ytr[idx].to(dev))
                loss.backward(); opt.step(); tot += loss.item() * len(idx)
            model.eval()
            with torch.no_grad():
                zva = model(Xva).cpu().numpy()
            ap = average_precision_score(yva, zva) if len(np.unique(yva)) > 1 else 0
            hist.append({"epoch": ep + 1, "train_loss": tot / len(Xtr), "val_flow_ap": ap})
            if ap > best + 1e-4:
                best, best_state, bad = ap, {k: v.clone() for k, v in model.state_dict().items()}, 0
            else:
                bad += 1
                if bad >= 4:
                    break
    model.load_state_dict(best_state)
    model.eval()
    interval = CFG["checkpoints"]["interval_s"]
    scores = {}
    t0 = time.time(); n_inf = 0
    for p, key in [("train", "train"), ("val", "val"), ("test", "test"), ("aux", "auxiliary")]:
        ck = load_checkpoints(split[key])
        if ck.height == 0:
            continue
        logit = np.full(ck.height, np.nan)
        for s in split[key]:
            evs = pl.read_parquet(PROCESSED / "events" / f"{s}.parquet").filter(
                pl.col("src").is_in(ck.filter(pl.col("scenario_id") == s)["node_id"].unique().implode()))
            with torch.no_grad():
                X = torch.tensor(fz.transform(evs), dtype=torch.float32)
                z = torch.cat([model(X[i:i + 65536].to(dev)).cpu() for i in range(0, len(X), 65536)]).numpy() if len(X) else np.array([])
            n_inf += len(z)
            evs = evs.select("src", "avail_ts").with_columns(z=pl.Series(z))
            for nid, g in evs.group_by("src"):
                ts, zz = g["avail_ts"].to_numpy(), g["z"].to_numpy()
                o = np.argsort(ts); ts, zz = ts[o], zz[o]
                m = (ck["scenario_id"] == s) & (ck["node_id"] == nid[0])
                idx = np.nonzero(m.to_numpy())[0]
                for j in idx:
                    t = ck["t"][int(j)]
                    a, b = np.searchsorted(ts, t - interval, "right"), np.searchsorted(ts, t, "right")
                    if b > a:
                        logit[j] = zz[a:b].max()
        fill = np.nanmin(logit) - 1 if np.isfinite(logit).any() else -10.0
        scores[p] = (ck, np.where(np.isnan(logit), fill, logit))
    infer_s = time.time() - t0
    return scores, (model, fz), {"train_seconds": pm.seconds, "infer_seconds": infer_s,
                                 "infer_ms_per_flow": 1000 * infer_s / max(n_inf, 1), "peak_rss_mb": pm.rss_mb,
                                 "cuda_peak_mb": pm.cuda_peak_mb, "history": hist, "n_train_flows": len(Xtr),
                                 "aggregation": "max flow logit over host outgoing flows in (t-interval, t]"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["rf", "mlp_flow"], required=True)
    ap.add_argument("--split", default="config_a")
    ap.add_argument("--drop-groups", nargs="*", default=[])
    ap.add_argument("--tag", default=None)
    a = ap.parse_args()
    split = get_split(a.split)
    tag = a.tag or ("main" if not a.drop_groups else "drop_" + "_".join(a.drop_groups))
    if a.model == "rf":
        scores, model, info = run_rf(split, a.drop_groups)
    else:
        scores, model, info = run_mlp_flow(split)
    pred = assemble(split, {k: v for k, v in scores.items() if k != "train"})
    ev = evaluate_predictions(pred, CFG["calibration"])
    path = run_dir(a.model, a.split, tag)
    with open(path / "model.pkl", "wb") as f:
        pickle.dump(model, f)
    save_run(path, pred, ev, {"model": a.model, "split": split, "tag": tag, "seed": CFG["seed"],
                              "hardware": hardware(), "info": info, "drop_groups": a.drop_groups})
    h, c = ev["test"]["host"], ev["test"]["checkpoint"]["malicious"]
    print(f"[{a.model} {a.split} {tag}] test host detected {h['detected']}, FP {h['false_positive_hosts']}, "
          f"host AP {h['pr_auc_ap']}, ckpt F1 {c['f1']}, ckpt AP {c['pr_auc_ap']}, "
          f"median delay mal {h['timing']['delay_malicious_s']['median']}")


if __name__ == "__main__":
    main()
