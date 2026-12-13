"""Run the TGN ablation variants on Config A (spec ablations). Skips variants whose evaluation.json exists.

The "full" model is the main Config A run (tag main); evaluate.py reads it for the "full" row.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VARIANTS = {
    "no_time": ["use_time_encoding=false"],
    "no_edge": ["use_edge_features=false"],
    "no_memory": ["use_memory=false"],
    "no_beacon": ["drop_feature_groups=[beacon]"],
    "no_hostfeat": ["use_host_features=false"],
    "k5": ["neighbours=5"],
    "k30": ["neighbours=30"],
    "focal": ["loss=focal"],
}


def main():
    only = sys.argv[1:] or list(VARIANTS)
    failed = []
    for tag in only:
        if (ROOT / "artifacts" / "runs" / "tgn" / "config_a" / tag / "evaluation.json").exists():
            print(f"[skip] {tag} already evaluated", flush=True)
            continue
        cmd = [sys.executable, "-X", "utf8", "-W", "ignore", str(ROOT / "scripts" / "train_tgn.py"),
               "--split", "config_a", "--tag", tag, "--set", *VARIANTS[tag]]
        print("[run]", " ".join(cmd[4:]), flush=True)
        if subprocess.run(cmd, cwd=ROOT).returncode != 0:
            failed.append(tag)
            print(f"[FAILED] {tag}", flush=True)
    print("ablations done; failed:", failed or "none", flush=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
