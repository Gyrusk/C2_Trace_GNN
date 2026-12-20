"""Pack the generated files the app needs into one zip, for a laptop that should not download or train.

Contents: every git-ignored file under data/processed (events, nodes, checkpoints) and under
artifacts/runs, artifacts/predictions and artifacts/demo_cache (model weights, held-out predictions,
demo cache). Not included: the raw CTU-13 download (data/raw), the raw-IP host manifest, logs and the
local incidents database. Everything else the app reads (metrics JSON, manifests) is already in git.

Usage:  .venv\\Scripts\\python.exe -X utf8 scripts\\make_prepared_bundle.py [--out build\\c2trace-prepared-v1.zip]
Then put the printed SHA-256 into scripts/fetch_prepared.py and upload the zip as a GitHub release asset.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIRS = ["data/processed", "artifacts/runs", "artifacts/predictions", "artifacts/demo_cache"]


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="build/c2trace-prepared-v1.zip")
    a = ap.parse_args()
    files = sorted(set(git("ls-files", "--others", "--ignored", "--exclude-standard", *DIRS).split("\n")) - {""})
    if not any(f.startswith("data/processed/events/") for f in files):
        raise SystemExit("data/processed/events is empty: run setup with -Data -Train first")
    out = ROOT / a.out
    out.parent.mkdir(parents=True, exist_ok=True)
    manifest = {"commit": git("rev-parse", "HEAD").strip(), "files": {}}
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in files:
            p = ROOT / f
            manifest["files"][f] = {"bytes": p.stat().st_size, "sha256": sha256(p)}
            z.write(p, f)
        z.writestr("bundle_manifest.json", json.dumps(manifest, indent=1))
    total = sum(v["bytes"] for v in manifest["files"].values())
    print(f"{len(files)} files, {total / 1e6:.1f} MB unpacked -> {out} ({out.stat().st_size / 1e6:.1f} MB)")
    print(f"SHA-256 {sha256(out)}")


if __name__ == "__main__":
    main()
