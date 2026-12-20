"""All HTTP endpoints (spec §23). Inputs validated server-side; outputs bounded and anonymised."""
from __future__ import annotations

import random
import sys
import time
from pathlib import Path
from typing import Literal

import numpy as np
import polars as pl
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import HTMLResponse, PlainTextResponse
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from backend.services import alerts  # noqa: E402
from backend.services import incidents as inc_store  # noqa: E402
from backend.services import store  # noqa: E402
from backend.services.state import STATE  # noqa: E402
from ml.investigation.investigate import investigate  # noqa: E402

router = APIRouter(prefix="/api")
ModelName = Literal["tgn", "rf", "sage_lstm", "sage_static", "mlp_flow"]


def err(code: int, kind: str, msg: str):
    raise HTTPException(status_code=code, detail={"error": kind, "message": msg})


def need_scenario(sid: str) -> str:
    if not store.valid_scenario(sid):
        err(404, "unknown_scenario", f"Scenario '{sid}' is not available")
    return sid


def need_host(hid: str) -> tuple[str, int]:
    p = store.parse_host(hid)
    if p is None:
        err(404, "unknown_host", "Host id must look like S01-h000123 and refer to an available scenario")
    sid, nid = p
    if nid >= store.nodes(sid).height:
        err(404, "unknown_host", "No such host in this scenario")
    return p


# ----------------------------------------------------------------- status / dataset
@router.get("/status")
def status():
    return STATE.snapshot()


@router.get("/dataset/summary")
def dataset_summary():
    prof = store.jload(store.MAN / "dataset_profile.json")
    pre = store.jload(store.MAN / "preprocess_report.json")
    ck = store.jload(store.MAN / "checkpoints_report.json")
    if not prof:
        err(503, "not_ready", "Dataset profile has not been generated")
    return {"profile": prof, "preprocess": pre, "checkpoints": ck,
            "manifest": store.jload(store.MAN / "dataset_manifest.json"),
            "source": dataset_cfg_source()}


def dataset_cfg_source():
    s = store.dataset_cfg()["source"]
    return {"documentation": s["documentation"], "licence": s["licence"], "base_url": s["base_url"]}


@router.get("/scenarios")
def scenarios():
    prof = {p["scenario"]: p for p in (store.jload(store.MAN / "dataset_profile.json", {}) or {}).get("scenarios", [])}
    ck = store.jload(store.MAN / "checkpoints_report.json", {}) or {}
    out = []
    for sid, meta in store.dataset_cfg()["scenarios"].items():
        p = prof.get(sid, {})
        out.append({"id": sid, "capture": meta["capture"], "family": meta["family"], "auxiliary": bool(meta.get("auxiliary")),
                    "note": meta.get("note"), "available": store.valid_scenario(sid),
                    "duration_s": p.get("duration_s"), "records": p.get("total_records"), "unique_hosts": p.get("unique_hosts"),
                    "scored_hosts": sum((ck.get(sid, {}).get("hosts") or {}).values())})
    return out


@router.get("/families")
def families():
    c = store.dataset_cfg()
    return {"families": c["families"], "notes": {s: m.get("note") for s, m in c["scenarios"].items() if m.get("note")},
            "auxiliary": ["S07"], "lofo_folds": [f for f in c["families"] if f != "Sogou"]}


@router.get("/models")
def models():
    res = store.results()
    out = []
    for m, label in store.MODEL_LABELS.items():
        r = (res.get("splits", {}).get("config_a", {}) or {}).get(m, {})
        out.append({"id": m, "label": label, "evaluated": r.get("status") == "ok",
                    "heldout_predictions": m in store.available_models(),
                    "efficiency": res.get("efficiency", {}).get(m)})
    return {"models": out, "tgn": res.get("tgn_model")}


