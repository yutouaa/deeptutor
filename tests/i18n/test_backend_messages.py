from __future__ import annotations

import re

from deeptutor.services import i18n


def test_backend_message_keys_and_placeholders_are_bilingual() -> None:
    english = i18n._MESSAGES["en"]
    chinese = i18n._MESSAGES["zh"]
    keys = {key for key in english if key.startswith("api.")}
    assert keys <= chinese.keys()
    for key in keys:
        assert set(re.findall(r"\{[^}]+\}", english[key])) == set(
            re.findall(r"\{[^}]+\}", chinese[key])
        )


def test_fixed_api_messages_follow_current_language(monkeypatch) -> None:
    monkeypatch.setattr(i18n, "current_language", lambda default="en": "zh")
    assert i18n.localize_message("Book not found") == "未找到书籍"
    assert i18n.localize_message("Attachment not found") == "未找到附件"
    assert i18n.localize_message("Book not found", language="en") == "Book not found"
    assert i18n.localize_message("Invalid proposal: bad input") == "提案无效：bad input"
    assert i18n.localize_message("opaque provider detail") == "opaque provider detail"
