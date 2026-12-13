"""Train / evaluate the proposed TGN + MLP (spec §13) on one split.

Usage:
  python scripts/train_tgn.py --split config_a                       # full run
  python scripts/train_tgn.py --split config_a --smoke               # 1 epoch, tagged smoke
  python scripts/train_tgn.py --split config_a --tag no_time --set use_time_encoding=false
Resumable: per-epoch checkpoint in the run directory (`last.pt`) is resumed automatically.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import polars as pl
import torch
import yaml
from sklearn.metrics import average_precision_score

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.data.splits import get_split  # noqa: E402
from ml.evaluation.metrics import evaluate_predictions  # noqa: E402
from ml.features.flow_features import FlowFeaturizer  # noqa: E402
from ml.features.host_features import FEATURE_NAMES, feature_index  # noqa: E402
from ml.models.tgn import TGN, count_parameters, focal_loss  # noqa: E402
from ml.training.common import (PROCESSED, PeakMem, device, file_sha256, hardware, load_checkpoints,  # noqa: E402
                                run_dir, save_run, set_seed)

ROOT = Path(__file__).resolve().parents[1]
CFG = yaml.safe_load(open(ROOT / "configs" / "default.yaml"))


class ScenarioData:
    """GPU-resident tensors for one scenario: events grouped into checkpoint windows."""

    def __init__(self, sid: str, fz: FlowFeaturizer, host_cols: list[str], hmean, hstd, dev):
        self.sid = sid
        ev = pl.read_parquet(PROCESSED / "events" / f"{sid}.parquet",
                             columns=["src", "dst", "avail_ts", "dur", "tot_pkts", "tot_bytes", "src_bytes",
                                      "dst_bytes", "proto", "dir", "state", "dport"])
        self.t0 = float(ev["avail_ts"].min())
        dt = CFG["checkpoints"]["interval_s"]
        ts = ev["avail_ts"].to_numpy() - self.t0
        win = np.ceil(ts / dt).astype(np.int64)
        self.n_nodes = int(max(ev["src"].max(), ev["dst"].max())) + 1
        self.src = torch.tensor(ev["src"].to_numpy(), dtype=torch.long, device=dev)
        self.dst = torch.tensor(ev["dst"].to_numpy(), dtype=torch.long, device=dev)
        self.t = torch.tensor(ts, dtype=torch.float32, device=dev)
        X = np.empty((ev.height, fz.dim), dtype=np.float16)
        for i in range(0, ev.height, 1_000_000):
            X[i:i + 1_000_000] = fz.transform(ev.slice(i, 1_000_000))
        self.e = torch.tensor(X, device=dev)
        self.n_windows = int(win.max()) + 1
        self.bounds = np.searchsorted(win, np.arange(self.n_windows + 1), "left")
        ck = load_checkpoints([sid])
        self.ck = ck
        kk = np.rint((ck["t"].to_numpy() - self.t0) / dt).astype(np.int64)
        self.ck_win = kk
        H = (ck.select(host_cols).to_numpy().astype(np.float32) - hmean) / hstd
        self.H = torch.tensor(H, device=dev)
        self.y = torch.tensor(ck["y"].to_numpy(), dtype=torch.float32, device=dev)
        self.ck_node = torch.tensor(ck["node_id"].to_numpy(), dtype=torch.long, device=dev)
        self.ck_by_win: dict[int, np.ndarray] = {}
        for i, k in enumerate(kk):
            self.ck_by_win.setdefault(int(k), []).append(i)
        self.ck_by_win = {k: np.array(v) for k, v in self.ck_by_win.items()}
        self.tracked = torch.tensor(np.unique(ck["node_id"].to_numpy()), dtype=torch.long, device=dev)
        self.n_events = ev.height


def run_scenario(model: TGN, d: ScenarioData, opt=None, loss_fn=None, collect=True) -> np.ndarray:
    """Replay a scenario chronologically. If opt is given, train on its checkpoints (y >= 0)."""
    dev = d.src.device
    st = model.new_state(d.n_nodes, d.tracked, dev)
    logits = np.full(d.ck.height, np.nan, dtype=np.float64)
    B = CFG["tgn"]["event_batch"]
    dt = CFG["checkpoints"]["interval_s"]
    train = opt is not None
    for k in range(d.n_windows):
        a, b = int(d.bounds[k]), int(d.bounds[k + 1])
        cks = d.ck_by_win.get(k)
        need_grad = train and cks is not None and bool((d.y[cks] >= 0).any())
        with torch.set_grad_enabled(need_grad):
            for s in range(a, b, B):
                e = min(b, s + B)
                model.update(st, d.src[s:e], d.dst[s:e], d.t[s:e], d.e[s:e].float())
            if cks is not None:
                idx = torch.tensor(cks, device=dev)
                z = model.embed(st, d.ck_node[idx], float(k * dt))
                lg = model.classify(z, d.H[idx])
                if need_grad:
                    m = d.y[idx] >= 0
                    loss = loss_fn(lg[m], d.y[idx][m])
                    opt.zero_grad()
                    loss.backward()
                    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                    opt.step()
                if collect:
                    logits[cks] = lg.detach().double().cpu().numpy()
        TGN.detach_state(st)
    return logits


def parse_sets(sets: list[str]) -> dict:
    out = {}
    for s in sets:
        k, v = s.split("=", 1)
        out[k] = yaml.safe_load(v)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="config_a")
    ap.add_argument("--tag", default="main")
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--set", nargs="*", default=[], help="override tgn config, e.g. neighbours=10")
    ap.add_argument("--fresh", action="store_true", help="ignore existing last.pt")
    a = ap.parse_args()
    tcfg = dict(CFG["tgn"]); tcfg.update(parse_sets(a.set))
    if a.smoke:
        tcfg["epochs"] = 1
        a.tag = "smoke" if a.tag == "main" else a.tag + "_smoke"
    split = get_split(a.split)
    set_seed(CFG["seed"])
    dev = device()
    out = run_dir("tgn", a.split, a.tag)
    print(f"device={dev} run_dir={out} cfg={tcfg}")

    # ---- fit preprocessing on TRAIN scenarios only
    tr_ev = pl.concat([pl.read_parquet(PROCESSED / "events" / f"{s}.parquet",
                                       columns=["dur", "tot_pkts", "tot_bytes", "src_bytes", "dst_bytes", "state"])
                       .sample(n=min(1_000_000, pl.scan_parquet(PROCESSED / "events" / f"{s}.parquet").select(pl.len()).collect().item()),
                               seed=CFG["seed"]) for s in split["train"]])
    fz = FlowFeaturizer().fit(tr_ev)
    del tr_ev
    host_cols = [FEATURE_NAMES[i] for i in feature_index(tcfg.get("drop_feature_groups", []))]
    trc = load_checkpoints(split["train"]).filter(pl.col("y") >= 0)
    hm = trc.select(host_cols).to_numpy().astype(np.float32)
    hmean, hstd = hm.mean(0), hm.std(0) + 1e-6
    pos = float(trc["y"].mean())

    t_load = time.time()
    data = {s: ScenarioData(s, fz, host_cols, hmean, hstd, dev)
            for s in split["train"] + split["val"] + split["test"] + split["auxiliary"]}
    print(f"loaded {len(data)} scenarios in {time.time() - t_load:.0f}s")

    model = TGN(edge_dim=fz.dim, host_dim=len(host_cols), memory_dim=tcfg["memory_dim"], time_dim=tcfg["time_dim"],
                embedding_dim=tcfg["embedding_dim"], neighbours=tcfg["neighbours"], mlp_hidden=tcfg["mlp_hidden"],
                dropout=tcfg["dropout"], use_time=tcfg["use_time_encoding"], use_edge=tcfg["use_edge_features"],
                use_memory=tcfg["use_memory"], use_host_features=tcfg["use_host_features"]).to(dev)
    opt = torch.optim.Adam(model.parameters(), lr=tcfg["lr"], weight_decay=tcfg["weight_decay"])
    pw = torch.tensor((1 - pos) / max(pos, 1e-6), device=dev)
    if tcfg["loss"] == "focal":
        loss_fn = lambda z, y: focal_loss(z, y, tcfg["focal_gamma"], pw)  # noqa: E731
    else:
        bce = torch.nn.BCEWithLogitsLoss(pos_weight=pw)
        loss_fn = lambda z, y: bce(z, y)  # noqa: E731

    hist, best, best_ep, start_ep, bad = [], -1.0, 0, 0, 0
    last = out / "last.pt"
    if last.exists() and not a.fresh:
        ck = torch.load(last, weights_only=False)
        model.load_state_dict(ck["model"]); opt.load_state_dict(ck["opt"])
        hist, best, best_ep, start_ep, bad = ck["hist"], ck["best"], ck["best_ep"], ck["epoch"], ck["bad"]
        print(f"resumed from epoch {start_ep}")

    rng = np.random.default_rng(CFG["seed"])
    with PeakMem() as pm:
        for ep in range(start_ep, tcfg["epochs"]):
            t_ep = time.time()
            model.train()
            tr_logits, tr_y = [], []
            for s in rng.permutation(split["train"]):
                lg = run_scenario(model, data[s], opt, loss_fn)
                m = data[s].ck["y"].to_numpy() >= 0
                tr_logits.append(lg[m]); tr_y.append(data[s].ck["y"].to_numpy()[m])
            model.eval()
            with torch.no_grad():
                vl = [(run_scenario(model, data[s]), data[s].ck["y"].to_numpy()) for s in split["val"]]
            zt, yt = np.concatenate(tr_logits), np.concatenate(tr_y)
            zv = np.concatenate([z[y >= 0] for z, y in vl]); yv = np.concatenate([y[y >= 0] for _, y in vl])
            tr_loss = float(torch.nn.functional.binary_cross_entropy_with_logits(
                torch.tensor(zt), torch.tensor(yt, dtype=torch.float64), pos_weight=torch.tensor(float(pw))))
            va_loss = float(torch.nn.functional.binary_cross_entropy_with_logits(
                torch.tensor(zv), torch.tensor(yv, dtype=torch.float64), pos_weight=torch.tensor(float(pw))))
            ap_v = float(average_precision_score(yv, zv)) if len(np.unique(yv)) > 1 else 0.0
            rec = {"epoch": ep + 1, "train_loss": tr_loss, "val_loss": va_loss, "val_ap": ap_v,
                   "train_ap": float(average_precision_score(yt, zt)), "seconds": time.time() - t_ep}
            hist.append(rec)
            print(json.dumps(rec))
            if ap_v > best + 1e-4:
                best, best_ep, bad = ap_v, ep + 1, 0
                torch.save(model.state_dict(), out / "best_model.pt")
            else:
                bad += 1
            torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "hist": hist, "best": best,
                        "best_ep": best_ep, "epoch": ep + 1, "bad": bad}, last)
            if bad >= tcfg["patience"]:
                print("early stopping")
                break
    train_seconds = sum(h["seconds"] for h in hist)

    model.load_state_dict(torch.load(out / "best_model.pt", weights_only=True))
    model.eval()
    preds, t_inf, n_ev = [], 0.0, 0
    for part, key in [("val", "val"), ("test", "test"), ("aux", "auxiliary")]:
        for s in split[key]:
            t1 = time.time()
            with torch.no_grad():
                lg = run_scenario(model, data[s])
            if part == "test":
                t_inf += time.time() - t1; n_ev += data[s].n_events
            preds.append(data[s].ck.select("scenario_id", "node_id", "pseudonym", "role", "t", "y", "onset_ts")
                         .with_columns(logit=pl.Series(lg), partition=pl.lit(part)))
    pred = pl.concat(preds)
    ev = evaluate_predictions(pred, CFG["calibration"])
    bundle = {"model": model.state_dict(), "config": tcfg, "featurizer": fz.state_dict(), "host_cols": host_cols,
              "host_mean": hmean.tolist(), "host_std": hstd.tolist(), "thresholds": ev["thresholds"],
              "temperature": ev["temperature"], "split": split, "seed": CFG["seed"],
              "interval_s": CFG["checkpoints"]["interval_s"], "edge_dim": fz.dim}
    torch.save(bundle, out / "model_bundle.pt")
    meta = {"model": "tgn", "split": split, "tag": a.tag, "smoke": a.smoke, "config": tcfg, "hardware": hardware(),
            "device": str(dev), "history": hist, "best_epoch": best_ep, "parameters": count_parameters(model),
            "train_seconds": train_seconds, "test_replay_seconds": t_inf, "test_events": n_ev,
            "test_events_per_second": n_ev / t_inf if t_inf else None, "peak_rss_mb": pm.rss_mb,
            "cuda_peak_mb": pm.cuda_peak_mb, "bundle_sha256": file_sha256(out / "model_bundle.pt"),
            "bundle_bytes": (out / "model_bundle.pt").stat().st_size}
    save_run(out, pred, ev, meta)
    h, c = ev["test"]["host"], ev["test"]["checkpoint"]["malicious"]
    print(f"[tgn {a.split} {a.tag}] test host detected {h['detected']}, FP {h['false_positive_hosts']}, host AP {h['pr_auc_ap']}, "
          f"ckpt F1 {c['f1']}, ckpt AP {c['pr_auc_ap']}, median delay mal {h['timing']['delay_malicious_s']['median']}, "
          f"susp band test {ev['test']['calibration']['tier_checkpoints']}")


if __name__ == "__main__":
    main()
