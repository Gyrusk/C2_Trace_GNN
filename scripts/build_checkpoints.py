"""Build host checkpoints + causal host features for every preprocessed scenario.

Output: data/processed/checkpoints/Sxx.parquet (one row per checkpoint, features as columns),
        artifacts/metrics/feature_registry.json, data/manifests/checkpoints_report.json
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts._common import ARTIFACTS, MANIFESTS, PROCESSED, load_yaml, read_json, write_json  # noqa: E402
from ml.features.host_features import FEATURE_NAMES, FEATURE_REGISTRY, build_checkpoints  # noqa: E402


def main() -> None:
    cfg = load_yaml("default.yaml")["checkpoints"]
    only = sys.argv[1:]
    out_dir = PROCESSED / "checkpoints"
    out_dir.mkdir(parents=True, exist_ok=True)
    report = read_json(MANIFESTS / "checkpoints_report.json", {}) or {}
    for ev in sorted((PROCESSED / "events").glob("S*.parquet")):
        sid = ev.stem
        if only and sid not in only:
            continue
        t0 = time.time()
        events = pl.read_parquet(ev)
        nodes = pl.read_parquet(PROCESSED / "nodes" / f"{sid}.parquet")
        ck, F = build_checkpoints(events, nodes, sid, cfg["interval_s"], tuple(cfg["eligible_roles"]))
        if ck.height:
            ck = ck.with_columns([pl.Series(n, F[:, i]) for i, n in enumerate(FEATURE_NAMES)])
        ck.write_parquet(out_dir / f"{sid}.parquet")
        hosts = ck.group_by("role").agg(pl.col("node_id").n_unique()) if ck.height else None
        report[sid] = {
            "checkpoints": ck.height,
            "positive": int((ck["y"] == 1).sum()) if ck.height else 0,
            "negative": int((ck["y"] == 0).sum()) if ck.height else 0,
            "excluded_pre_onset": int((ck["y"] == -1).sum()) if ck.height else 0,
            "hosts": dict(zip(hosts["role"].to_list(), map(int, hosts["node_id"].to_list()))) if hosts is not None else {},
            "seconds": round(time.time() - t0, 1),
        }
        print(sid, report[sid])
        write_json(MANIFESTS / "checkpoints_report.json", report)
    write_json(ARTIFACTS / "metrics" / "feature_registry.json", FEATURE_REGISTRY)


if __name__ == "__main__":
    main()
