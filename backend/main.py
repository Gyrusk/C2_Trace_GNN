"""C2-TRACE FastAPI application. Serves /api and the built React app (frontend/dist).

Run: .venv\\Scripts\\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8765
"""
from __future__ import annotations

import sys
import threading
import time
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.api.routes import router  # noqa: E402
from backend.services import store  # noqa: E402
from backend.services.state import STATE  # noqa: E402

app = FastAPI(title="C2-TRACE API", version="1.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
app.include_router(router)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": {"error": "internal_error", "message": str(exc)[:300]}})


def warm():
    try:
        STATE.set("loading dataset", "reading manifests and host summaries")
        if not (store.MAN / "dataset_profile.json").exists():
            STATE.set("error", "dataset profile missing — run setup"); return
        for sid in store.scenarios():
            if store.valid_scenario(sid):
                store.nodes(sid)
        STATE.set("loading model", "loading held-out predictions")
        models = store.available_models()
        for m in models:
            store.predictions(m)
        bundles = sorted(p.parent.parent.name for p in (store.ART / "runs" / "tgn").glob("lofo_*/main/model_bundle.pt"))
        STATE.set("preparing cache", "warming the default scenario")
        idx = store.jload(store.ART / "demo_cache" / "case_index.json", {}) or {}
        default = idx.get("default_scenario", "S11")
        if store.valid_scenario(default):
            store.host_stats(default)
        STATE.set("ready", "", models=models, tgn_bundles=bundles,
                  results=bool(store.results()), default_scenario=default)
    except Exception as e:  # noqa: BLE001
        STATE.set("error", str(e)[:300])


@app.on_event("startup")
def _startup():
    threading.Thread(target=warm, daemon=True).start()


DIST = ROOT / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = (DIST / path).resolve()
        if path and f.is_file() and DIST in f.parents:
            return FileResponse(f)
        # index.html must not be cached: it names the hashed asset files, so a rebuilt frontend shows up on reload
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
