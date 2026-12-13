"""Application readiness state (spec §24): starting -> loading dataset -> loading model ->
preparing cache -> ready | error."""
from __future__ import annotations

import threading
import time


class AppState:
    def __init__(self):
        self.state, self.detail, self.since = "starting", "", time.time()
        self.info: dict = {}
        self._lock = threading.Lock()

    def set(self, state: str, detail: str = "", **info):
        with self._lock:
            self.state, self.detail, self.since = state, detail, time.time()
            self.info.update(info)

    def snapshot(self) -> dict:
        with self._lock:
            return {"state": self.state, "detail": self.detail, "since": self.since, **self.info}


STATE = AppState()
