"""Safe extraction + validation of CTU-13 flow files, and dataset manifest.

* Archive mode: if ``data/downloads/CTU-13-Dataset.tar.bz2`` exists, stream its members and
  extract ONLY ``*.binetflow`` and README text files into ``data/raw/SXX/``. Every member is
  checked: no absolute paths, no ``..``, no links/devices, no executable or binary capture
  content (exe/dll/zip/pcap/...). Anything else is skipped and logged.
* Scenario mode (default download): files are already in ``data/raw/SXX/``; this script
  validates them (header, row count, sha256) and writes the manifest.

Output: ``data/manifests/dataset_manifest.json`` and ``.csv``.
"""
from __future__ import annotations

import csv
import re
import sys
import tarfile
from pathlib import Path, PurePosixPath

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import DOWNLOADS, MANIFESTS, RAW, ROOT, load_yaml, read_json, sha256_file, write_json  # noqa: E402

EXPECTED_HEADER = "StartTime,Dur,Proto,SrcAddr,Sport,Dir,DstAddr,Dport,State,sTos,dTos,TotPkts,TotBytes,SrcBytes,Label"
ALLOWED = re.compile(r"(\.binetflow|README(\.md|\.txt|\.html)?)$", re.I)
FORBIDDEN = re.compile(r"\.(exe|dll|zip|rar|7z|pcap|pcapng|bin|scr|bat|cmd|ps1|vbs|js|jar|msi|so|elf)(\.|$)", re.I)


def is_safe_member(m: tarfile.TarInfo) -> tuple[bool, str]:
    p = PurePosixPath(m.name)
    if p.is_absolute() or ".." in p.parts:
        return False, "path traversal"
    if not m.isfile():
        return False, "not a regular file (link/dir/device)"
    if FORBIDDEN.search(p.name):
        return False, "forbidden executable/binary capture content"
    if not ALLOWED.search(p.name):
        return False, "not a required flow/documentation file"
    return True, "ok"


def scenario_from_member(name: str) -> str | None:
    # CTU-13-Dataset/<n>/file
    parts = PurePosixPath(name).parts
    for part in parts:
        if part.isdigit() and 1 <= int(part) <= 13:
            return f"S{int(part):02d}"
    return None


def extract_archive(archive: Path) -> list[dict]:
    log = []
    with tarfile.open(archive, "r:bz2") as tar:
        for m in tar:
            ok, why = is_safe_member(m)
            sid = scenario_from_member(m.name)
            if ok and sid is None:
                ok, why = False, "cannot map to scenario"
            log.append({"member": m.name, "extracted": ok, "reason": why})
            if not ok:
                continue
            name = PurePosixPath(m.name).name
            dest = RAW / sid / (name if name.endswith(".binetflow") else f"docs/{name}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            src = tar.extractfile(m)
            with open(dest, "wb") as f:
                while chunk := src.read(1 << 22):
                    f.write(chunk)
    write_json(MANIFESTS / "extraction_log.json", log)
    return log


def count_rows(path: Path) -> tuple[int, str]:
    with open(path, "rb") as f:
        header = f.readline().decode("utf-8", "replace").strip()
        n = 0
        while True:
            b = f.read(1 << 24)
            if not b:
                break
            n += b.count(b"\n")
    return n, header


def build_manifest() -> list[dict]:
    cfg = load_yaml("dataset.yaml")
    downloads = read_json(MANIFESTS / "downloads.json", {})
    rows = []
    for sid, meta in cfg["scenarios"].items():
        files = sorted((RAW / sid).glob("*.binetflow")) if (RAW / sid).exists() else []
        if not files:
            rows.append({"scenario": sid, "capture": meta["capture"], "family": meta["family"], "file": None,
                         "status": "missing"})
            continue
        for f in files:
            n, header = count_rows(f)
            key = f"{sid}/{f.name}"
            sha = sha256_file(f)
            dl = downloads.get(key, {})
            status = "ok"
            if header != EXPECTED_HEADER:
                status = "unexpected header"
            elif dl.get("sha256") and dl["sha256"] != sha:
                status = "checksum mismatch vs download record"
            docs = sorted(p.name for p in (RAW / sid / "docs").glob("*")) if (RAW / sid / "docs").exists() else []
            rows.append({
                "scenario": sid, "capture": meta["capture"], "family": meta["family"],
                "auxiliary": bool(meta.get("auxiliary", False)),
                "origin_url": dl.get("url", "archive member" if (DOWNLOADS / "CTU-13-Dataset.tar.bz2").exists() else None),
                "file": f.relative_to(ROOT).as_posix(), "bytes": f.stat().st_size, "sha256": sha,
                "data_rows": n, "header": header, "docs": docs, "status": status,
            })
            print(f"{sid}: {f.name} rows={n:,} status={status}")
    write_json(MANIFESTS / "dataset_manifest.json", rows)
    with open(MANIFESTS / "dataset_manifest.csv", "w", newline="", encoding="utf-8") as fh:
        keys = ["scenario", "capture", "family", "auxiliary", "file", "bytes", "sha256", "data_rows", "status", "origin_url"]
        w = csv.DictWriter(fh, fieldnames=keys, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    return rows


def main() -> None:
    archive = DOWNLOADS / "CTU-13-Dataset.tar.bz2"
    if archive.exists():
        log = extract_archive(archive)
        print(f"archive members: {len(log)}, extracted: {sum(r['extracted'] for r in log)}")
    rows = build_manifest()
    bad = [r for r in rows if r["status"] != "ok"]
    print(f"{len(rows) - len(bad)}/{len(rows)} scenario files OK")
    if bad:
        sys.exit(1)


if __name__ == "__main__":
    main()
