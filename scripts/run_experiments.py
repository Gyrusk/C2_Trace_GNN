"""Run a model over several splits (Config A, B, LOFO folds) sequentially; skips finished runs.

Usage: python scripts/run_experiments.py --models rf mlp_flow tgn --splits all
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.data.splits import all_split_names  # noqa: E402
from ml.training.common import run_dir  # noqa: E402

PY = sys.executable
SCRIPTS = Path(__file__).resolve().parent


def cmd_for(model: str, split: str, tag: str, extra: list[str]) -> list[str]:
    if model == "tgn":
        return [PY, "-X", "utf8", "-W", "ignore", str(SCRIPTS / "train_tgn.py"), "--split", split, "--tag", tag, *extra]
    if model in ("rf", "mlp_flow"):
        return [PY, "-X", "utf8", str(SCRIPTS / "train_baselines.py"), "--model", model, "--split", split, "--tag", tag, *extra]
    if model in ("sage_static", "sage_lstm"):
        return [PY, "-X", "utf8", "-W", "ignore", str(SCRIPTS / "train_graph_baselines.py"), "--model", model, "--split", split, "--tag", tag, *extra]
    raise ValueError(model)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", nargs="+", required=True)
    ap.add_argument("--splits", nargs="+", default=["all"])
    ap.add_argument("--tag", default="main")
    ap.add_argument("--extra", nargs=argparse.REMAINDER, default=[])
    a = ap.parse_args()
    splits = all_split_names() if a.splits == ["all"] else a.splits
    for m in a.models:
        for s in splits:
            if (run_dir(m, s, a.tag) / "evaluation.json").exists():
                print(f"skip {m} {s} {a.tag} (done)")
                continue
            print(f"=== {m} {s} {a.tag}", flush=True)
            r = subprocess.run(cmd_for(m, s, a.tag, a.extra), capture_output=True, text=True, encoding="utf-8")
            lines = [l for l in r.stdout.splitlines() if l.startswith("[")]
            print("\n".join(lines) or r.stdout[-2000:], flush=True)
            if r.returncode != 0:
                print("FAILED:", r.stderr[-3000:], flush=True)


if __name__ == "__main__":
    main()
