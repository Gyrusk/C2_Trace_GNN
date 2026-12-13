"""Preprocess CTU-13 raw flows into clean, chronologically ordered event Parquet (spec §10).

Per scenario (processed independently, so memory stays bounded to one capture):
  1. Parse & type (ml.data.ctu13.scan).
  2. Remove, with counted reasons:
       bad_time     - unparsable StartTime
       bad_numeric  - unparsable Dur / TotPkts / TotBytes / SrcBytes
       non_ipv4     - SrcAddr or DstAddr not dotted IPv4 (ARP flows carry MAC addresses; IPv6)
       duplicate    - exact duplicate of an earlier record (all 15 original fields identical); first kept
     Broadcast / multicast IPv4 flows are KEPT (they are real observed traffic).
  3. Availability time: avail_ts = start_ts + Dur. Every flow feature (Dur, bytes, packets) is only
     known when Argus closes the bidirectional flow, so an event is usable from avail_ts onwards.
  4. Deterministic order: (avail_ts, start_ts, original_row). event_id = rank in that order.
  5. Scenario-scoped node ids (0..N-1 by first appearance in event order). Raw IPs live only in
     nodes parquet (private); the API exposes pseudonyms "Sxx-hNNNNN".
  6. Host roles from labels: infected (src of From-Botnet flows), normal_ws (src of From-Normal
     flows, non-server label), normal_server, unlabelled.
Outputs: data/processed/events/Sxx.parquet, data/processed/nodes/Sxx.parquet,
         data/manifests/preprocess_report.json
"""
from __future__ import annotations

import ipaddress
import sys
import time
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts._common import MANIFESTS, PROCESSED, RAW, load_yaml, read_json, write_json  # noqa: E402
from ml.data.ctu13 import scan, scenario_file  # noqa: E402

ORIG = ["start_ts", "Dur", "Proto", "SrcAddr", "Sport", "Dir", "DstAddr", "Dport", "State",
        "sTos", "dTos", "TotPkts", "TotBytes", "SrcBytes", "label"]
SERVER_PAT = r"(?i)(server|webserver|dns|matlab|cvut-web)"


