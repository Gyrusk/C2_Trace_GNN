"""Incident investigation (spec §20) built from stored model scores + actual flow records.

Algorithms (documented in docs/INVESTIGATION.md):
* Detection time: first checkpoint whose logit >= upper threshold (Malicious); if none, the first
  Suspicious checkpoint; if none, the highest-scoring checkpoint (status "not flagged").
* Score look-back (estimated onset of suspicious behaviour): starting at the detection checkpoint,
  walk backwards through the host's checkpoints while the logit stays >= lower threshold, tolerating
  at most GAP consecutive checkpoints below it. The earliest checkpoint of that elevated run is the
  estimated onset. Model-derived only; ground truth is never used here.
* Relevant destinations: destinations the host contacted >= MIN_REPEAT times between
  (estimated onset - LOOKBACK) and detection, ranked by contact count; each carries its first-ever
  contact time, interval regularity (CV), ports, protocols, bytes, and whether it is new since onset.
* Related hosts: other hosts that contacted a relevant destination up to detection time,
  categorised as (a) independently flagged by the model, (b) only sharing a destination.
  A shared destination alone does not establish compromise.
* Ground truth (role, reference onset, flow labels) is returned ONLY in `evaluation_overlay`.
"""
from __future__ import annotations

import hashlib
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import polars as pl

ROOT = Path(__file__).resolve().parents[2]
EVENTS = ROOT / "data" / "processed" / "events"
NODES = ROOT / "data" / "processed" / "nodes"

GAP, LOOKBACK, MIN_REPEAT, TOP_DST, TOP_REL = 2, 3600.0, 3, 8, 25


def _tier(z, lo, hi):
    return "malicious" if z >= hi else ("suspicious" if z >= lo else "legitimate")


def _cv(x: np.ndarray):
    if x.size < 2 or x.mean() <= 0:
        return None
    return float(x.std() / x.mean())


def _pseudo(nodes: pl.DataFrame, ids) -> dict:
    sub = nodes.filter(pl.col("node_id").is_in(list(ids)))
    return dict(zip(sub["node_id"].to_list(), sub["pseudonym"].to_list()))


