"""Causal host-level checkpoint features (spec §11) + checkpoint table (spec §12, §17).

Checkpoints: every `interval_s` seconds on a grid from the scenario's first event; a checkpoint
(host, t) exists for an eligible host (infected / normal_ws) if the host has >= 1 event with
avail_ts in (t - interval_s, t]. All features use only events with avail_ts <= t.

FEATURE_REGISTRY documents every feature (name, group, definition). Group `beacon` is the
beacon-timing group removed by the ablation.
"""
from __future__ import annotations

import numpy as np
import polars as pl

S, L = 300.0, 3600.0  # short / long window (configs/default.yaml host_features)

FEATURE_REGISTRY: list[dict] = [
    # volume / activity
    {"name": "out_cnt_5m", "group": "volume", "def": "log1p(# outgoing flows in last 5 min)"},
    {"name": "out_cnt_60m", "group": "volume", "def": "log1p(# outgoing flows in last 60 min)"},
    {"name": "in_cnt_5m", "group": "volume", "def": "log1p(# incoming flows in last 5 min)"},
    {"name": "in_cnt_60m", "group": "volume", "def": "log1p(# incoming flows in last 60 min)"},
    {"name": "out_bytes_5m", "group": "volume", "def": "log1p(total bytes of outgoing flows, 5 min)"},
    {"name": "out_bytes_60m", "group": "volume", "def": "log1p(total bytes of outgoing flows, 60 min)"},
    {"name": "out_pkts_60m", "group": "volume", "def": "log1p(total packets of outgoing flows, 60 min)"},
    {"name": "mean_dur_60m", "group": "volume", "def": "log1p(mean duration of outgoing flows, 60 min)"},
    {"name": "bytes_per_pkt_60m", "group": "volume", "def": "log1p(out bytes / out packets, 60 min)"},
    {"name": "noreply_frac_60m", "group": "volume", "def": "fraction of outgoing flows with 0 destination bytes, 60 min"},
    {"name": "udp_frac_60m", "group": "volume", "def": "fraction of outgoing flows that are UDP, 60 min"},
    {"name": "icmp_frac_60m", "group": "volume", "def": "fraction of outgoing flows that are ICMP, 60 min"},
    # destinations
    {"name": "distinct_dst_5m", "group": "destination", "def": "log1p(# distinct destinations, 5 min)"},
    {"name": "distinct_dst_60m", "group": "destination", "def": "log1p(# distinct destinations, 60 min)"},
    {"name": "distinct_dport_60m", "group": "destination", "def": "log1p(# distinct destination ports, 60 min)"},
    {"name": "dst_diversity_60m", "group": "destination", "def": "distinct destinations / outgoing flows, 60 min"},
    # history
    {"name": "cum_out_cnt", "group": "history", "def": "log1p(# outgoing flows since scenario start)"},
    {"name": "cum_distinct_dst", "group": "history", "def": "log1p(# distinct destinations since scenario start)"},
    {"name": "time_since_last_out", "group": "history", "def": "log1p(seconds since previous outgoing flow)"},
    {"name": "freq_change", "group": "history", "def": "log((out_5m+1)/(out_60m/12+1)): recent vs hourly rate"},
    # beacon timing (ablation group)
    {"name": "iat_mean_60m", "group": "beacon", "def": "log1p(mean inter-arrival of outgoing flows, 60 min)"},
    {"name": "iat_cv_60m", "group": "beacon", "def": "std/mean of outgoing inter-arrival times, 60 min"},
    {"name": "top_dst_share_60m", "group": "beacon", "def": "share of outgoing flows to the most-contacted destination, 60 min"},
    {"name": "top_dst_cnt_60m", "group": "beacon", "def": "log1p(# flows to the most-contacted destination, 60 min)"},
    {"name": "top_dst_iat_cv_60m", "group": "beacon", "def": "CV of intervals between contacts to the top destination (periodicity), 60 min"},
    {"name": "repeat_dst_frac_60m", "group": "beacon", "def": "share of outgoing flows to destinations contacted >= 3 times, 60 min"},
]
FEATURE_NAMES = [f["name"] for f in FEATURE_REGISTRY]


def feature_index(drop_groups: list[str] | None = None) -> list[int]:
    drop = set(drop_groups or [])
    return [i for i, f in enumerate(FEATURE_REGISTRY) if f["group"] not in drop]


def _cv(x: np.ndarray) -> float:
    if x.size < 2:
        return 0.0
    m = x.mean()
    return float(x.std() / m) if m > 0 else 0.0


