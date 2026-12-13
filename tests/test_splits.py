import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.data.splits import all_split_names, families, get_split, validate_split  # noqa: E402


def test_all_configured_splits_are_valid():
    for name in all_split_names():
        get_split(name)  # raises on leakage


def test_family_grouping_is_corrected():
    fam = families()
    assert fam["Neris"] == ["S01", "S02", "S09"]
    assert fam["Virut"] == ["S05", "S13"]
    assert fam["Rbot"] == ["S03", "S04", "S10", "S11"]


def test_lofo_never_splits_a_family():
    for name in all_split_names():
        if name.startswith("lofo:"):
            d = get_split(name)
            held = set(families()[d["held_out_family"]])
            assert held == set(d["test"])
            assert not held & (set(d["train"]) | set(d["val"]))
            assert "S07" not in set(d["train"]) | set(d["val"]) | set(d["test"])


def test_validator_catches_partial_family():
    bad = {"name": "lofo:Neris", "held_out_family": "Neris", "train": ["S09", "S03"], "val": ["S04"],
           "test": ["S01", "S02"], "auxiliary": ["S07"]}
    with pytest.raises(ValueError):
        validate_split(bad)
