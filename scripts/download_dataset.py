"""Robust CTU-13 downloader.

Modes
-----
scenario (default)
    For each official capture directory CTU-Malware-Capture-Botnet-42..54, list
    ``detailed-bidirectional-flow-labels/`` and download the labelled ``*.binetflow``
    file plus the capture README text. No executables, pcaps or zip files are
    ever requested. Filenames are discovered from the server index, not guessed.
archive
    Download the complete CTU-13-Dataset.tar.bz2 (~1.9 GB), verify that the bzip2
    stream decompresses end-to-end, then use extract_dataset.py. Falls back to
    scenario mode if the archive fails repeatedly.

Features: existing-file check, disk-space check, progress bar, HTTP Range resume,
``.part`` temp files, retries with timeouts, size verification, SHA-256 recorded in
``data/manifests/downloads.json``.

TLS: the server sends an incomplete certificate chain; we verify against the
operating-system trust store via ``truststore`` (Windows fetches the missing
intermediate). Certificate verification is never disabled.
"""
from __future__ import annotations

import argparse
import bz2
import re
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import truststore

truststore.inject_into_ssl()

import requests  # noqa: E402
from tqdm import tqdm  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import ROOT, DOWNLOADS, MANIFESTS, RAW, load_yaml, read_json, sha256_file, write_json  # noqa: E402

UA = {"User-Agent": "c2-trace-research-downloader/1.0"}
TIMEOUT = (20, 60)  # connect, read
MAX_RETRIES = 8
FORBIDDEN_EXT = (".exe", ".zip", ".pcap", ".dll", ".bin", ".scr", ".bat", ".cmd", ".ps1", ".bz2", ".gz")
MANIFEST = MANIFESTS / "downloads.json"


def list_dir(url: str) -> list[tuple[str, str]]:
    """Return [(href, size_text)] from an Apache directory index."""
    r = requests.get(url, headers=UA, timeout=TIMEOUT)
    r.raise_for_status()
    rows = re.findall(r'<td><a href="([^"?/][^"]*)">.*?</a></td><td[^>]*>[^<]*</td><td[^>]*>\s*([^<]*)</td>', r.text)
    return [(h, s.strip()) for h, s in rows]


def remote_size(url: str) -> int | None:
    r = requests.head(url, headers=UA, timeout=TIMEOUT, allow_redirects=True)
    r.raise_for_status()
    n = r.headers.get("Content-Length")
    return int(n) if n else None


def free_bytes(path: Path) -> int:
    path.mkdir(parents=True, exist_ok=True)
    return shutil.disk_usage(path).free


