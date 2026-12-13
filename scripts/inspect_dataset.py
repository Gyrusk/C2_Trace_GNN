"""Profile the raw CTU-13 flows (spec §8). Writes data/manifests/dataset_profile.{json,csv}
and data/manifests/hosts_labelled.json (infected / normal hosts per scenario with evidence).

Everything here is computed from the files on disk; nothing is hardcoded.
"""
from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts._common import MANIFESTS, RAW, load_yaml, write_json  # noqa: E402
from ml.data.ctu13 import scan, scenario_file  # noqa: E402

# Normal hosts the README describes as servers ("not so reliable") are excluded from the
# normal-workstation set; matched on the label suffix.
SERVER_HINT = re.compile(r"(?i)(server|webserver|dns|matlab|cvut-web)")


def readme_hosts(sid: str) -> dict:
    """Parse infected / normal IPs from the capture README (documentation evidence)."""
    p = RAW / sid / "docs" / "README.md"
    if not p.exists():
        return {}
    txt = p.read_text(encoding="utf-8", errors="replace")
    name = re.search(r"Probable Name:\s*(.+)", txt)
    inf = re.search(r"Infected hosts(.*?)(Normal hosts|$)", txt, re.S)
    nor = re.search(r"Normal hosts:?(.*?)(\n#|\Z)", txt, re.S)
    ips = lambda s: re.findall(r"\b\d{1,3}(?:\.\d{1,3}){3}\b", s or "")  # noqa: E731
    return {"probable_name": name.group(1).strip() if name else None,
            "infected_ips": ips(inf.group(1)) if inf else [],
            "normal_ips": ips(nor.group(1)) if nor else []}


def profile_scenario(sid: str, meta: dict) -> tuple[dict, dict]:
    f = scenario_file(RAW, sid)
    lf = scan(f)
    df = lf.collect()
    n = df.height
    malformed = {
        "start_time": int(df["start_ts"].null_count()),
        "dur": int(df["Dur"].null_count()),
        "tot_pkts": int(df["TotPkts"].null_count()),
        "tot_bytes": int(df["TotBytes"].null_count()),
        "src_bytes": int(df["SrcBytes"].null_count()),
        "sport_missing_or_unparsable": int(df["Sport"].null_count()),
        "dport_missing_or_unparsable": int(df["Dport"].null_count()),
        "src_not_ipv4": int((~df["src_ipv4"]).sum()),
        "dst_not_ipv4": int((~df["dst_ipv4"]).sum()),
        "label_missing": int(df["label"].null_count()),
    }
    end = (df["start_ts"] + df["Dur"].fill_null(0))
    lg = df.group_by("label_group").len().sort("len", descending=True)
    proto = df.group_by("Proto").len().sort("len", descending=True)
    hosts = pl.concat([df["SrcAddr"], df["DstAddr"]]).n_unique()
    inf = (df.filter(pl.col("label_group") == "botnet_from").group_by("SrcAddr").len()
           .sort("len", descending=True))
    nor = (df.filter(pl.col("label_group") == "normal_from").group_by("SrcAddr")
           .agg(pl.len(), pl.col("label").mode().first().alias("label")).sort("len", descending=True))
    normal_ws = nor.filter(~pl.col("label").str.contains(SERVER_HINT.pattern))
    first_bot = (df.filter(pl.col("label_group") == "botnet_from").group_by("SrcAddr")
                 .agg(pl.col("start_ts").min().alias("first_botnet_ts")))
    doc = readme_hosts(sid)
    prof = {
        "scenario": sid, "capture": meta["capture"], "family": meta["family"],
        "auxiliary": bool(meta.get("auxiliary", False)), "file": f.name,
        "total_records": n,
        "start_ts": float(df["start_ts"].min()), "end_ts": float(end.max()),
        "duration_s": float(end.max() - df["start_ts"].min()),
        "unique_hosts": int(hosts),
        "label_groups": dict(zip(lg["label_group"].to_list(), map(int, lg["len"].to_list()))),
        "botnet_flows": int((df["label_group"] == "botnet_from").sum()),
        "cc_flows": int(df["is_cc"].sum()),
        "protocols": dict(zip(proto["Proto"].fill_null("<null>").to_list(), map(int, proto["len"].to_list()))),
        "infected_hosts": int(inf.filter(pl.col("SrcAddr").is_in(doc.get("infected_ips", []))).height),
        "from_botnet_sources_all": inf.height,
        "normal_hosts_all": nor.height,
        "normal_workstations": int(normal_ws.filter(pl.col("SrcAddr").is_in(doc.get("normal_ips", []))).height),
        "malformed": malformed,
        "readme_probable_name": doc.get("probable_name"),
    }
    hosts_doc = {
        "infected": [{"ip": r["SrcAddr"], "from_botnet_flows": int(r["len"]),
                      "in_readme": r["SrcAddr"] in doc.get("infected_ips", [])} for r in inf.iter_rows(named=True)],
        "normal": [{"ip": r["SrcAddr"], "from_normal_flows": int(r["len"]), "label": r["label"],
                    "workstation": not bool(SERVER_HINT.search(r["label"] or "")),
                    "in_readme": r["SrcAddr"] in doc.get("normal_ips", [])} for r in nor.iter_rows(named=True)],
        "readme": doc,
        "first_botnet_ts": {r["SrcAddr"]: r["first_botnet_ts"] for r in first_bot.iter_rows(named=True)},
    }
    return prof, hosts_doc


def main() -> None:
    cfg = load_yaml("dataset.yaml")
    only = sys.argv[1:]
    profiles, hosts = [], {}
    for sid, meta in cfg["scenarios"].items():
        if only and sid not in only:
            continue
        try:
            p, h = profile_scenario(sid, meta)
        except FileNotFoundError as e:
            print(f"{sid}: missing ({e})")
            continue
        profiles.append(p)
        hosts[sid] = h
        print(f"{sid} {p['family']:<13} rows={p['total_records']:>9,} botnet={p['botnet_flows']:>7,} "
              f"cc={p['cc_flows']:>6,} infected={p['infected_hosts']} normal_ws={p['normal_workstations']} "
              f"dur={p['duration_s']/3600:.1f}h readme='{p['readme_probable_name']}'")
    totals = {k: sum(p[k] for p in profiles) for k in
              ["total_records", "botnet_flows", "cc_flows", "infected_hosts", "normal_workstations"]}
    write_json(MANIFESTS / "dataset_profile.json", {"scenarios": profiles, "totals": totals})
    write_json(MANIFESTS / "hosts_labelled.json", hosts)
    with open(MANIFESTS / "dataset_profile.csv", "w", newline="", encoding="utf-8") as fh:
        keys = ["scenario", "capture", "family", "auxiliary", "total_records", "duration_s", "unique_hosts",
                "botnet_flows", "cc_flows", "infected_hosts", "normal_workstations", "normal_hosts_all"]
        w = csv.DictWriter(fh, fieldnames=keys, extrasaction="ignore")
        w.writeheader()
        w.writerows(profiles)
    print("totals:", totals)


if __name__ == "__main__":
    main()
