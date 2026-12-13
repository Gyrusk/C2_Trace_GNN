"""Assemble held-out predictions for the application (recorded inference replay).

For each model, every scenario's predictions come from the run in which that scenario was in
the TEST partition of its leave-one-family-out fold (S07 from the auxiliary partition of the
Neris fold), each with that fold's own validation thresholds. Writes
artifacts/predictions/heldout_<model>.parquet and artifacts/metrics/summary.json (the numbers the
website shows), plus per-host scenario layouts for the graph.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.data.splits import all_split_names, get_split  # noqa: E402
from ml.training.common import ART, run_dir  # noqa: E402

MODELS = ["tgn", "rf", "sage_lstm", "sage_static", "mlp_flow"]


def heldout(model: str, tag: str = "main") -> pl.DataFrame | None:
    parts = []
    for name in all_split_names():
        if not name.startswith("lofo:"):
            continue
        d = run_dir(model, name, tag)
        if not (d / "evaluation.json").exists():
            return None
        ev = json.load(open(d / "evaluation.json"))
        th = ev["thresholds"]
        p = pl.read_parquet(d / "predictions.parquet")
        keep = p.filter(pl.col("partition") == "test")
        if name == "lofo:Neris":
            keep = pl.concat([keep, p.filter(pl.col("partition") == "aux")])
        parts.append(keep.with_columns(lower=pl.lit(th["lower_logit"]), upper=pl.lit(th["upper_logit"]),
                                       fold=pl.lit(name), temperature=pl.lit(ev["temperature"])))
    return pl.concat(parts)


BEHAVIOURS = {
    "regular_repeated": "Regular repeated contacts (a scored host with >= 20 contacts to one destination at near-constant intervals, CV < 0.2)",
    "irregular_repeated": "Irregular repeated contacts (>= 20 contacts to one destination with highly variable intervals, CV >= 2)",
    "low_volume": "Low-volume communication (a scored host whose >= 20 outgoing flows have a median below 120 bytes)",
    "tls_port": "A scored host sending most (>= 50%) of its flows to TCP port 443 (TLS port; payloads are not inspected, encryption not verified)",
    "destination_diverse": "Destination-diverse traffic (a scored host contacting >= 300 distinct destinations in the window)",
    "mixed": "Mixed recorded traffic (any case)",
}
DISABLED = {"dga": "Domain-generation activity: CTU-13 bidirectional flows carry no DNS query names, so this cannot be established."}


def case_index():
    import numpy as np
    import yaml
    from ml.training.common import PROCESSED
    cfg = yaml.safe_load(open(Path(__file__).resolve().parents[1] / "configs" / "dataset.yaml"))
    cases = []
    for sid, meta in cfg["scenarios"].items():
        ev = pl.read_parquet(PROCESSED / "events" / f"{sid}.parquet", columns=["avail_ts", "src", "dst", "dport", "proto", "src_bytes"])
        nodes = pl.read_parquet(PROCESSED / "nodes" / f"{sid}.parquet").filter(pl.col("role").is_in(["infected", "normal_ws"]))
        scored = nodes["node_id"].to_list()
        t0, t1 = float(ev["avail_ts"].min()), float(ev["avail_ts"].max())
        dur = t1 - t0
        win = 3600.0 if dur > 5400 else dur
        starts = [t0] if win >= dur else list(np.arange(t0, t1 - 600, win))
        for i, s in enumerate(starts):
            e = min(t1, s + win)
            w = ev.filter((pl.col("avail_ts") > s) & (pl.col("avail_ts") <= e) & pl.col("src").is_in(scored))
            beh = ["mixed"]
            if w.height:
                pairs = w.group_by("src", "dst").agg(pl.col("avail_ts").sort().diff().drop_nulls().alias("iv"), pl.len().alias("n"))
                pairs = pairs.filter(pl.col("n") >= 20).with_columns(
                    cv=pl.col("iv").list.eval(pl.element().std() / pl.element().mean()).list.first())
                if pairs.filter(pl.col("cv") < 0.2).height:
                    beh.append("regular_repeated")
                if pairs.filter(pl.col("cv") >= 2.0).height:
                    beh.append("irregular_repeated")
                hs = w.group_by("src").agg(pl.len().alias("n"), pl.col("src_bytes").median().alias("mb"), pl.col("dst").n_unique().alias("nd"))
                if hs.filter((pl.col("n") >= 20) & (pl.col("mb") < 120)).height:
                    beh.append("low_volume")
                if hs.filter(pl.col("nd") >= 300).height:
                    beh.append("destination_diverse")
                tls = w.group_by("src").agg(((pl.col("dport") == 443) & (pl.col("proto") == "tcp")).mean().alias("f"))
                if tls.filter(pl.col("f") >= 0.5).height:
                    beh.append("tls_port")
            cases.append({"id": f"{sid}-w{i:02d}", "scenario": sid, "family": meta["family"],
                          "auxiliary": bool(meta.get("auxiliary")), "start": float(s), "duration_s": float(e - s),
                          "scenario_start": t0, "scenario_end": t1, "scored_hosts": len(scored),
                          "events": int(ev.filter((pl.col("avail_ts") > s) & (pl.col("avail_ts") <= e)).height),
                          "behaviours": sorted(set(beh))})
    return {"cases": cases, "behaviours": BEHAVIOURS, "disabled_behaviours": DISABLED, "default_scenario": "S11",
            "observation": {"min_s": 240, "max_s": 400000, "options_s": [600, 1800, 3600, 7200, 14400],
                            "min_reason": "Model scores exist only at 120-second checkpoints; at least two checkpoints are needed to show a change."},
            "selection_rule": "Random case = uniform choice over every scenario window (all 13 scenarios, no filtering by model outcome)."}


def main():
    (ART / "demo_cache").mkdir(parents=True, exist_ok=True)
    json.dump(case_index(), open(ART / "demo_cache" / "case_index.json", "w"), indent=1)
    print("case index written")
    out = ART / "predictions"
    out.mkdir(parents=True, exist_ok=True)
    avail = {}
    for m in MODELS:
        h = heldout(m)
        avail[m] = h is not None
        if h is not None:
            h.write_parquet(out / f"heldout_{m}.parquet")
            print(m, h.height, "rows")
        else:
            print(m, "unavailable (not all LOFO folds finished)")
    json.dump(avail, open(out / "available.json", "w"))


if __name__ == "__main__":
    main()