def host_checkpoint_features(out_ts, out_dst, out_dport, out_bytes, out_pkts, out_dur, out_dbytes, out_proto,
                             in_ts, grid: np.ndarray) -> np.ndarray:
    """Compute features for each t in grid. Arrays are sorted by ts. Strictly uses ts <= t."""
    F = np.zeros((len(grid), len(FEATURE_NAMES)), dtype=np.float32)
    # cumulative distinct destinations: time each destination is first contacted
    if out_ts.size:
        _, first_idx = np.unique(out_dst, return_index=True)
        first_contact = np.sort(out_ts[first_idx])
    else:
        first_contact = np.array([])
    for k, t in enumerate(grid):
        e = np.searchsorted(out_ts, t, "right")
        s5 = np.searchsorted(out_ts, t - S, "right")
        s60 = np.searchsorted(out_ts, t - L, "right")
        ie = np.searchsorted(in_ts, t, "right")
        n5, n60 = e - s5, e - s60
        row = {}
        row["out_cnt_5m"] = np.log1p(n5)
        row["out_cnt_60m"] = np.log1p(n60)
        row["in_cnt_5m"] = np.log1p(ie - np.searchsorted(in_ts, t - S, "right"))
        row["in_cnt_60m"] = np.log1p(ie - np.searchsorted(in_ts, t - L, "right"))
        row["out_bytes_5m"] = np.log1p(out_bytes[s5:e].sum()) if n5 else 0.0
        row["cum_out_cnt"] = np.log1p(e)
        row["cum_distinct_dst"] = np.log1p(np.searchsorted(first_contact, t, "right"))
        row["time_since_last_out"] = np.log1p(t - out_ts[e - 1]) if e else np.log1p(L * 24)
        row["freq_change"] = np.log((n5 + 1) / (n60 / 12 + 1))
        row["distinct_dst_5m"] = np.log1p(np.unique(out_dst[s5:e]).size) if n5 else 0.0
        if n60:
            sl = slice(s60, e)
            b, p = out_bytes[sl], out_pkts[sl]
            dsts = out_dst[sl]
            row["out_bytes_60m"] = np.log1p(b.sum())
            row["out_pkts_60m"] = np.log1p(p.sum())
            row["mean_dur_60m"] = np.log1p(out_dur[sl].mean())
            row["bytes_per_pkt_60m"] = np.log1p(b.sum() / max(p.sum(), 1))
            row["noreply_frac_60m"] = float((out_dbytes[sl] == 0).mean())
            pr = out_proto[sl]
            row["udp_frac_60m"] = float((pr == 1).mean())
            row["icmp_frac_60m"] = float((pr == 2).mean())
            u, cnt = np.unique(dsts, return_counts=True)
            row["distinct_dst_60m"] = np.log1p(u.size)
            row["distinct_dport_60m"] = np.log1p(np.unique(out_dport[sl]).size)
            row["dst_diversity_60m"] = u.size / n60
            ts = out_ts[sl]
            iat = np.diff(ts)
            row["iat_mean_60m"] = np.log1p(iat.mean()) if iat.size else 0.0
            row["iat_cv_60m"] = _cv(iat)
            top = u[cnt.argmax()]
            row["top_dst_share_60m"] = cnt.max() / n60
            row["top_dst_cnt_60m"] = np.log1p(cnt.max())
            row["top_dst_iat_cv_60m"] = _cv(np.diff(ts[dsts == top]))
            rep = set(u[cnt >= 3].tolist())
            row["repeat_dst_frac_60m"] = float(cnt[cnt >= 3].sum() / n60) if rep else 0.0
        F[k] = [row.get(n, 0.0) for n in FEATURE_NAMES]
    return F


PROTO_CODE = {"tcp": 0, "udp": 1, "icmp": 2}


def build_checkpoints(events: pl.DataFrame, nodes: pl.DataFrame, sid: str, interval_s: float = 120.0,
                      roles=("infected", "normal_ws")) -> tuple[pl.DataFrame, np.ndarray]:
    """Return (checkpoint table, feature matrix) for one scenario."""
    elig = nodes.filter(pl.col("role").is_in(list(roles))).select(
        "node_id", "role", "pseudonym", "first_botnet_avail_ts")
    t0 = float(events["avail_ts"].min())
    t_end = float(events["avail_ts"].max())
    grid_all = t0 + interval_s * np.arange(1, int(np.ceil((t_end - t0) / interval_s)) + 1)
    rows, feats = [], []
    for h in elig.iter_rows(named=True):
        nid = h["node_id"]
        out = events.filter(pl.col("src") == nid).select("avail_ts", "dst", "dport", "tot_bytes", "src_bytes",
                                                          "tot_pkts", "dur", "dst_bytes", "proto")
        inc = events.filter(pl.col("dst") == nid).select("avail_ts")
        out_ts = out["avail_ts"].to_numpy()
        in_ts = inc["avail_ts"].to_numpy()
        all_ts = np.sort(np.concatenate([out_ts, in_ts]))
        # active grid points: >= 1 event in (t - interval, t]
        hi = np.searchsorted(all_ts, grid_all, "right")
        lo = np.searchsorted(all_ts, grid_all - interval_s, "right")
        grid = grid_all[hi > lo]
        if grid.size == 0:
            continue
        proto = out["proto"].replace_strict(PROTO_CODE, default=3, return_dtype=pl.Int8).to_numpy()
        F = host_checkpoint_features(
            out_ts, out["dst"].to_numpy(), out["dport"].fill_null(-1).to_numpy(),
            out["src_bytes"].to_numpy().astype(np.float64), out["tot_pkts"].to_numpy().astype(np.float64),
            out["dur"].to_numpy(), out["dst_bytes"].to_numpy(), proto, in_ts, grid)
        onset = h["first_botnet_avail_ts"]
        if h["role"] == "infected":
            y = np.where(grid >= onset, 1, -1)
        else:
            y = np.zeros(grid.size, dtype=int)
        rows.append(pl.DataFrame({
            "scenario_id": sid, "node_id": np.full(grid.size, nid, dtype=np.int32), "pseudonym": h["pseudonym"],
            "role": h["role"], "t": grid, "y": y.astype(np.int8),
            "onset_ts": np.full(grid.size, onset if onset is not None else np.nan),
        }))
        feats.append(F)
    if not rows:
        return pl.DataFrame(), np.zeros((0, len(FEATURE_NAMES)), np.float32)
    return pl.concat(rows), np.concatenate(feats)
