"""Pick the data for the Story page's hero figure ("the rhythm of a bot") and write artifacts/demo_cache/story.json.

Selection rule (stated on the page): among infected hosts that the held-out TGN flagged as Malicious, take the
(host, destination) pair with at least MIN_CONTACTS contacts and the lowest coefficient of variation of the time
between contacts. The figure shows WINDOW_S of that host's outgoing connections from its first contact with that
destination, a normal workstation from the same recording over the same window, and both hosts' stored TGN scores.
It is an illustration of the most regular case, not a typical one; the Results page has the full evaluation.
"""
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
MIN_CONTACTS, WINDOW_S, MAX_TICKS = 30, 3600.0, 6000


def main():
    pred = pl.read_parquet(ROOT / "artifacts" / "predictions" / "heldout_tgn.parquet")
    flagged = (pred.filter(pl.col("role") == "infected").group_by("scenario_id", "node_id")
               .agg((pl.col("logit") >= pl.col("upper")).any().alias("hit")).filter(pl.col("hit")))
    cands = []
    for sid in sorted(flagged["scenario_id"].unique().to_list()):
        hosts = flagged.filter(pl.col("scenario_id") == sid)["node_id"].to_list()
        ev = pl.read_parquet(ROOT / "data" / "processed" / "events" / f"{sid}.parquet", columns=["src", "dst", "avail_ts"])
        for h in hosts:
            out = ev.filter(pl.col("src") == h).sort("avail_ts")
            for (dst,), g in out.group_by(["dst"]):
                if g.height < MIN_CONTACTS:
                    continue
                d = np.diff(g["avail_ts"].to_numpy())
                d = d[d > 0.5]   # simultaneous flows count as one check-in
                if d.size < MIN_CONTACTS - 1:
                    continue
                cands.append((float(d.std() / d.mean()), sid, int(h), int(dst), int(g.height), float(np.median(d))))
    cands.sort()
    cv, sid, h, dst, n, med = cands[0]
    print("top candidates:", [(round(c[0], 3), c[1], c[4], round(c[5], 1)) for c in cands[:5]])

    nodes = pl.read_parquet(ROOT / "data" / "processed" / "nodes" / f"{sid}.parquet")
    ps = dict(zip(nodes["node_id"].to_list(), nodes["pseudonym"].to_list()))
    ev = pl.read_parquet(ROOT / "data" / "processed" / "events" / f"{sid}.parquet", columns=["src", "dst", "avail_ts"])
    pair = ev.filter((pl.col("src") == h) & (pl.col("dst") == dst)).sort("avail_ts")
    sp = pred.filter(pl.col("scenario_id") == sid)
    hb = sp.filter(pl.col("node_id") == h).sort("t")
    onset = float(hb["onset_ts"][0])
    # start just before the bot's first labelled malicious connection so the alert itself is in view
    t0 = min(float(pair["avail_ts"][0]), onset, float(hb["t"][0])) - 120
    t1 = t0 + WINDOW_S
    first_mal = hb.filter(pl.col("logit") >= pl.col("upper"))["t"]
    first_mal = float(first_mal[0]) - t0 if first_mal.len() else None
    normals = sp.filter(pl.col("role") == "normal_ws").group_by("node_id").agg(pl.len().alias("n")).sort("n", descending=True)
    # the normal workstation with the most outgoing connections in the window (the busiest, hardest comparison)
    cnt = ev.filter(pl.col("src").is_in(normals["node_id"].to_list()) & (pl.col("avail_ts") > t0) & (pl.col("avail_ts") <= t1)) \
        .group_by("src").agg(pl.len().alias("n")).sort("n", descending=True)
    nh = int(cnt["src"][0])

    def ticks(node, only_dst=None):
        q = ev.filter((pl.col("src") == node) & (pl.col("avail_ts") > t0) & (pl.col("avail_ts") <= t1))
        if only_dst is not None:
            q = q.filter(pl.col("dst") == only_dst)
        x = q["avail_ts"].to_numpy() - t0
        if x.size > MAX_TICKS:
            x = np.sort(np.random.default_rng(0).choice(x, MAX_TICKS, replace=False))
        return [round(float(v), 2) for v in x]

    def scores(node):
        s = sp.filter((pl.col("node_id") == node) & (pl.col("t") > t0) & (pl.col("t") <= t1)).sort("t")
        return [{"t": round(float(t - t0), 1), "logit": round(float(z), 3)} for t, z in zip(s["t"], s["logit"])]

    thr = sp.select("lower", "upper").row(0)
    out = {
        "rule": __doc__.strip().split("\n\n")[1].replace("\n", " "),
        "scenario": sid, "family": json.load(open(ROOT / "configs" / "families.json")).get(sid) if (ROOT / "configs" / "families.json").exists() else None,
        "window_s": WINDOW_S, "t0": t0, "onset": round(onset - t0, 1), "first_malicious": None if first_mal is None else round(first_mal, 1),
        "bot": {"id": ps[h], "c2": ps[dst], "contacts_total": n, "median_interval_s": round(med, 1), "interval_cv": round(cv, 3),
                "to_c2": ticks(h, dst), "all": ticks(h), "scores": scores(h)},
        "normal": {"id": ps[nh], "all": ticks(nh), "scores": scores(nh)},
        "thresholds": {"lower": float(thr[0]), "upper": float(thr[1])},
    }
    p = ROOT / "artifacts" / "demo_cache" / "story.json"
    p.write_text(json.dumps(out))
    print("wrote", p, out["scenario"], out["bot"]["id"], "->", out["bot"]["c2"], f"cv={cv:.3f} median={med:.1f}s",
          "bot ticks", len(out["bot"]["all"]), "c2 ticks", len(out["bot"]["to_c2"]), "normal", out["normal"]["id"], len(out["normal"]["all"]))


if __name__ == "__main__":
    main()
