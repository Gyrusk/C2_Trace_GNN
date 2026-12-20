"""Install the prepared files (processed flows + trained models) instead of downloading CTU-13 and training.

Default: download the zip from the project's GitHub release. With --zip, use a copy you already have
(e.g. from a USB stick). The zip's SHA-256 is checked before anything is unpacked, and only paths under
data/processed and artifacts/{runs,predictions,demo_cache} are written.

Usage:  .venv\\Scripts\\python.exe -X utf8 scripts\\fetch_prepared.py [--zip PATH] [--force]
"""
from __future__ import annotations

import argparse
import hashlib
import sys
import zipfile
from pathlib import Path, PurePosixPath

import truststore

truststore.inject_into_ssl()

import requests  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
URL = "https://github.com/Gyrusk/C2_Trace_GNN/releases/download/data-v1/c2trace-prepared-v1.zip"
SHA256 = "eeef1a1aea70ab5a852beb7656379e2688e1b978c3662eae0510ffe26334a9b7"
ALLOWED = ("data/processed/", "artifacts/runs/", "artifacts/predictions/", "artifacts/demo_cache/")


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def download(dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(".part")
    with requests.get(URL, stream=True, timeout=60) as r:
        r.raise_for_status()
        total, done = int(r.headers.get("content-length", 0)), 0
        with part.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
                done += len(chunk)
                if total:
                    print(f"\r  {done / 1e6:7.1f} / {total / 1e6:.1f} MB", end="", flush=True)
    print()
    part.replace(dest)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", help="use this local copy of c2trace-prepared-v1.zip instead of downloading")
    ap.add_argument("--force", action="store_true", help="overwrite existing processed data and models")
    a = ap.parse_args()

    if any((ROOT / "data/processed/events").glob("*.parquet")) and not a.force:
        print("data/processed/events already has files; nothing done (use --force to overwrite).")
        return
    z = Path(a.zip) if a.zip else ROOT / "build" / "c2trace-prepared-v1.zip"
    if not z.exists():
        print(f"Downloading {URL}")
        download(z)
    print("Checking SHA-256 ...")
    got = sha256(z)
    if got != SHA256:
        sys.exit(f"SHA-256 mismatch for {z}\n  expected {SHA256}\n  got      {got}\nDelete the file and try again.")
    with zipfile.ZipFile(z) as zf:
        names = [n for n in zf.namelist() if not n.endswith("/") and n != "bundle_manifest.json"]
        for n in names:
            pp = PurePosixPath(n)
            if pp.is_absolute() or ".." in pp.parts or not n.startswith(ALLOWED):
                sys.exit(f"unexpected path in zip: {n}")
        for i, n in enumerate(names, 1):
            zf.extract(n, ROOT)
            print(f"\r  unpacked {i}/{len(names)}", end="", flush=True)
    print(f"\nInstalled {len(names)} prepared files. Start the app with run.ps1 / run.sh")


if __name__ == "__main__":
    main()
