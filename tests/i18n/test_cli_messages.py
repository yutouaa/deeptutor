from __future__ import annotations

from deeptutor.services import i18n


def test_cli_primary_messages_have_chinese_translations() -> None:
    keys = {key for key in i18n._MESSAGES["en"] if key.startswith("cli.")}
    assert keys <= i18n._MESSAGES["zh"].keys()
    assert i18n._MESSAGES["zh"]["cli.no_kb"] == "未找到知识库。"
    assert i18n._MESSAGES["zh"]["cli.codex_login_ok"].startswith("OpenAI Codex 登录成功")


def test_cli_messages_preserve_runtime_identifiers(monkeypatch) -> None:
    monkeypatch.setattr(i18n, "current_language", lambda default="en": "zh")
    assert i18n.t("cli.session_not_found", session="s-123") == "未找到会话：s-123"
    assert i18n.t("cli.kb_creating", name="math", count=2).endswith("math……")