def investigate(pred: pl.DataFrame, sid: str, node_id: int, at_ts: float | None = None) -> dict:
    """pred: held-out predictions with columns scenario_id,node_id,t,logit,lower,upper,y,role,onset_ts,fold."""
    traj = pred.filter((pl.col("scenario_id") == sid) & (pl.col("node_id") == node_id)).sort("t")
    if traj.height == 0:
        raise KeyError("no stored predictions for this host")
    lo, hi = float(traj["lower"][0]), float(traj["upper"][0])
    t, z = traj["t"].to_numpy(), traj["logit"].to_numpy()
    if at_ts is not None:
        keep = t <= at_ts
        if keep.any():
            t, z = t[keep], z[keep]
    mal = np.nonzero(z >= hi)[0]; sus = np.nonzero(z >= lo)[0]
    if mal.size:
        det, status = int(mal[0]), "malicious"
    elif sus.size:
        det, status = int(sus[0]), "suspicious"
    else:
        det, status = int(z.argmax()), "not_flagged"
    # look-back
    i, gap = det, 0
    start = det
    while i > 0:
        i -= 1
        if z[i] >= lo:
            start, gap = i, 0
        else:
            gap += 1
            if gap > GAP:
                break
    det_ts, onset_est = float(t[det]), float(t[start])

    nodes = pl.read_parquet(NODES / f"{sid}.parquet", columns=["node_id", "pseudonym", "first_seen_ts", "role"])
    host_ps = nodes.filter(pl.col("node_id") == node_id)["pseudonym"][0]
    first_seen = float(nodes.filter(pl.col("node_id") == node_id)["first_seen_ts"][0])
    ev = pl.scan_parquet(EVENTS / f"{sid}.parquet")
    hist = (ev.filter(((pl.col("src") == node_id) | (pl.col("dst") == node_id)) & (pl.col("avail_ts") <= det_ts))
              .collect().sort("avail_ts"))
    out = hist.filter(pl.col("src") == node_id)
    win = out.filter(pl.col("avail_ts") >= onset_est - LOOKBACK)
    dsts = []
    if win.height:
        g = (win.group_by("dst").agg(pl.len().alias("count"), pl.col("tot_bytes").sum().alias("bytes"),
                                     pl.col("dport").unique().sort().head(6).alias("ports"),
                                     pl.col("proto").unique().alias("protos"),
                                     pl.col("avail_ts").sort().alias("ts"))
               .filter(pl.col("count") >= MIN_REPEAT).sort("count", descending=True).head(TOP_DST))
        first_contact = out.group_by("dst").agg(pl.col("avail_ts").min().alias("first"))
        fc = dict(zip(first_contact["dst"].to_list(), first_contact["first"].to_list()))
        ps = _pseudo(nodes, g["dst"].to_list())
        for r in g.iter_rows(named=True):
            ts = np.array(r["ts"])
            iv = np.diff(ts)
            dsts.append({"node_id": int(r["dst"]), "pseudonym": ps.get(r["dst"]), "contacts": int(r["count"]),
                         "bytes": int(r["bytes"]), "ports": [p for p in r["ports"] if p is not None],
                         "protocols": r["protos"], "first_contact_ts": float(fc[r["dst"]]),
                         "new_since_onset": bool(fc[r["dst"]] >= onset_est),
                         "median_interval_s": float(np.median(iv)) if iv.size else None,
                         "interval_cv": _cv(iv),
                         "regular": bool(iv.size >= 3 and (_cv(iv) or 9) < 0.5)})
    # related hosts
    related = []
    if dsts:
        dset = [d["node_id"] for d in dsts]
        rel = (ev.filter(pl.col("dst").is_in(dset) & (pl.col("src") != node_id) & (pl.col("avail_ts") <= det_ts))
                 .group_by("src").agg(pl.len().alias("contacts"), pl.col("avail_ts").min().alias("first_ts"),
                                      pl.col("dst").unique().alias("shared"))
                 .sort("contacts", descending=True).head(TOP_REL).collect())
        flagged = (pred.filter((pl.col("scenario_id") == sid) & (pl.col("t") <= det_ts) & (pl.col("logit") >= pl.col("upper")))
                   ["node_id"].unique().to_list())
        ps = _pseudo(nodes, rel["src"].to_list())
        for r in rel.iter_rows(named=True):
            related.append({"node_id": int(r["src"]), "pseudonym": ps.get(r["src"]), "contacts": int(r["contacts"]),
                            "first_contact_ts": float(r["first_ts"]), "shared_destinations": len(r["shared"]),
                            "independently_flagged": int(r["src"]) in flagged,
                            "relationship": "flagged by model" if int(r["src"]) in flagged else "shares destination only"})
    # timeline
    tl = [{"ts": first_seen, "type": "first_observed_connection", "text": f"{host_ps} first observed in capture"}]
    for d in dsts[:5]:
        tl.append({"ts": d["first_contact_ts"], "type": "first_contact_destination",
                   "text": f"First contact with {d['pseudonym']} (later {d['contacts']} contacts in the look-back window)"})
        ts_d = out.filter(pl.col("dst") == d["node_id"])["avail_ts"].to_numpy()
        if ts_d.size >= 10:
            tl.append({"ts": float(ts_d[9]), "type": "repeated_communication",
                       "text": f"10th connection to {d['pseudonym']} observed"})
    if start < det:
        tl.append({"ts": onset_est, "type": "score_increase", "text": "Model score enters the warning band (start of elevated run)"})
    if sus.size and t[sus[0]] <= det_ts:
        tl.append({"ts": float(t[sus[0]]), "type": "suspicious_threshold", "text": "Suspicious threshold first crossed"})
    if mal.size:
        tl.append({"ts": float(t[mal[0]]), "type": "malicious_threshold", "text": "Malicious threshold crossed"})
    for r in [r for r in related if r["independently_flagged"]][:5]:
        tl.append({"ts": r["first_contact_ts"], "type": "related_host",
                   "text": f"Related host {r['pseudonym']} (also flagged) contacts a shared destination"})
    tl.sort(key=lambda e: e["ts"])
    tl.append({"ts": time.time(), "type": "investigation_opened", "text": "Investigation opened", "wallclock": True})

    traj_rows = [{"t": float(tt), "logit": float(zz), "tier": _tier(zz, lo, hi)} for tt, zz in zip(traj["t"], traj["logit"])]
    gt_host = traj["role"][0]
    overlay = {"role": gt_host, "reference_onset_ts": float(traj["onset_ts"][0]) if gt_host == "infected" else None,
               "relevant_destination_flow_labels": {}}
    if dsts:
        lab = (win.filter(pl.col("dst").is_in([d["node_id"] for d in dsts])).group_by("label_group").len())
        overlay["relevant_destination_flow_labels"] = dict(zip(lab["label_group"].to_list(), lab["len"].to_list()))
    reg = [d for d in dsts if d["regular"]]
    fmt = lambda x: datetime.fromtimestamp(x, tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S")  # noqa: E731
    lead = (f"The model score had been in the warning band since {fmt(onset_est)} ({(det_ts - onset_est) / 60:.0f} min earlier). "
            if start < det else "There was no earlier elevated score before this checkpoint. ")
    summary = (f"{host_ps} reached the {status.replace('_', ' ')} tier at {fmt(det_ts)} (capture clock). " + lead +
               f"In the look-back window the host repeatedly contacted {len(dsts)} destination(s)"
               + (f", {len(reg)} with regular intervals" if reg else "") + ". "
               f"{sum(r['independently_flagged'] for r in related)} other host(s) sharing these destinations were also flagged; "
               f"{sum(not r['independently_flagged'] for r in related)} only share a destination. "
               "These are observations supporting an investigation, not proof of compromise or of infection time.")
    iid = hashlib.sha1(f"{sid}:{node_id}:{det_ts}:{traj['fold'][0]}".encode()).hexdigest()[:12]
    return {
        "incident_id": iid, "scenario_id": sid, "host": host_ps, "node_id": node_id, "model_fold": traj["fold"][0],
        "status": status, "detection_ts": det_ts, "threat_logit": float(z[det]),
        "threat_probability": float(1 / (1 + np.exp(-z[det]))), "risk_tier": _tier(z[det], lo, hi),
        "thresholds": {"lower_logit": lo, "upper_logit": hi},
        "estimated_onset_ts": onset_est, "estimated_onset_method": f"elevated-score look-back (gap tolerance {GAP} checkpoints)",
        "first_observed_ts": first_seen, "relevant_destinations": dsts, "related_hosts": related,
        "communication_summary": {"outgoing_flows_until_detection": out.height,
                                  "incoming_flows_until_detection": hist.height - out.height,
                                  "distinct_destinations": int(out["dst"].n_unique()) if out.height else 0},
        "score_trajectory": traj_rows, "timeline": tl, "summary": summary,
        "limitations": ["Network metadata cannot prove the initial infection time.",
                        "Related hosts are not automatically infected; a shared destination is only a lead.",
                        "Timing evidence describes recorded 2011 CTU-13 traffic.",
                        "Thresholds were selected on validation scenarios and do not guarantee zero false alarms."],
        "evaluation_overlay": overlay,
    }
