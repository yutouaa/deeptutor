"""小文件读取缓存：文件没变才命中，刚写过的不记，取出来的东西互不影响。"""

from __future__ import annotations

import os
from pathlib import Path
import time

from deeptutor.utils.read_cache import FileReadCache, file_signature, safe_load_yaml_text


def _settled(path: Path, text: str) -> Path:
    """写一个「早就写好了」的文件：修改时间放到几秒前。"""
    path.write_text(text, encoding="utf-8")
    earlier = time.time_ns() - 5_000_000_000
    os.utime(path, ns=(earlier, earlier))
    return path


def test_hit_only_while_the_file_is_unchanged(tmp_path: Path) -> None:
    path = _settled(tmp_path / "a.json", "one")
    cache: FileReadCache[str] = FileReadCache()
    cache.put(path, file_signature(path), "parsed-one")
    assert cache.get(path, file_signature(path)) == "parsed-one"

    path.write_text("another length", encoding="utf-8")
    assert cache.get(path, file_signature(path)) is None


def test_replacing_the_file_with_the_same_size_and_time_is_still_a_change(tmp_path: Path) -> None:
    path = _settled(tmp_path / "a.json", "one")
    stamp = path.stat().st_mtime_ns
    cache: FileReadCache[str] = FileReadCache()
    cache.put(path, file_signature(path), "parsed-one")

    replacement = tmp_path / "b.json"
    replacement.write_text("two", encoding="utf-8")
    os.utime(replacement, ns=(stamp, stamp))
    os.replace(replacement, path)

    assert cache.get(path, file_signature(path)) is None


def test_a_file_written_a_moment_ago_is_not_remembered(tmp_path: Path) -> None:
    path = tmp_path / "a.json"
    path.write_text("one", encoding="utf-8")
    cache: FileReadCache[str] = FileReadCache()
    cache.put(path, file_signature(path), "parsed-one")
    assert cache.get(path, file_signature(path)) is None


def test_a_missing_file_never_hits(tmp_path: Path) -> None:
    path = _settled(tmp_path / "a.json", "one")
    cache: FileReadCache[str] = FileReadCache()
    cache.put(path, file_signature(path), "parsed-one")
    path.unlink()
    assert file_signature(path) is None
    assert cache.get(path, None) is None
    cache.put(path, None, "nothing")
    assert cache.get(path, None) is None


def test_forget_and_the_entry_limit(tmp_path: Path) -> None:
    cache: FileReadCache[int] = FileReadCache(max_entries=2)
    paths = [_settled(tmp_path / f"{index}.json", str(index)) for index in range(3)]
    for index, path in enumerate(paths):
        cache.put(path, file_signature(path), index)
    assert cache.get(paths[0], file_signature(paths[0])) is None
    assert cache.get(paths[2], file_signature(paths[2])) == 2
    cache.forget(paths[2])
    assert cache.get(paths[2], file_signature(paths[2])) is None


def test_parsed_yaml_is_the_callers_to_edit() -> None:
    text = "capabilities:\n  chat:\n    limits: [1, 2]\n"
    first = safe_load_yaml_text(text)
    first["capabilities"]["chat"]["limits"].append(3)
    assert safe_load_yaml_text(text) == {"capabilities": {"chat": {"limits": [1, 2]}}}
    assert safe_load_yaml_text("") is None
