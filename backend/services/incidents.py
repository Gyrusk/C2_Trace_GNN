"""Incident storage (SQLite) and report export (JSON / CSV / print-friendly HTML)."""
from __future__ import annotations

import csv
import html
import io
import json
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DB = ROOT / "artifacts" / "app.sqlite"
_lock = threading.Lock()


def _conn():
    DB.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB, check_same_thread=False)
    c.execute("""CREATE TABLE IF NOT EXISTS incidents(
        incident_id TEXT PRIMARY KEY, scenario_id TEXT, host TEXT, status TEXT, risk_tier TEXT,
        detection_ts REAL, created REAL, model TEXT, body TEXT)""")
    return c


def save(inc: dict, model: str = "tgn") -> None:
    with _lock, _conn() as c:
        c.execute("INSERT OR REPLACE INTO incidents VALUES (?,?,?,?,?,?,?,?,?)",
                  (inc["incident_id"], inc["scenario_id"], inc["host"], inc["status"], inc["risk_tier"],
                   inc["detection_ts"], time.time(), model, json.dumps(inc)))


def list_incidents(limit: int = 100) -> list[dict]:
    with _lock, _conn() as c:
        rows = c.execute("SELECT incident_id, scenario_id, host, status, risk_tier, detection_ts, created, model "
                         "FROM incidents ORDER BY created DESC LIMIT ?", (limit,)).fetchall()
    keys = ["incident_id", "scenario_id", "host", "status", "risk_tier", "detection_ts", "created", "model"]
    return [dict(zip(keys, r)) for r in rows]


def get(iid: str) -> dict | None:
    with _lock, _conn() as c:
        r = c.execute("SELECT body FROM incidents WHERE incident_id=?", (iid,)).fetchone()
    return json.loads(r[0]) if r else None


def ts(x: float | None) -> str:
    if x is None:
        return "—"
    return datetime.fromtimestamp(x, tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def to_csv(inc: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["section", "time", "type_or_host", "detail"])
    for e in inc["timeline"]:
        w.writerow(["timeline", ts(e["ts"]) if not e.get("wallclock") else "now", e["type"], e["text"]])
    for d in inc["relevant_destinations"]:
        w.writerow(["destination", ts(d["first_contact_ts"]), d["pseudonym"],
                    f"contacts={d['contacts']} bytes={d['bytes']} ports={d['ports']} cv={d['interval_cv']}"])
    for r in inc["related_hosts"]:
        w.writerow(["related_host", ts(r["first_contact_ts"]), r["pseudonym"], f"{r['relationship']}; contacts={r['contacts']}"])
    for p in inc["score_trajectory"]:
        w.writerow(["score", ts(p["t"]), p["tier"], f"logit={p['logit']:.4f}"])
    return buf.getvalue()


def to_html(inc: dict) -> str:
    e = html.escape
    rows_tl = "".join(f"<tr><td class=m>{'now' if x.get('wallclock') else ts(x['ts'])}</td><td>{e(x['type'].replace('_', ' '))}</td><td>{e(x['text'])}</td></tr>" for x in inc["timeline"])
    rows_d = "".join(f"<tr><td class=m>{e(d['pseudonym'] or '')}</td><td class=r>{d['contacts']}</td><td class=r>{d['bytes']:,}</td>"
                     f"<td class=m>{e(','.join(map(str, d['ports'])))}</td><td class=m>{ts(d['first_contact_ts'])}</td>"
                     f"<td class=r>{'' if d['interval_cv'] is None else f'{d['interval_cv']:.2f}'}</td><td>{'yes' if d['new_since_onset'] else 'no'}</td></tr>"
                     for d in inc["relevant_destinations"])
    rows_r = "".join(f"<tr><td class=m>{e(r['pseudonym'] or '')}</td><td>{e(r['relationship'])}</td><td class=r>{r['contacts']}</td>"
                     f"<td class=m>{ts(r['first_contact_ts'])}</td></tr>" for r in inc["related_hosts"])
    lim = "".join(f"<li>{e(x)}</li>" for x in inc["limitations"])
    return f"""<!doctype html><html><head><meta charset=utf-8><title>C2-TRACE incident {e(inc['incident_id'])}</title>
<style>body{{font:14px/1.5 'IBM Plex Sans',system-ui,sans-serif;color:#202723;max-width:900px;margin:32px auto;padding:0 24px}}
h1{{font-size:24px;margin:0 0 4px}}h2{{font-size:16px;margin:28px 0 8px;border-bottom:1px solid #D9DFD9;padding-bottom:4px}}
table{{border-collapse:collapse;width:100%;font-size:13px}}td,th{{border-bottom:1px solid #EBEEEA;padding:4px 6px;text-align:left;vertical-align:top}}
.m{{font-family:'IBM Plex Mono',ui-monospace,monospace;font-size:12px}}.r{{text-align:right}}.muted{{color:#59635D}}
@media print{{body{{margin:0}}}}</style></head><body>
<p class=muted>C2-TRACE incident report · generated {ts(time.time())} UTC</p>
<h1>Incident {e(inc['incident_id'])} — {e(inc['host'])}</h1>
<p>Scenario {e(inc['scenario_id'])} · model fold {e(inc['model_fold'])} · status <b>{e(inc['status'])}</b> · tier <b>{e(inc['risk_tier'])}</b>
 · detection {ts(inc['detection_ts'])} · logit {inc['threat_logit']:.3f}</p>
<p>{e(inc['summary'])}</p>
<p class=muted>Estimated onset (model-derived): {ts(inc['estimated_onset_ts'])} — {e(inc['estimated_onset_method'])}. Timestamps are 2011 capture clock.</p>
<h2>Timeline</h2><table><tr><th>Time</th><th>Event</th><th>Detail</th></tr>{rows_tl}</table>
<h2>Relevant destinations</h2><table><tr><th>Destination</th><th class=r>Contacts</th><th class=r>Bytes</th><th>Ports</th><th>First contact</th><th class=r>Interval CV</th><th>New since onset</th></tr>{rows_d}</table>
<h2>Related hosts</h2><table><tr><th>Host</th><th>Relationship</th><th class=r>Contacts</th><th>First contact</th></tr>{rows_r}</table>
<h2>Limitations</h2><ul>{lim}</ul></body></html>"""