# ----------------------------------------------------------------- graph and hosts
@router.get("/graph")
def graph(scenario: str, t_from: float | None = None, t_to: float | None = None,
          max_nodes: int = Query(120, ge=10, le=400), model: ModelName | None = None):
    sid = need_scenario(scenario)
    model = model or store.default_model()
    t0, t1 = store.scenario_bounds(sid)
    t_from = t0 if t_from is None else max(t0, t_from)
    t_to = t1 if t_to is None else min(t1, t_to)
    if t_to <= t_from:
        err(422, "bad_range", "t_to must be after t_from")
    ev = store.events(sid).filter((pl.col("avail_ts") > t_from) & (pl.col("avail_ts") <= t_to))
    n = store.nodes(sid)
    scored = set(store.host_scores(sid, model)["node_id"].unique().to_list()) if store.predictions(model) is not None else set()
    seeds = set(n.filter(pl.col("role").is_in(["infected", "normal_ws"]))["node_id"].to_list()) | scored
    touch = ev.filter(pl.col("src").is_in(list(seeds)) | pl.col("dst").is_in(list(seeds)))
    pairs = touch.group_by("src", "dst").agg(pl.len().alias("flows"), pl.col("tot_bytes").sum().alias("bytes"),
                                             pl.col("avail_ts").sort().tail(20).alias("recent"))
    partner = pl.concat([pairs.select(pl.col("dst").alias("n"), "flows").filter(~pl.col("n").is_in(list(seeds))),
                         pairs.select(pl.col("src").alias("n"), "flows").filter(~pl.col("n").is_in(list(seeds)))])
    budget = max(0, max_nodes - len(seeds))
    top = partner.group_by("n").agg(pl.col("flows").sum()).sort("flows", descending=True).head(budget)["n"].to_list()
    keep = seeds | set(top)
    pairs = pairs.filter(pl.col("src").is_in(list(keep)) & pl.col("dst").is_in(list(keep)))
    tiers = store.latest_tiers(sid, t_to, model)
    nn = n.filter(pl.col("node_id").is_in(list(keep)))
    deg = pl.concat([pairs.select(pl.col("src").alias("n"), "flows"), pairs.select(pl.col("dst").alias("n"), "flows")]) \
        .group_by("n").agg(pl.col("flows").sum())
    degm = dict(zip(deg["n"].to_list(), deg["flows"].to_list()))
    nodes_out = []
    for r in nn.iter_rows(named=True):
        t = tiers.get(r["node_id"])
        nodes_out.append({"id": r["pseudonym"], "internal": bool(r["is_internal"]), "flows": int(degm.get(r["node_id"], 0)),
                          "scored": r["node_id"] in tiers, "tier": t["tier"] if t else None,
                          "max_logit": t["max_logit"] if t else None,
                          "ground_truth": r["role"] if r["role"] in ("infected", "normal_ws") else "unlabelled"})
    ps = dict(zip(nn["node_id"].to_list(), nn["pseudonym"].to_list()))
    edges = [{"source": ps[r["src"]], "target": ps[r["dst"]], "flows": int(r["flows"]), "bytes": int(r["bytes"]),
              "recent": [float(x) for x in r["recent"]]} for r in pairs.iter_rows(named=True)]
    return {"scenario": sid, "t_from": t_from, "t_to": t_to, "scenario_start": t0, "scenario_end": t1,
            "nodes": nodes_out, "edges": edges, "model": model,
            "note": "Scored hosts are the labelled workstations evaluated by the model; other nodes are their busiest partners in the window."}


