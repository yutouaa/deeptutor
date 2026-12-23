"""插件发现每一轮提问都会问一遍；没有装卸包时不重新读磁盘，装卸之后立刻看得见。"""

from __future__ import annotations

from importlib.metadata import PathDistribution
import os
from pathlib import Path
import sys

import pytest

from deeptutor.plugins import entry_points as ep_module
from deeptutor.plugins import registry

GROUP = "deeptutor.test-group"


def _install(site: Path, name: str, *, record: str = "", entry_points: str = "") -> Path:
    info = site / f"{name}-1.0.dist-info"
    info.mkdir(parents=True)
    (info / "METADATA").write_text(f"Name: {name}\nVersion: 1.0\n", encoding="utf-8")
    (info / "RECORD").write_text(record, encoding="utf-8")
    (info / "entry_points.txt").write_text(entry_points, encoding="utf-8")
    return info


@pytest.fixture
def site(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    directory = tmp_path / "site"
    directory.mkdir()
    os.utime(directory, (1_000_000_000, 1_000_000_000))
    monkeypatch.setattr(sys, "path", [str(directory)])
    monkeypatch.setattr(ep_module, "_discovered", {})
    return directory


def test_entry_points_are_read_again_after_an_install(site: Path, monkeypatch) -> None:
    reads: list[str] = []
    read = ep_module.entry_points

    def counted(*, group: str):
        reads.append(group)
        return read(group=group)

    monkeypatch.setattr(ep_module, "entry_points", counted)
    assert ep_module._entry_points(GROUP) == []
    assert ep_module._entry_points(GROUP) == []
    assert len(reads) == 1

    _install(site, "newcomer", entry_points=f"[{GROUP}]\nthing = newcomer:thing\n")
    assert [entry.name for entry in ep_module._entry_points(GROUP)] == ["thing"]
    assert len(reads) == 2


def test_the_cached_list_is_the_callers_to_edit(site: Path) -> None:
    _install(site, "pkg", entry_points=f"[{GROUP}]\nthing = pkg:thing\n")
    ep_module._entry_points(GROUP).clear()
    assert [entry.name for entry in ep_module._entry_points(GROUP)] == ["thing"]


def test_a_plugin_free_record_is_read_once_until_it_changes(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(registry, "_plugin_free_records", set())
    info = _install(tmp_path, "plain", record="plain/code.py,sha256=abc,123\n")
    reads: list[str] = []

    class Counted(PathDistribution):
        def read_text(self, filename):
            reads.append(str(filename))
            return super().read_text(filename)

    for _ in range(3):
        assert registry._manifest_files(Counted(info)) == []
    assert reads.count("RECORD") == 1

    (tmp_path / registry.MANIFEST_FILENAME).write_text('{"id": "example"}', encoding="utf-8")
    (info / "RECORD").write_text(f"{registry.MANIFEST_FILENAME},,\n", encoding="utf-8")
    found = registry._manifest_files(Counted(info))
    assert [manifest for _path, manifest, _digest in found] == [{"id": "example"}]
