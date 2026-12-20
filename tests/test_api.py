"""Backend API: shape, input validation and anonymisation. Needs processed data (skipped otherwise)."""
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(not (ROOT / "data" / "processed" / "events" / "S11.parquet").exists(),
                                reason="processed dataset not present")

IPV4 = re.compile(r"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])")


@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient

    from backend.main import app
    with TestClient(app) as c:
        yield c


def _no_ip(payload):
    txt = json.dumps(payload)
    # timestamps like 1313681975.12 are not IPs; the regex requires exactly four dotted groups
    assert not IPV4.search(txt), f"raw IPv4 address leaked: {IPV4.search(txt).group(0)}"


def test_status_and_scenarios(client):
    assert client.get("/api/status").status_code == 200
    r = client.get("/api/scenarios")
    assert r.status_code == 200


@pytest.mark.parametrize("path", [
    "/api/hosts?scenario=S11&scope=internal&page_size=50",
    "/api/graph?scenario=S11&max_nodes=60",
    "/api/hosts/S11-h000002",
    "/api/hosts/S11-h000002/timeline?page_size=100",
    "/api/hosts/S11-h000002/neighbours",
    "/api/story",
])
def test_responses_are_anonymised(client, path):
    r = client.get(path)
    assert r.status_code == 200, r.text
    _no_ip(r.json())


@pytest.mark.parametrize("path,code", [
    ("/api/hosts?scenario=S99", 404),
    ("/api/hosts?scenario=../etc", 404),
    ("/api/hosts/147.32.84.165", 404),
    ("/api/graph?scenario=S11&max_nodes=100000", 422),
])
def test_bad_inputs_are_rejected(client, path, code):
    r = client.get(path)
    assert r.status_code in (code, 422), (path, r.status_code)
    assert "error" in r.json() or "detail" in r.json()


def test_investigate_validates_host(client):
    r = client.post("/api/incidents/investigate", json={"host": "../../secret"})
    assert r.status_code == 422


def test_no_command_or_file_endpoints():
    from backend.main import app
    paths = {getattr(r, "path", "") for r in app.routes}
    assert not any(k in p for p in paths for k in ("exec", "shell", "file", "download", "upload"))


def test_results_alerts_match_lofo_counts(client):
    """The per-computer alarm view must agree with the stored LOFO evaluation (normal rule) and cover 34 + 35 computers."""
    r = client.get("/api/results/alerts?models=tgn,sage_lstm,rf")
    assert r.status_code == 200
    data = r.json()
    _no_ip(data)
    lofo = client.get("/api/results/lofo").json()
    for m, a in data.items():
        tp = sum(int(f["detected"].split("/")[0]) for f in lofo[m]["folds"].values() if f["status"] == "ok")
        fp = sum(int(f["false_positive_hosts"].split("/")[0]) for f in lofo[m]["folds"].values() if f["status"] == "ok")
        assert (a["normal_rule"]["caught"], a["normal_rule"]["false_alarms"]) == (tp, fp)
        assert a["normal_rule"]["infected"] == 34 and a["normal_rule"]["normal"] == 35
        assert all(1 <= f["k_val"] <= 5 for f in a["folds"].values())