@router.get("/hosts")
def hosts(scenario: str, scope: Literal["scored", "internal", "all"] = "scored", tier: str | None = None,
          search: str | None = Query(None, max_length=32), page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
          model: ModelName | None = None):
    sid = need_scenario(scenario)
    df = store.host_stats(sid)
    tiers = store.latest_tiers(sid, store.scenario_bounds(sid)[1], model)
    if scope == "scored":
        df = df.filter(pl.col("node_id").is_in(list(tiers.keys())))
    elif scope == "internal":
        df = df.filter(pl.col("is_internal"))
    if search:
        df = df.filter(pl.col("pseudonym").str.contains(search, literal=True))
    df = df.with_columns(tier=pl.col("node_id").replace_strict({k: v["tier"] for k, v in tiers.items()}, default=None,
                                                                return_dtype=pl.Utf8))
    if tier:
        df = df.filter(pl.col("tier") == tier)
    rank = pl.col("tier").replace_strict({"malicious": 0, "suspicious": 1, "legitimate": 2}, default=3, return_dtype=pl.Int8)
    df = df.with_columns(_rank=rank).sort(["_rank", "connections"], descending=[False, True])
    total = df.height
    pg = df.slice((page - 1) * page_size, page_size)
    items = [{"id": r["pseudonym"], "connections": int(r["connections"]), "distinct_destinations": int(r["distinct_dst"]),
              "last_seen": r["last_seen"], "first_seen": r["first_seen_ts"], "tier": r["tier"],
              "flagged": r["tier"] == "malicious", "internal": bool(r["is_internal"]),
              "ground_truth": r["role"] if r["role"] in ("infected", "normal_ws") else "unlabelled"}
             for r in pg.iter_rows(named=True)]
    return {"scenario": sid, "total": total, "page": page, "page_size": page_size, "items": items}


@router.get("/hosts/{hid}")
def host_detail(hid: str, model: ModelName | None = None):
    sid, nid = need_host(hid)
    st = store.host_stats(sid).filter(pl.col("node_id") == nid).to_dicts()[0]
    sc = store.host_scores(sid, model).filter(pl.col("node_id") == nid).sort("t")
    ev = store.events(sid)
    out = ev.filter(pl.col("src") == nid)
    top = (out.group_by("dst").agg(pl.len().alias("contacts"), pl.col("src_bytes").sum().alias("bytes"),
                                   pl.col("avail_ts").sort().alias("ts"))
              .sort("contacts", descending=True).head(10))
    ps = dict(zip(store.nodes(sid)["node_id"].to_list(), store.nodes(sid)["pseudonym"].to_list())) if top.height else {}
    dests = []
    for r in top.iter_rows(named=True):
        iv = np.diff(np.array(r["ts"]))
        dests.append({"id": ps.get(r["dst"]), "contacts": int(r["contacts"]), "bytes": int(r["bytes"]),
                      "median_interval_s": float(np.median(iv)) if iv.size else None,
                      "interval_cv": float(iv.std() / iv.mean()) if iv.size > 1 and iv.mean() > 0 else None})
    ts = out["avail_ts"].sort().to_numpy()
    iat = np.diff(ts)
    dur = (ts[-1] - ts[0]) if ts.size > 1 else 0
    score = None
    if sc.height:
        lo, hi = float(sc["lower"][0]), float(sc["upper"][0])
        last = sc.tail(1)
        score = {"last_logit": float(last["logit"][0]), "max_logit": float(sc["logit"].max()),
                 "tier": store.tier_of(float(sc["logit"].max()), lo, hi), "thresholds": {"lower": lo, "upper": hi},
                 "fold": sc["fold"][0], "history": [{"t": float(t), "logit": float(z)} for t, z in zip(sc["t"], sc["logit"])]}
    return {"id": hid, "scenario": sid, "internal": bool(st["is_internal"]), "first_seen": st["first_seen_ts"],
            "last_seen": st["last_seen"], "outgoing_flows": int(st["out_flows"]), "incoming_flows": int(st["in_flows"]),
            "bytes_out": int(st["bytes_out"]), "bytes_in": int(st["bytes_in"]), "distinct_destinations": int(st["distinct_dst"]),
            "flows_per_hour": float(len(ts) / (dur / 3600)) if dur > 0 else None,
            "timing": {"median_interarrival_s": float(np.median(iat)) if iat.size else None,
                       "interarrival_cv": float(iat.std() / iat.mean()) if iat.size > 1 and iat.mean() > 0 else None},
            "top_destinations": dests, "score": score,
            "ground_truth": st["role"] if st["role"] in ("infected", "normal_ws") else "unlabelled"}


