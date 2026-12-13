"""Fresh TGN inference with correctly reconstructed history (spec §24).

The TGN for a scenario is the LOFO-fold model in which that scenario's family was held out.
Memory is never initialised half-way: we replay every event from the scenario start up to the
end of the requested window, then read the checkpoint scores inside the window. Results are
cached in memory under (bundle sha256, dataset sha256, scenario, window end, preprocessing).
Runs on CUDA if available, else CPU.
"""
from __future__ import annotations

import hashlib
import json
import sys
import threading
import time
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT)); sys.path.insert(0, str(ROOT / "scripts"))

from ml.features.flow_features import FlowFeaturizer  # noqa: E402
from ml.models.tgn import TGN  # noqa: E402

_cache: dict[tuple, dict] = {}
_models: dict[str, tuple] = {}
_lock = threading.Lock()


def fold_for(sid: str) -> str | None:
    import yaml
    s = yaml.safe_load(open(ROOT / "configs" / "splits.yaml"))
    for fam, f in s["lofo"]["folds"].items():
        if sid in f["test"]:
            return f"lofo:{fam}"
    if sid in s["auxiliary"]:
        return "lofo:Neris"
    return None


def bundle_path(fold: str) -> Path:
    return ROOT / "artifacts" / "runs" / "tgn" / fold.replace(":", "_").replace("/", "-") / "main" / "model_bundle.pt"


def load_bundle(fold: str, dev):
    key = f"{fold}:{dev}"
    if key in _models:
        return _models[key]
    p = bundle_path(fold)
    if not p.exists():
        raise FileNotFoundError(f"TGN bundle for {fold} not trained")
    b = torch.load(p, map_location=dev, weights_only=False)
    c = b["config"]
    m = TGN(edge_dim=b["edge_dim"], host_dim=len(b["host_cols"]), memory_dim=c["memory_dim"], time_dim=c["time_dim"],
            embedding_dim=c["embedding_dim"], neighbours=c["neighbours"], mlp_hidden=c["mlp_hidden"],
            dropout=c["dropout"], use_time=c["use_time_encoding"], use_edge=c["use_edge_features"],
            use_memory=c["use_memory"], use_host_features=c["use_host_features"]).to(dev)
    m.load_state_dict(b["model"]); m.eval()
    sha = hashlib.sha256(p.read_bytes()).hexdigest()[:16]
    _models[key] = (m, b, sha)
    return _models[key]


def fresh_scores(sid: str, t_end: float, device: str | None = None) -> dict:
    """Replay scenario sid from its first event up to t_end with the held-out TGN."""
    from train_tgn import ScenarioData, run_scenario  # noqa: E402
    dev = torch.device(device or ("cuda" if torch.cuda.is_available() else "cpu"))
    fold = fold_for(sid)
    if fold is None:
        raise ValueError("scenario has no held-out model")
    with _lock:
        model, b, sha = load_bundle(fold, dev)
        man = json.load(open(ROOT / "data" / "manifests" / "dataset_manifest.json"))
        dsha = next(r["sha256"] for r in man if r["scenario"] == sid)[:16]
        key = (sha, dsha, sid, round(t_end, 3), b["interval_s"], tuple(b["host_cols"]))
        if key in _cache:
            return {**_cache[key], "cache": "hit"}
        t0 = time.time()
        fz = FlowFeaturizer.from_state(b["featurizer"])
        d = ScenarioData(sid, fz, b["host_cols"], np.array(b["host_mean"], np.float32),
                         np.array(b["host_std"], np.float32), dev)
        # truncate the replay at t_end: windows whose checkpoint time is after t_end are not run
        last_win = int(np.floor((t_end - d.t0) / b["interval_s"]))
        d.n_windows = max(0, min(d.n_windows, last_win + 1))
        d.ck_by_win = {k: v for k, v in d.ck_by_win.items() if k <= last_win}
        with torch.no_grad():
            lg = run_scenario(model, d)
        ck = d.ck
        keep = ~np.isnan(lg)
        out = {"scenario": sid, "fold": fold, "bundle_sha": sha, "dataset_sha": dsha, "device": str(dev),
               "events_replayed": int(d.bounds[d.n_windows]) if d.n_windows else 0,
               "seconds": round(time.time() - t0, 2),
               "rows": [{"node_id": int(n), "t": float(t), "logit": float(z)}
                        for n, t, z in zip(ck["node_id"].to_numpy()[keep], ck["t"].to_numpy()[keep], lg[keep])],
               "thresholds": b["thresholds"]}
        _cache[key] = out
        return {**out, "cache": "miss"}
