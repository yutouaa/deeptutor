from __future__ import annotations

from pathlib import Path
import re


_ROOT = Path(__file__).resolve().parents[2]


def _status_keys(path: Path) -> set[str]:
    text = path.read_text(encoding="utf-8")
    match = re.search(r"^status:\s*\n(?P<body>(?: {2}[^\n]*\n?)*)", text, re.MULTILINE)
    if not match:
        return set()
    return set(re.findall(r"^  ([A-Za-z0-9_]+):", match.group("body"), re.MULTILINE))


def test_every_capability_status_file_has_a_matching_chinese_catalog() -> None:
    english_files = list(_ROOT.glob("deeptutor/**/prompts/en/*.yaml"))
    checked = 0
    for english in english_files:
        if not _status_keys(english):
            continue
        chinese = english.parent.parent / "zh" / english.name
        assert chinese.exists(), f"missing zh status catalog for {english}"
        assert _status_keys(english) == _status_keys(chinese), (
            f"status keys differ for {english}: "
            f"en-only={_status_keys(english) - _status_keys(chinese)}, "
            f"zh-only={_status_keys(chinese) - _status_keys(english)}"
        )
        checked += 1
    assert checked >= 5
