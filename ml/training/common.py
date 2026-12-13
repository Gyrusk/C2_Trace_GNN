"""Shared helpers: loading checkpoints, assembling predictions, saving runs."""
from __future__ import annotations

import hashlib
import json
import platform
import time
from pathlib import Path

import numpy as np
import polars as pl
import torch

ROOT = Path(__file__).resolve().parents[2]
PROCESSED = ROOT / "data" / "processed"
ART = ROOT / "artifacts"


def load_checkpoints(scenarios: list[str]) -> pl.DataFrame:
    dfs = [pl.read_parquet(PROCESSED / "checkpoints" / f"{s}.parquet") for s in scenarios
           if (PROCESSED / "checkpoints" / f"{s}.parquet").exists()]
    return pl.concat(dfs) if dfs else pl.DataFrame()


def partition_frame(split: dict) -> dict[str, list[str]]:
    return {"train": split["train"], "val": split["val"], "test": split["test"], "aux": split["auxiliary"]}


def device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def hardware() -> dict:
    d = {"platform": platform.platform(), "python": platform.python_version(), "torch": torch.__version__,
         "cpu": platform.processor()}
    if torch.cuda.is_available():
        d["gpu"] = torch.cuda.get_device_name(0)
    return d


def set_seed(seed: int) -> None:
    np.random.seed(seed)
    torch.manual_seed(seed)


def run_dir(model: str, split: str, tag: str = "main") -> Path:
    p = ART / "runs" / model / split.replace(":", "_").replace("/", "-") / tag
    p.mkdir(parents=True, exist_ok=True)
    return p


def save_run(path: Path, pred: pl.DataFrame, evaluation: dict, meta: dict) -> None:
    pred.write_parquet(path / "predictions.parquet")
    with open(path / "evaluation.json", "w", encoding="utf-8") as f:
        json.dump(evaluation, f, indent=1, default=float)
    meta = dict(meta)
    meta["saved_utc"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with open(path / "meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1, default=str)


def file_sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


class PeakMem:
    """Peak process RSS (CPU) and CUDA memory during a block."""
    def __enter__(self):
        import psutil
        self.proc = psutil.Process()
        self.start = self.proc.memory_info().rss
        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
        self.t0 = time.time()
        return self

    def __exit__(self, *a):
        self.seconds = time.time() - self.t0
        self.rss_mb = self.proc.memory_info().rss / 2**20
        self.cuda_peak_mb = torch.cuda.max_memory_allocated() / 2**20 if torch.cuda.is_available() else 0.0
