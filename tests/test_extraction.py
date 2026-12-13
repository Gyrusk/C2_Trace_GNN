"""Synthetic unit tests for safe extraction rules (no real data)."""
import io
import sys
import tarfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from extract_dataset import is_safe_member, scenario_from_member  # noqa: E402


def _member(name, kind=tarfile.REGTYPE):
    m = tarfile.TarInfo(name)
    m.type = kind
    return m


def test_accepts_flow_and_readme():
    assert is_safe_member(_member("CTU-13-Dataset/1/capture20110810.binetflow"))[0]
    assert is_safe_member(_member("CTU-13-Dataset/1/README"))[0]


def test_rejects_traversal_absolute_links_and_exes():
    assert not is_safe_member(_member("../evil.binetflow"))[0]
    assert not is_safe_member(_member("/etc/x.binetflow"))[0]
    assert not is_safe_member(_member("CTU-13-Dataset/1/a.binetflow", tarfile.SYMTYPE))[0]
    assert not is_safe_member(_member("CTU-13-Dataset/1/neris.exe"))[0]
    assert not is_safe_member(_member("CTU-13-Dataset/1/botnet.pcap"))[0]
    assert not is_safe_member(_member("CTU-13-Dataset/1/Neris.exe.zip"))[0]


def test_scenario_mapping():
    assert scenario_from_member("CTU-13-Dataset/1/x.binetflow") == "S01"
    assert scenario_from_member("CTU-13-Dataset/13/x.binetflow") == "S13"
    assert scenario_from_member("other/x.binetflow") is None
