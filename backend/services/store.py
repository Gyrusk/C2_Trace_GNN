"""Read-only access to generated artefacts (dataset manifests, processed data, results, predictions).

Everything the API returns is derived from files produced by the pipeline scripts. Raw IP
addresses are never returned: hosts are identified by scenario-scoped pseudonyms.
"""
from __future__ import annotations

import json
import re
import threading
from functools import lru_cache
from pathlib import Path

import numpy as np
import polars as pl
import yaml

ROOT = Path(__file__).resolve().parents[2]
MAN = ROOT / "data" / "manifests"
PROC = ROOT / "data" / "processed"
ART = ROOT / "artifacts"
SCEN_RE = re.compile(r"^S(0[1-9]|1[0-3])$")
HOST_RE = re.compile(r"^(S(?:0[1-9]|1[0-3]))-h(\d{6})$")
MODEL_LABELS = {"tgn": "TGN + MLP (proposed)", "sage_lstm": "Snapshot GraphSAGE + LSTM",
                "sage_static": "Static GraphSAGE", "rf": "Random Forest", "mlp_flow": "Non-temporal MLP"}
_lock = threading.Lock()


def jload(p: Path, default=None):
    return json.load(open(p, encoding="utf-8")) if p.exists() else default


@lru_cache(maxsize=1)
def dataset_cfg() -> dict:
    return yaml.safe_load(open(ROOT / "configs" / "dataset.yaml", encoding="utf-8"))


def scenarios() -> list[str]:
    return list(dataset_cfg()["scenarios"].keys())


def valid_scenario(sid: str) -> bool:
    return bool(SCEN_RE.match(sid)) and (PROC / "events" / f"{sid}.parquet").exists()


def parse_host(hid: str) -> tuple[str, int] | None:
    m = HOST_RE.match(hid)
    if not m or not valid_scenario(m.group(1)):
        return None
    return m.group(1), int(m.group(2))


@lru_cache(maxsize=16)
def nodes(sid: str) -> pl.DataFrame:
    return pl.read_parquet(PROC / "nodes" / f"{sid}.parquet",
                           columns=["node_id", "pseudonym", "role", "is_internal", "first_seen_ts", "first_botnet_avail_ts"])


def events_lazy(sid: str) -> pl.LazyFrame:
    return pl.scan_parquet(PROC / "events" / f"{sid}.parquet")


@lru_cache(maxsize=4)
def events(sid: str) -> pl.DataFrame:
    return pl.read_parquet(PROC / "events" / f"{sid}.parquet",
                           columns=["event_id", "start_ts", "avail_ts", "src", "dst", "proto", "dport", "sport", "dur",
                                    "tot_pkts", "tot_bytes", "src_bytes", "dst_bytes", "label_group", "is_cc", "state", "dir"])


@lru_cache(maxsize=16)
def host_stats(sid: str) -> pl.DataFrame:
    """Per-node activity summary (internal hosts and scored hosts)."""
    ev = events(sid)
    out = ev.group_by("src").agg(pl.len().alias("out_flows"), pl.col("src_bytes").sum().alias("bytes_out"),
                                 pl.col("dst").n_unique().alias("distinct_dst"), pl.col("avail_ts").max().alias("last_out"))
    inc = ev.group_by("dst").agg(pl.len().alias("in_flows"), pl.col("dst_bytes").sum().alias("bytes_in"),
                                 pl.col("avail_ts").max().alias("last_in"))
    n = nodes(sid)
    df = (n.join(out.rename({"src": "node_id"}), on="node_id", how="left")
           .join(inc.rename({"dst": "node_id"}), on="node_id", how="left")
           .with_columns(pl.col("out_flows", "in_flows", "bytes_out", "bytes_in", "distinct_dst").fill_null(0),
                         last_seen=pl.max_horizontal("last_out", "last_in")))
    return df.with_columns(connections=pl.col("out_flows") + pl.col("in_flows"))


def default_model() -> str:
    """The proposed TGN when its held-out predictions exist, else the first available model."""
    av = available_models()
    return "tgn" if "tgn" in av or not av else av[0]


def predictions(model: str | None = None) -> pl.DataFrame | None:
    return _predictions(model or default_model())


@lru_cache(maxsize=8)
def _predictions(model: str) -> pl.DataFrame | None:
    p = ART / "predictions" / f"heldout_{model}.parquet"
    return pl.read_parquet(p) if p.exists() else None


def available_models() -> list[str]:
    return [m for m in MODEL_LABELS if (ART / "predictions" / f"heldout_{m}.parquet").exists()]


def results() -> dict:
    return jload(ART / "metrics" / "results.json", {}) or {}


def scenario_bounds(sid: str) -> tuple[float, float]:
    ev = events(sid)
    return float(ev["avail_ts"].min()), float(ev["avail_ts"].max())


def host_scores(sid: str, model: str | None = None) -> pl.DataFrame:
    p = predictions(model)
    if p is None:
        return pl.DataFrame()
    return p.filter(pl.col("scenario_id") == sid)


def latest_tiers(sid: str, t_to: float, model: str | None = None) -> dict[int, dict]:
    """Tier of each scored host from its stored checkpoints up to t_to (max over the window)."""
    s = host_scores(sid, model)
    if s.height == 0:
        return {}
    s = s.filter(pl.col("t") <= t_to)
    out = {}
    for (nid,), g in s.group_by(["node_id"]):
        z = g["logit"].to_numpy(); lo, hi = float(g["lower"][0]), float(g["upper"][0])
        last = g.sort("t").tail(1)
        mx = float(z.max())
        out[int(nid)] = {"max_logit": mx, "last_logit": float(last["logit"][0]),
                         "tier": "malicious" if mx >= hi else "suspicious" if mx >= lo else "legitimate",
                         "lower": lo, "upper": hi}
    return out


def tier_of(z: float, lo: float, hi: float) -> str:
    return "malicious" if z >= hi else "suspicious" if z >= lo else "legitimate"


def anonymise_flows(df: pl.DataFrame, sid: str) -> list[dict]:
    n = nodes(sid).select("node_id", "pseudonym")
    d = (df.join(n.rename({"node_id": "src", "pseudonym": "src_host"}), on="src", how="left")
           .join(n.rename({"node_id": "dst", "pseudonym": "dst_host"}), on="dst", how="left"))
    cols = [c for c in ["event_id", "start_ts", "avail_ts", "src_host", "dst_host", "proto", "sport", "dport", "dur",
                        "tot_pkts", "tot_bytes", "src_bytes", "dst_bytes", "state", "dir"] if c in d.columns]
    return d.select(cols).to_dicts()


def np_float(x):
    return None if x is None or (isinstance(x, float) and not np.isfinite(x)) else float(x)
