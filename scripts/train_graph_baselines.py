"""Graph baselines 3-4 (spec §14), aligned with the TGN's checkpoint targets.

Snapshot graph for checkpoint window k = flows with avail_ts in (t-120, t] that touch an eligible
host or one of that host's partners in the window (2-hop), capped at the 20 000 most recent.
Node features: mean edge-feature vector of incident flows + log in/out degree (same featuriser,
fitted on train only). Two SAGEConv layers (mean aggregation) give the host's snapshot embedding.

sage_static  head(MLP)[snapshot embedding || host features]           (no temporal model)
sage_lstm    head(MLP)[LSTM(last 8 snapshot embeddings of the host) || host features]
             Snapshots are the host's previous checkpoint windows (fixed pictures); older
             snapshot embeddings in the sequence are detached (truncated BPTT).
Host features are given to the head exactly as in the TGN main configuration.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict, deque
from pathlib import Path

import numpy as np
import polars as pl
import torch
import torch.nn as nn
from sklearn.metrics import average_precision_score
from torch_geometric.nn import SAGEConv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ml.data.splits import get_split  # noqa: E402
from ml.evaluation.metrics import evaluate_predictions  # noqa: E402
from ml.features.flow_features import FlowFeaturizer  # noqa: E402
from ml.features.host_features import FEATURE_NAMES, feature_index  # noqa: E402
from ml.training.common import PROCESSED, PeakMem, device, hardware, load_checkpoints, run_dir, save_run, set_seed  # noqa: E402
from train_tgn import CFG, ScenarioData  # noqa: E402

CAP, SEQ = 20000, 8


class SnapshotSAGE(nn.Module):
    def __init__(self, fin, host_dim, hid=64, temporal=False, dropout=0.2):
        super().__init__()
        self.c1, self.c2 = SAGEConv(fin, hid), SAGEConv(hid, hid)
        self.temporal = temporal
        self.lstm = nn.LSTM(hid, hid, batch_first=True) if temporal else None
        self.head = nn.Sequential(nn.Linear(hid + host_dim, 64), nn.ReLU(), nn.Dropout(dropout),
                                  nn.Linear(64, 64), nn.ReLU(), nn.Dropout(dropout), nn.Linear(64, 1))

    def snapshot(self, x, ei):
        return self.c2(torch.relu(self.c1(x, ei)), ei)

    def classify(self, seq_or_emb, h):
        if self.temporal:
            out, _ = self.lstm(seq_or_emb)
            z = out[:, -1]
        else:
            z = seq_or_emb
        return self.head(torch.cat([z, h], -1)).squeeze(-1)


def snapshot_graph(d: ScenarioData, a: int, b: int, hosts: torch.Tensor):
    src, dst, e = d.src[a:b], d.dst[a:b], d.e[a:b].float()
    m1 = torch.isin(src, hosts) | torch.isin(dst, hosts)
    n1 = torch.unique(torch.cat([src[m1], dst[m1], hosts]))
    m2 = torch.isin(src, n1) | torch.isin(dst, n1)
    idx = torch.nonzero(m2).squeeze(-1)[-CAP:]
    s, t, ee = src[idx], dst[idx], e[idx]
    nodes, inv = torch.unique(torch.cat([s, t, hosts]), return_inverse=True)
    n = len(nodes)
    ls, lt = inv[:len(s)], inv[len(s):2 * len(s)]
    feat = torch.zeros(n, e.shape[1], device=e.device)
    feat.index_add_(0, ls, ee).index_add_(0, lt, ee)
    deg_out = torch.zeros(n, device=e.device).index_add_(0, ls, torch.ones_like(ls, dtype=torch.float))
    deg_in = torch.zeros(n, device=e.device).index_add_(0, lt, torch.ones_like(lt, dtype=torch.float))
    feat = feat / (deg_out + deg_in).clamp(min=1).unsqueeze(-1)
    x = torch.cat([feat, torch.log1p(deg_out).unsqueeze(-1), torch.log1p(deg_in).unsqueeze(-1)], -1)
    ei = torch.stack([torch.cat([ls, lt]), torch.cat([lt, ls])])
    host_local = torch.searchsorted(nodes, hosts)
    return x, ei, host_local


def run_scenario(model, d: ScenarioData, opt=None, loss_fn=None):
    logits = np.full(d.ck.height, np.nan)
    hist = defaultdict(lambda: deque(maxlen=SEQ))
    train = opt is not None
    for k, cks in sorted(d.ck_by_win.items()):
        a, b = int(d.bounds[k]), int(d.bounds[min(k + 1, d.n_windows)])
        idx = torch.tensor(cks, device=d.src.device)
        hosts = d.ck_node[idx]
        need = train and bool((d.y[idx] >= 0).any())
        with torch.set_grad_enabled(need):
            x, ei, hl = snapshot_graph(d, a, b, hosts)
            emb = model.snapshot(x, ei)[hl]
            if model.temporal:
                seqs = []
                for j, h in enumerate(hosts.tolist()):
                    prev = list(hist[h])
                    seqs.append(torch.stack(prev + [emb[j]]) if prev else emb[j].unsqueeze(0))
                L = max(len(s) for s in seqs)
                inp = torch.stack([torch.cat([torch.zeros(L - len(s), s.shape[1], device=s.device), s]) for s in seqs])
            else:
                inp = emb
            lg = model.classify(inp, d.H[idx])
            if need:
                m = d.y[idx] >= 0
                loss = loss_fn(lg[m], d.y[idx][m])
                opt.zero_grad(); loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0); opt.step()
        for j, h in enumerate(hosts.tolist()):
            hist[h].append(emb[j].detach())
        logits[cks] = lg.detach().double().cpu().numpy()
    return logits


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["sage_static", "sage_lstm"], required=True)
    ap.add_argument("--split", default="config_a")
    ap.add_argument("--tag", default="main")
    ap.add_argument("--epochs", type=int, default=12)
    a = ap.parse_args()
    split = get_split(a.split)
    set_seed(CFG["seed"]); dev = device()
    tr_ev = pl.concat([pl.read_parquet(PROCESSED / "events" / f"{s}.parquet",
                                       columns=["dur", "tot_pkts", "tot_bytes", "src_bytes", "dst_bytes", "state"]).sample(
        fraction=0.3, seed=CFG["seed"]) for s in split["train"]])
    fz = FlowFeaturizer().fit(tr_ev); del tr_ev
    host_cols = [FEATURE_NAMES[i] for i in feature_index([])]
    trc = load_checkpoints(split["train"]).filter(pl.col("y") >= 0)
    hm = trc.select(host_cols).to_numpy().astype(np.float32)
    hmean, hstd = hm.mean(0), hm.std(0) + 1e-6
    pos = float(trc["y"].mean())
    data = {s: ScenarioData(s, fz, host_cols, hmean, hstd, dev)
            for s in split["train"] + split["val"] + split["test"] + split["auxiliary"]}
    model = SnapshotSAGE(fz.dim + 2, len(host_cols), temporal=a.model == "sage_lstm").to(dev)
    opt = torch.optim.Adam(model.parameters(), lr=1e-3, weight_decay=1e-5)
    bce = nn.BCEWithLogitsLoss(pos_weight=torch.tensor((1 - pos) / max(pos, 1e-6), device=dev))
    out = run_dir(a.model, a.split, a.tag)
    hist, best, bad, rng = [], -1, 0, np.random.default_rng(CFG["seed"])
    with PeakMem() as pm:
        for ep in range(a.epochs):
            t0 = time.time(); model.train()
            for s in rng.permutation(split["train"]):
                run_scenario(model, data[s], opt, bce)
            model.eval()
            with torch.no_grad():
                vl = [(run_scenario(model, data[s]), data[s].ck["y"].to_numpy()) for s in split["val"]]
            zv = np.concatenate([z[y >= 0] for z, y in vl]); yv = np.concatenate([y[y >= 0] for _, y in vl])
            ap_v = float(average_precision_score(yv, zv))
            hist.append({"epoch": ep + 1, "val_ap": ap_v, "seconds": time.time() - t0})
            print(json.dumps(hist[-1]), flush=True)
            if ap_v > best + 1e-4:
                best, bad = ap_v, 0; torch.save(model.state_dict(), out / "best_model.pt")
            else:
                bad += 1
                if bad >= 3:
                    break
    model.load_state_dict(torch.load(out / "best_model.pt", weights_only=True)); model.eval()
    preds, t_inf = [], 0.0
    for part, key in [("val", "val"), ("test", "test"), ("aux", "auxiliary")]:
        for s in split[key]:
            t1 = time.time()
            with torch.no_grad():
                lg = run_scenario(model, data[s])
            if part == "test":
                t_inf += time.time() - t1
            preds.append(data[s].ck.select("scenario_id", "node_id", "pseudonym", "role", "t", "y", "onset_ts")
                         .with_columns(logit=pl.Series(lg), partition=pl.lit(part)))
    pred = pl.concat(preds)
    ev = evaluate_predictions(pred, CFG["calibration"])
    save_run(out, pred, ev, {"model": a.model, "split": split, "tag": a.tag, "hardware": hardware(), "history": hist,
                             "train_seconds": sum(h["seconds"] for h in hist), "test_infer_seconds": t_inf,
                             "parameters": sum(p.numel() for p in model.parameters()), "peak_rss_mb": pm.rss_mb,
                             "cuda_peak_mb": pm.cuda_peak_mb, "snapshot_seconds": CFG["checkpoints"]["interval_s"],
                             "sequence_length": SEQ if a.model == "sage_lstm" else 1})
    h, c = ev["test"]["host"], ev["test"]["checkpoint"]["malicious"]
    print(f"[{a.model} {a.split} {a.tag}] test host detected {h['detected']}, FP {h['false_positive_hosts']}, host AP {h['pr_auc_ap']}, "
          f"ckpt F1 {c['f1']}, ckpt AP {c['pr_auc_ap']}, median delay mal {h['timing']['delay_malicious_s']['median']}")


if __name__ == "__main__":
    main()