@router.get("/hosts/{hid}/timeline")
def host_timeline(hid: str, t_from: float | None = None, t_to: float | None = None,
                  page: int = Query(1, ge=1), page_size: int = Query(100, ge=1, le=500), model: ModelName | None = None):
    sid, nid = need_host(hid)
    ev = store.events(sid).filter((pl.col("src") == nid) | (pl.col("dst") == nid))
    if t_from is not None:
        ev = ev.filter(pl.col("avail_ts") >= t_from)
    if t_to is not None:
        ev = ev.filter(pl.col("avail_ts") <= t_to)
    total = ev.height
    pg = ev.sort("avail_ts").slice((page - 1) * page_size, page_size)
    sc = store.host_scores(sid, model).filter(pl.col("node_id") == nid).sort("t")
    flows = store.anonymise_flows(pg, sid)
    if sc.height:
        tt = sc["t"].to_numpy(); zz = sc["logit"].to_numpy()
        for f in flows:
            i = np.searchsorted(tt, f["avail_ts"], "left")
            f["checkpoint_t"] = float(tt[i]) if i < len(tt) else None
            f["checkpoint_logit"] = float(zz[i]) if i < len(tt) else None
    counts = (ev.with_columns(b=((pl.col("avail_ts") // 600) * 600)).group_by("b")
                .agg(pl.len().alias("flows"), (pl.col("src") == nid).sum().alias("outgoing")).sort("b"))
    return {"id": hid, "total": total, "page": page, "page_size": page_size, "flows": flows,
            "activity": [{"t": float(r["b"]), "flows": int(r["flows"]), "outgoing": int(r["outgoing"])} for r in counts.iter_rows(named=True)],
            "scores": [{"t": float(t), "logit": float(z)} for t, z in zip(sc["t"], sc["logit"])] if sc.height else [],
            "thresholds": {"lower": float(sc["lower"][0]), "upper": float(sc["upper"][0])} if sc.height else None}


@router.get("/hosts/{hid}/neighbours")
def host_neighbours(hid: str, limit: int = Query(30, ge=1, le=200), model: ModelName | None = None):
    sid, nid = need_host(hid)
    ev = store.events(sid)
    mine = ev.filter(pl.col("src") == nid)["dst"].unique()
    rel = (ev.filter(pl.col("dst").is_in(mine.implode()) & (pl.col("src") != nid))
             .group_by("src").agg(pl.len().alias("contacts"), pl.col("dst").n_unique().alias("shared"))
             .sort("shared", descending=True).head(limit))
    tiers = store.latest_tiers(sid, store.scenario_bounds(sid)[1], model)
    n = store.nodes(sid)
    ps = dict(zip(n["node_id"].to_list(), n["pseudonym"].to_list()))
    return {"id": hid, "items": [{"id": ps[r["src"]], "shared_destinations": int(r["shared"]), "contacts": int(r["contacts"]),
                                  "independently_flagged": tiers.get(r["src"], {}).get("tier") == "malicious",
                                  "relationship": "flagged by model" if tiers.get(r["src"], {}).get("tier") == "malicious" else "shares destination only"}
                                 for r in rel.iter_rows(named=True)]}


# ----------------------------------------------------------------- demo
class DemoRun(BaseModel):
    scenario: str = Field(pattern=r"^S(0[1-9]|1[0-3])$")
    start: float | None = None
    duration_s: float = Field(3600, ge=240, le=400000)
    models: list[ModelName] = ["tgn", "rf"]
    mode: Literal["replay", "fresh"] = "replay"


@router.get("/story")
def story():
    """Hero figure data: one bot's real connection rhythm vs a normal workstation (scripts/prepare_story.py)."""
    s = store.jload(store.ART / "demo_cache" / "story.json")
    if not s:
        err(503, "not_ready", "Story data not prepared (run scripts/prepare_story.py)")
    return s


@router.get("/demo/cases")
def demo_cases():
    idx = store.jload(store.ART / "demo_cache" / "case_index.json")
    if not idx:
        err(503, "not_ready", "Demo case index not prepared")
    return idx


@router.get("/demo/random")
def demo_random(seed: int | None = None):
    idx = store.jload(store.ART / "demo_cache" / "case_index.json")
    if not idx:
        err(503, "not_ready", "Demo case index not prepared")
    rnd = random.Random(seed)
    case = rnd.choice(idx["cases"])
    return case


@router.post("/demo/run")
def demo_run(req: DemoRun):
    sid = need_scenario(req.scenario)
    t0, t1 = store.scenario_bounds(sid)
    start = t0 if req.start is None else req.start
    if not (t0 <= start < t1):
        err(422, "bad_range", "start outside the capture")
    end = min(t1, start + req.duration_s)
    stages, T = [], time.time()
    stage = lambda name: stages.append({"stage": name, "ms": round((time.time() - T) * 1000, 1)})  # noqa: E731
    stage("Loading recorded network events")
    ev = store.events(sid).filter((pl.col("avail_ts") > start) & (pl.col("avail_ts") <= end))
    stage("Constructing communication history")
    n = store.nodes(sid)
    truth = {r["node_id"]: r for r in n.filter(pl.col("role").is_in(["infected", "normal_ws"])).iter_rows(named=True)}
    results = {}
    for m in req.models:
        p = store.predictions(m)
        fresh = req.mode == "fresh" and m == "tgn"
        if p is None and not fresh:
            results[m] = {"status": "unavailable"}
            continue
        if fresh:
            from backend.services.inference import fresh_scores
            stage("Retrieving temporal host representations (fresh replay from scenario start)")
            try:
                fr = fresh_scores(sid, end)
            except (FileNotFoundError, ValueError) as e:
                results[m] = {"status": "unavailable", "message": str(e)}
                continue
            sc = pl.DataFrame(fr["rows"]) if fr["rows"] else pl.DataFrame({"node_id": [], "t": [], "logit": []})
            lo, hi = fr["thresholds"]["lower_logit"], fr["thresholds"]["upper_logit"]
            src_info = {"mode": "fresh", "seconds": fr["seconds"], "events_replayed": fr["events_replayed"],
                        "device": fr["device"], "cache": fr["cache"]}
        else:
            stage(f"Retrieving recorded model results ({m})")
            sc = p.filter(pl.col("scenario_id") == sid)
            lo, hi = (float(sc["lower"][0]), float(sc["upper"][0])) if sc.height else (0, 0)
            src_info = {"mode": "replay"}
        sc = sc.filter((pl.col("t") > start) & (pl.col("t") <= end))
        hosts_out, tp, fn, fp, tn, delays = [], 0, 0, 0, 0, []
        for nid, r in truth.items():
            g = sc.filter(pl.col("node_id") == nid).sort("t")
            if g.height == 0:
                continue
            z, t = g["logit"].to_numpy(), g["t"].to_numpy()
            mal = np.nonzero(z >= hi)[0]; sus = np.nonzero(z >= lo)[0]
            flagged = mal.size > 0
            inf = r["role"] == "infected"
            onset = r["first_botnet_avail_ts"]
            if inf and onset is not None and onset > end:
                inf_active = False
            else:
                inf_active = inf
            if inf_active:
                tp += flagged; fn += (not flagged)
            else:
                fp += flagged; tn += (not flagged)
            det = float(t[mal[0]]) if flagged else None
            if flagged and inf_active:
                delays.append(det - max(start, onset or start))
            hosts_out.append({"id": r["pseudonym"], "tier": "malicious" if flagged else "suspicious" if sus.size else "legitimate",
                              "max_logit": float(z.max()), "first_malicious_t": det,
                              "first_suspicious_t": float(t[sus[0]]) if sus.size else None,
                              "ground_truth": "infected" if inf_active else ("infected (before onset)" if inf else "normal"),
                              "outcome": ("true positive" if flagged else "missed") if inf_active else ("false alarm" if flagged else "correctly clear"),
                              "checkpoints": [{"t": float(a), "logit": float(b)} for a, b in zip(t, z)]})
        results[m] = {"status": "ok", "label": store.MODEL_LABELS[m], "source": src_info,
                      "thresholds": {"lower": lo, "upper": hi}, "hosts": hosts_out,
                      "caught": tp, "missed": fn, "false_alarms": fp, "correct_clear": tn,
                      "median_detection_s": float(np.median(delays)) if delays else None}
    stage("Evaluating threat scores")
    stage("Preparing investigation results")
    return {"scenario": sid, "start": start, "end": end, "events_in_window": ev.height,
            "hosts_active": int(pl.concat([ev["src"], ev["dst"]]).n_unique()) if ev.height else 0,
            "results": results, "stages": stages, "elapsed_ms": round((time.time() - T) * 1000, 1)}


# ----------------------------------------------------------------- results
@router.get("/results")
def results():
    r = store.results()
    if not r:
        err(503, "not_ready", "No evaluation results have been compiled yet")
    return {k: r.get(k) for k in ["models", "splits", "efficiency", "tgn_model"]}


@router.get("/results/lofo")
def results_lofo():
    return store.results().get("lofo", {})


@router.get("/results/curves")
def results_curves():
    return store.results().get("curves", {})


@router.get("/results/ablations")
def results_ablations():
    return store.results().get("ablations", {})


@router.get("/results/calibration")
def results_calibration():
    return store.results().get("calibration", {})


@router.get("/results/hosts")
def results_hosts():
    return store.results().get("hosts", {})


@router.get("/results/alerts")
def results_alerts(models: str = "tgn,sage_lstm,rf"):
    """Per-computer alarm times on the LOFO test under the normal and the confirmation rule (see services/alerts.py)."""
    want = [m for m in models.split(",") if m in store.MODEL_LABELS][:5]
    out = {m: alerts.alerts(m) for m in want}
    return {m: v for m, v in out.items() if v is not None}


@router.get("/training/history")
def training_history():
    return store.results().get("training", {})


# ----------------------------------------------------------------- incidents
class InvestigateReq(BaseModel):
    host: str = Field(pattern=r"^S(0[1-9]|1[0-3])-h\d{6}$")
    at_ts: float | None = None
    model: ModelName | None = None


@router.get("/incidents")
def incidents(limit: int = Query(50, ge=1, le=500)):
    return {"items": inc_store.list_incidents(limit)}


@router.post("/incidents/investigate")
def incidents_investigate(req: InvestigateReq):
    sid, nid = need_host(req.host)
    req.model = req.model or store.default_model()
    p = store.predictions(req.model)
    if p is None:
        err(503, "not_ready", f"No held-out predictions for model {req.model}")
    try:
        res = investigate(p, sid, nid, req.at_ts)
    except KeyError:
        err(404, "not_scored", "This host has no stored model scores (only labelled workstations are scored)")
    res["model"] = req.model
    inc_store.save(res, req.model)
    return res


@router.get("/incidents/{iid}/report")
def incident_report(iid: str, format: Literal["json", "csv", "html"] = "json"):
    if not iid.isalnum() or len(iid) > 32:
        err(422, "bad_id", "Invalid incident id")
    inc = inc_store.get(iid)
    if inc is None:
        err(404, "unknown_incident", "Incident not found")
    if format == "csv":
        return PlainTextResponse(inc_store.to_csv(inc), media_type="text/csv",
                                 headers={"Content-Disposition": f'attachment; filename="incident_{iid}.csv"'})
    if format == "html":
        return HTMLResponse(inc_store.to_html(inc))
    return inc
