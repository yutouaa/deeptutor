from __future__ import annotations

import pytest

from deeptutor.services.session.turn_runtime import _sanitize_session_title


def test_sanitize_session_title_removes_reasoning_block() -> None:
    raw = "<think>\nNeed a concise title.\n</think>\n标题：AgenticRAG 定义"

    assert _sanitize_session_title(raw) == "AgenticRAG 定义"


def test_sanitize_session_title_falls_back_when_only_reasoning_remains() -> None:
    raw = "<think>\nStill deciding on the title."

    assert _sanitize_session_title(raw) == ""


def test_provider_errors_do_not_become_session_titles() -> None:
    """``llm_stream`` surfaces a provider failure as streamed content.

    A bad key therefore yields a short, well-formed string that the sanitizer
    happily trims and stores as the conversation's name, where it stays forever
    and follows the session into every list that shows it. Routing these to the
    existing "no title" fallback is what makes that impossible.
    """
    from deeptutor.services.session.turn_runtime import _looks_like_error_payload

    assert _looks_like_error_payload(
        "Error: {'message': 'Authentication Fails, Your api key: *** is invalid'}"
    )
    assert _looks_like_error_payload('{"error": {"code": 401}}')
    assert _looks_like_error_payload("错误：调用失败")
    assert _looks_like_error_payload("Traceback (most recent call last):")


def test_real_titles_survive_the_error_guard() -> None:
    """A false positive silently replaces a good title with a truncated question."""
    from deeptutor.services.session.turn_runtime import _looks_like_error_payload

    for title in (
        "操作系统概述",
        "Deadlock detection basics",
        "Error handling in Rust",
        "错误处理的三种模式",
        "",
    ):
        assert not _looks_like_error_payload(title), title


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("*args and **kwargs", "*args and **kwargs"),
        ("Using __slots__", "Using __slots__"),
        ("__init__ vs __new__ in Python", "__init__ vs __new__ in Python"),
        ("__init__ vs __new__", "__init__ vs __new__"),
        ("*args Explained", "*args Explained"),
        ("#1 Study Tips", "#1 Study Tips"),
        ("-ing Suffix Rules", "-ing Suffix Rules"),
    ],
)
def test_sanitize_session_title_keeps_markers_that_belong_to_the_title(
    raw: str, expected: str
) -> None:
    assert _sanitize_session_title(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("**Using __slots__**", "Using __slots__"),
        ("**parse_url**", "parse_url"),
        ("**Photosynthesis**", "Photosynthesis"),
        ("_Italic Title_", "Italic Title"),
        ("## Heading Title", "Heading Title"),
        ("- Bullet Title", "Bullet Title"),
        ('**Title:** "Hello"', "Hello"),
        ("# **Bold Heading**", "Bold Heading"),
    ],
)
def test_sanitize_session_title_still_strips_markdown_wrappers(raw: str, expected: str) -> None:
    assert _sanitize_session_title(raw) == expected


@pytest.mark.asyncio
async def test_a_slow_title_never_replaces_one_set_meanwhile(tmp_path, monkeypatch) -> None:
    """起标题的调用还没回来，学生已经改了名字（或者下一轮先起好了）：晚到的不覆盖。"""
    from types import SimpleNamespace

    from deeptutor.services import llm
    from deeptutor.services.session.sqlite_store import SQLiteSessionStore
    from deeptutor.services.session.turns.title_service import SessionTitleService

    store = SQLiteSessionStore(tmp_path / "titles.db")
    session = await store.create_session()
    await store.add_message(session_id=session["id"], role="user", content="一加一等于几")
    await store.add_message(session_id=session["id"], role="assistant", content="二")
    published = []

    class Titles(SessionTitleService):
        def __init__(self) -> None:
            self.store = store

        async def _publish_live_event(self, execution, event):
            published.append(event)

    async def stream(**_kwargs):
        await store.update_session_title(session["id"], "我的错题")
        yield "晚到的标题"

    monkeypatch.setattr(llm, "stream", stream)
    await Titles()._maybe_generate_session_title(
        execution=SimpleNamespace(), session_id=session["id"], ui_language="zh"
    )
    assert (await store.get_session(session["id"]))["title"] == "我的错题"
    assert published == []