def download(url: str, dest: Path, expected: int | None = None) -> Path:
    """Resumable download with retries into dest via dest.part."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and (expected is None or dest.stat().st_size == expected):
        print(f"  exists, skipping: {dest.name}")
        return dest
    part = dest.with_name(dest.name + ".part")
    if expected and free_bytes(dest.parent) < (expected - (part.stat().st_size if part.exists() else 0)) * 1.1 + (1 << 30):
        raise RuntimeError(f"Not enough free disk space for {dest.name}")
    for attempt in range(1, MAX_RETRIES + 1):
        have = part.stat().st_size if part.exists() else 0
        if expected and have == expected:
            break
        headers = dict(UA)
        if have:
            headers["Range"] = f"bytes={have}-"
        try:
            with requests.get(url, headers=headers, stream=True, timeout=TIMEOUT) as r:
                if have and r.status_code == 200:  # server ignored Range: restart
                    have = 0
                    mode = "wb"
                elif r.status_code in (200, 206):
                    mode = "ab" if have else "wb"
                elif r.status_code == 416:
                    break
                else:
                    r.raise_for_status()
                total = expected or (int(r.headers.get("Content-Length", 0)) + have) or None
                with open(part, mode) as f, tqdm(total=total, initial=have, unit="B", unit_scale=True,
                                                 desc=dest.name[:40], leave=False, mininterval=2) as bar:
                    for chunk in r.iter_content(1 << 20):
                        if chunk:
                            f.write(chunk)
                            bar.update(len(chunk))
            if expected is None or part.stat().st_size == expected:
                break
            print(f"  short read ({part.stat().st_size}/{expected}), retrying")
        except (requests.RequestException, OSError) as e:
            wait = min(60, 2 ** attempt)
            print(f"  attempt {attempt} failed: {e!r}; retry in {wait}s")
            time.sleep(wait)
    else:
        raise RuntimeError(f"Download failed after {MAX_RETRIES} attempts: {url}")
    if expected is not None and part.stat().st_size != expected:
        raise RuntimeError(f"Size mismatch for {dest.name}: {part.stat().st_size} != {expected}")
    part.replace(dest)
    return dest


def record(manifest: dict, key: str, url: str, path: Path, **extra) -> None:
    manifest[key] = {
        "url": url,
        "path": path.relative_to(ROOT).as_posix(),
        "bytes": path.stat().st_size,
        "sha256": sha256_file(path),
        "downloaded_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **extra,
    }
    write_json(MANIFEST, manifest)


def scenario_mode(cfg: dict, only: list[str] | None) -> None:
    base = cfg["source"]["base_url"]
    manifest = read_json(MANIFEST, {})
    for sid, meta in cfg["scenarios"].items():
        if only and sid not in only:
            continue
        cap = meta["capture"]
        cap_url = f"{base}CTU-Malware-Capture-Botnet-{cap}/"
        flow_url = cap_url + cfg["source"]["flow_subdir"]
        print(f"[{sid}] capture {cap} ({meta['family']})")
        files = [h for h, _ in list_dir(flow_url)]
        flows = [h for h in files if h.endswith(".binetflow")]
        if len(flows) != 1:
            raise RuntimeError(f"{sid}: expected one .binetflow in {flow_url}, found {flows}")
        name = flows[0]
        assert not name.lower().endswith(FORBIDDEN_EXT)
        url = flow_url + name
        size = remote_size(url)
        dest = RAW / sid / name
        key = f"{sid}/{name}"
        if key in manifest and dest.exists() and dest.stat().st_size == manifest[key]["bytes"]:
            print(f"  already downloaded and recorded: {name}")
        else:
            download(url, dest, size)
            record(manifest, key, url, dest, scenario=sid, capture=cap, kind="binetflow")
        # documentation (text only)
        cap_files = {h for h, _ in list_dir(cap_url)}
        for doc in cfg["source"]["doc_files"]:
            if doc in cap_files:
                durl = cap_url + doc
                ddest = RAW / sid / "docs" / doc
                dkey = f"{sid}/docs/{doc}"
                if dkey not in manifest or not ddest.exists():
                    download(durl, ddest, None)
                    record(manifest, dkey, durl, ddest, scenario=sid, capture=cap, kind="documentation")
    print("Scenario-mode download complete.")


def verify_bz2(path: Path) -> None:
    print("Verifying bzip2 stream integrity (full decompression pass)...")
    d = bz2.BZ2Decompressor()
    with open(path, "rb") as f, tqdm(total=path.stat().st_size, unit="B", unit_scale=True, desc="verify") as bar:
        while True:
            b = f.read(1 << 22)
            if not b:
                break
            d.decompress(b)
            bar.update(len(b))
    if not d.eof:
        raise RuntimeError("bzip2 stream truncated")


def archive_mode(cfg: dict) -> bool:
    url = cfg["source"]["archive_url"]
    dest = DOWNLOADS / "CTU-13-Dataset.tar.bz2"
    manifest = read_json(MANIFEST, {})
    try:
        size = remote_size(url)
        download(url, dest, size)
        verify_bz2(dest)
        record(manifest, "archive", url, dest, kind="archive")
        return True
    except Exception as e:  # noqa: BLE001
        print(f"Archive download failed: {e!r}")
        return False


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["scenario", "archive"], default=None)
    ap.add_argument("--only", nargs="*", help="subset of scenario ids, e.g. S01 S05")
    args = ap.parse_args()
    cfg = load_yaml("dataset.yaml")
    mode = args.mode or cfg["source"]["default_mode"]
    print(f"Free space on data drive: {free_bytes(RAW) / 1e9:.1f} GB")
    if mode == "archive":
        if not archive_mode(cfg):
            print("Falling back to per-scenario official flow files.")
            scenario_mode(cfg, args.only)
    else:
        scenario_mode(cfg, args.only)


if __name__ == "__main__":
    main()
