"""Per-computer alarm times on the leave-one-family-out test, for the v2 "one line per computer" Results view.

Same rules as the IEEE-paper analysis (report/paper analysis.py), recomputed from the stored predictions:
  * normal rule  - alarm at the first checkpoint whose logit is above the Malicious threshold;
  * confirmation - alarm once k checkpoints in a row are above the Suspicious threshold.
Thresholds come from the evaluation (chosen on validation scenarios). k is chosen on validation
scenarios only: the smallest k in 1..5 with no normal validation computer alarming, else 5.
Results for every k are returned too, so the UI can show the what-if slider, but the headline uses the
validation-chosen k. Infected computers are scored only after their infection started (y == 1).
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
import polars as pl

from . import store

FOLDS = ["Neris", "Rbot", "Virut", "DonBot/Menti", "Murlo", "NSIS.ay"]
K_GRID = [1, 2, 3, 4, 5]


def _load(model: str, fam: str) -> pl.DataFrame | None:
    p = store.ART / "runs" / model / f"lofo_{fam.replace('/', '-')}" / "main" / "predictions.parquet"
    if not p.exists():
        return None
    d = pl.read_parquet(p, columns=["scenario_id", "pseudonym", "role", "t", "y", "onset_ts", "logit", "partition"])
    d = d.filter(pl.col("role").is_in(["infected", "normal_ws"]) & ((pl.col("role") == "normal_ws") | (pl.col("y") == 1)))
    return d.sort(["partition", "scenario_id", "pseudonym", "t"])


def _hosts(d: pl.DataFrame, part: str) -> list[dict]:
    out = []
    for (scen, host), g in d.filter(pl.col("partition") == part).group_by(["scenario_id", "pseudonym"], maintain_order=True):
        out.append({"scenario": scen, "id": host, "infected": g["role"][0] == "infected",
                    "z": g["logit"].to_numpy(), "t": g["t"].to_numpy(), "onset": g["onset_ts"][0]})
    return out


def _first(z: np.ndarray, t: np.ndarray, thr: float, k: int) -> float | None:
    run = 0
    for v, ts in zip(z, t):
        run = run + 1 if v > thr else 0
        if run >= k:
            return float(ts)
    return None


def _longest(z: np.ndarray, thr: float) -> int:
    best = cur = 0
    for v in z:
        cur = cur + 1 if v > thr else 0
        best = max(best, cur)
    return best


@lru_cache(maxsize=8)
def alerts(model: str) -> dict | None:
    splits = store.results().get("splits", {})
    hosts_out, folds = [], {}
    for fam in FOLDS:
        th = (splits.get(f"lofo:{fam}", {}).get(model) or {}).get("thresholds")
        d = _load(model, fam)
        if not th or d is None:
            return None
        up, lo = th["upper_logit"], th["lower_logit"]
        val, test = _hosts(d, "val"), _hosts(d, "test")
        k_val = next((k for k in K_GRID if not any(not h["infected"] and _longest(h["z"], lo) >= k for h in val)), K_GRID[-1])
        folds[fam] = {"upper": up, "lower": lo, "k_val": k_val}
        for h in test:
            ref = h["onset"] if h["infected"] and h["onset"] is not None else float(h["t"][0])
            mins = lambda ts: None if ts is None else round((ts - ref) / 60.0, 2)   # noqa: E731
            hosts_out.append({
                "id": h["id"], "scenario": h["scenario"], "family": fam, "infected": bool(h["infected"]),
                "span_min": round((float(h["t"][-1]) - ref) / 60.0, 2),
                "normal_min": mins(_first(h["z"], h["t"], up, 1)),
                "confirm_min": [mins(_first(h["z"], h["t"], lo, k)) for k in K_GRID],
                "k_val": k_val,
            })

    def tally(pick) -> dict:
        inf = [h for h in hosts_out if h["infected"]]
        nor = [h for h in hosts_out if not h["infected"]]
        hit = [pick(h) for h in inf]
        return {"caught": sum(v is not None for v in hit), "infected": len(inf),
                "false_alarms": sum(pick(h) is not None for h in nor), "normal": len(nor),
                "median_min": float(np.median([v for v in hit if v is not None])) if any(v is not None for v in hit) else None}

    return {"model": model, "label": store.MODEL_LABELS.get(model, model), "folds": folds, "hosts": hosts_out,
            "normal_rule": tally(lambda h: h["normal_min"]),
            "confirm_rule": tally(lambda h: h["confirm_min"][h["k_val"] - 1]),
            "confirm_by_k": {str(k): tally(lambda h, i=i: h["confirm_min"][i]) for i, k in enumerate(K_GRID)}}