def process(sid: str) -> dict:
    t0 = time.time()
    df = scan(scenario_file(RAW, sid)).with_row_index("orig_row").collect()
    n0 = df.height
    removed = {}
    m = df["start_ts"].is_null()
    removed["bad_time"] = int(m.sum()); df = df.filter(~m)
    m = df["Dur"].is_null() | df["TotPkts"].is_null() | df["TotBytes"].is_null() | df["SrcBytes"].is_null()
    removed["bad_numeric"] = int(m.sum()); df = df.filter(~m)
    m = ~(df["src_ipv4"] & df["dst_ipv4"])
    removed["non_ipv4"] = int(m.sum()); df = df.filter(~m)
    before = df.height
    df = df.unique(subset=ORIG, keep="first", maintain_order=True)
    removed["duplicate"] = before - df.height

    df = df.with_columns(avail_ts=pl.col("start_ts") + pl.col("Dur").clip(lower_bound=0.0))
    df = df.sort(["avail_ts", "start_ts", "orig_row"]).with_row_index("event_id")

    # scenario-scoped node ids by first appearance
    ips = pl.concat([df.select(pl.col("SrcAddr").alias("ip"), pl.col("event_id")),
                     df.select(pl.col("DstAddr").alias("ip"), pl.col("event_id"))])
    nodes = (ips.group_by("ip").agg(pl.col("event_id").min().alias("first_event"))
             .sort(["first_event", "ip"]).with_row_index("node_id"))
    nodes = nodes.with_columns(pl.col("node_id").cast(pl.Int32))
    idmap = nodes.select("ip", "node_id")
    df = (df.join(idmap.rename({"ip": "SrcAddr", "node_id": "src"}), on="SrcAddr", how="left")
            .join(idmap.rename({"ip": "DstAddr", "node_id": "dst"}), on="DstAddr", how="left"))

    # host roles from labels (ground truth, never a model input)
    inf = df.filter(pl.col("label_group") == "botnet_from").group_by("src").agg(
        pl.col("avail_ts").min().alias("first_botnet_avail_ts"),
        pl.col("start_ts").min().alias("first_botnet_start_ts"),
        pl.len().alias("n_from_botnet"))
    nor = df.filter(pl.col("label_group") == "normal_from").group_by("src").agg(
        pl.col("label").mode().first().alias("normal_label"), pl.len().alias("n_from_normal"))
    nodes = (nodes.join(inf.rename({"src": "node_id"}), on="node_id", how="left")
                  .join(nor.rename({"src": "node_id"}), on="node_id", how="left"))
    # Documentation evidence (capture README) is required in addition to the flow labels.
    doc = (read_json(MANIFESTS / "hosts_labelled.json", {}) or {}).get(sid, {}).get("readme", {})
    readme_inf = doc.get("infected_ips") or []
    readme_nor = doc.get("normal_ips") or []
    nodes = nodes.with_columns(
        role=pl.when(pl.col("n_from_botnet").is_not_null() & pl.col("ip").is_in(readme_inf)).then(pl.lit("infected"))
        .when(pl.col("n_from_botnet").is_not_null()).then(pl.lit("botnet_peer_external"))
        .when(pl.col("normal_label").is_not_null() & ~pl.col("normal_label").str.contains(SERVER_PAT)
              & pl.col("ip").is_in(readme_nor)).then(pl.lit("normal_ws"))
        .when(pl.col("normal_label").is_not_null()).then(pl.lit("normal_server"))
        .otherwise(pl.lit("unlabelled")),
        pseudonym=pl.format("{}-h{}", pl.lit(sid), pl.col("node_id").cast(pl.Utf8).str.zfill(6)),
        is_internal=pl.col("ip").map_elements(
            lambda s: ipaddress.ip_address(s) in ipaddress.ip_network("147.32.0.0/16"), return_dtype=pl.Boolean),
        first_seen_ts=pl.lit(None, dtype=pl.Float64),
    )
    first_seen = pl.concat([df.select(pl.col("src").alias("node_id"), "avail_ts"),
                            df.select(pl.col("dst").alias("node_id"), "avail_ts")]).group_by("node_id").agg(
        pl.col("avail_ts").min().alias("fs"))
    nodes = nodes.join(first_seen, on="node_id", how="left").with_columns(first_seen_ts=pl.col("fs")).drop("fs")

    events = df.select(
        pl.col("event_id").cast(pl.Int64), pl.lit(sid).alias("scenario_id"),
        "start_ts", "avail_ts", pl.col("src").cast(pl.Int32), pl.col("dst").cast(pl.Int32),
        pl.col("Proto").alias("proto"), pl.col("Dir").alias("dir"), pl.col("State").alias("state"),
        pl.col("Sport").cast(pl.Int32).alias("sport"), pl.col("Dport").cast(pl.Int32).alias("dport"),
        pl.col("Dur").alias("dur"), pl.col("TotPkts").alias("tot_pkts"), pl.col("TotBytes").alias("tot_bytes"),
        pl.col("SrcBytes").alias("src_bytes"),
        (pl.col("TotBytes") - pl.col("SrcBytes")).clip(lower_bound=0).alias("dst_bytes"),
        pl.col("label").alias("orig_label"), "label_group", "is_cc",
        (pl.col("label_group") == "botnet_from").cast(pl.Int8).alias("y_flow"),
        pl.col("orig_row").cast(pl.Int64),
    )
    (PROCESSED / "events").mkdir(parents=True, exist_ok=True)
    (PROCESSED / "nodes").mkdir(parents=True, exist_ok=True)
    events.write_parquet(PROCESSED / "events" / f"{sid}.parquet", compression="zstd", row_group_size=250_000)
    nodes.write_parquet(PROCESSED / "nodes" / f"{sid}.parquet", compression="zstd")
    roles = nodes.group_by("role").len()
    rep = {
        "scenario": sid, "original_records": n0, "retained_events": events.height, "removed": removed,
        "nodes": nodes.height, "roles": dict(zip(roles["role"].to_list(), map(int, roles["len"].to_list()))),
        "botnet_flows": int(events["y_flow"].sum()), "cc_flows": int(events["is_cc"].sum()),
        "start_ts": float(events["avail_ts"].min()), "end_ts": float(events["avail_ts"].max()),
        "seconds": round(time.time() - t0, 1),
    }
    print(f"{sid}: {n0:,} -> {events.height:,} events, removed={removed}, roles={rep['roles']} ({rep['seconds']}s)")
    return rep


def main() -> None:
    cfg = load_yaml("dataset.yaml")
    only = sys.argv[1:]
    report = read_json(MANIFESTS / "preprocess_report.json", {}) or {}
    for sid in cfg["scenarios"]:
        if only and sid not in only:
            continue
        report[sid] = process(sid)
        write_json(MANIFESTS / "preprocess_report.json", report)
    tot = {k: sum(r[k] for r in report.values()) for k in ["original_records", "retained_events", "botnet_flows", "cc_flows"]}
    print("totals:", tot)


if __name__ == "__main__":
    main()
