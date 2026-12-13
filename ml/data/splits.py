"""Split definitions + automatic leakage checks (spec §15)."""
from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def _load(name):
    with open(ROOT / "configs" / name, encoding="utf-8") as f:
        return yaml.safe_load(f)


def families() -> dict[str, list[str]]:
    return _load("dataset.yaml")["families"]


def family_of(sid: str) -> str:
    return _load("dataset.yaml")["scenarios"][sid]["family"]


def get_split(name: str) -> dict:
    """name: config_a | config_b | lofo:<Family>"""
    s = _load("splits.yaml")
    if name.startswith("lofo:"):
        fam = name.split(":", 1)[1]
        d = dict(s["lofo"]["folds"][fam])
        d["held_out_family"] = fam
        d["unseen_family"] = True
    else:
        d = dict(s[name])
    d["name"] = name
    d["auxiliary"] = s["auxiliary"]
    validate_split(d)
    return d


def all_split_names() -> list[str]:
    s = _load("splits.yaml")
    return ["config_a", "config_b"] + [f"lofo:{f}" for f in s["lofo"]["folds"]]


def validate_split(d: dict) -> None:
    tr, va, te = set(d["train"]), set(d["val"]), set(d["test"])
    if tr & va or tr & te or va & te:
        raise ValueError(f"{d['name']}: scenario appears in more than one partition: {tr & va, tr & te, va & te}")
    aux = set(d["auxiliary"])
    if aux & (tr | va | te):
        raise ValueError(f"{d['name']}: auxiliary scenario {aux} used in a partition")
    fam = families()
    if "held_out_family" in d:
        held = set(fam[d["held_out_family"]])
        if held != te:
            raise ValueError(f"{d['name']}: test {te} must be exactly family {held}")
        if held & (tr | va):
            raise ValueError(f"{d['name']}: held-out family leaks into train/val")
        # no partial family anywhere: every family is wholly on one side of train/val vs test
        for f, scen in fam.items():
            if f == d["held_out_family"]:
                continue
            if set(scen) & te:
                raise ValueError(f"{d['name']}: non-held-out family {f} in test")
