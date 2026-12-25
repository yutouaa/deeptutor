"""回合事件成批落库：一条语句插入多行，和逐条「先查后插」的结果、报错都一样。"""

from __future__ import annotations

from pathlib import Path
import sqlite3
from typing import Any

import pytest

from deeptutor.services.session.sqlite_store import SQLiteSessionStore
from deeptutor.services.session.turns import lifecycle

pytestmark = pytest.mark.asyncio


def _event(seq: int, content: str = "", **extra: Any) -> dict[str, Any]:
    return {
        "type": "content",
        "source": "chat",
        "stage": "",
        "content": content or f"chunk-{seq}",
        "metadata": {"n": seq},
        "seq": seq,
        "timestamp": 1000.0 + seq,
        **extra,
    }


async def _turn(tmp_path: Path) -> tuple[SQLiteSessionStore, str]:
    store = SQLiteSessionStore(tmp_path / "chat_history.db")
    session = await store.ensure_session(None)
    turn = await store.create_turn(session["id"], capability="chat")
    return store, turn["id"]


async def _contents(store: SQLiteSessionStore, turn_id: str) -> list[tuple[int, str]]:
    return [(event["seq"], event["content"]) for event in await store.get_turn_events(turn_id)]


async def test_a_batch_larger_than_one_statement_keeps_order(tmp_path) -> None:
    store, turn_id = await _turn(tmp_path)
    saved = await store.append_turn_events(turn_id, [_event(seq) for seq in range(1, 251)])
    assert [event["seq"] for event in saved] == list(range(1, 251))
    assert await _contents(store, turn_id) == [(seq, f"chunk-{seq}") for seq in range(1, 251)]


async def test_replaying_an_overlapping_batch_adds_only_the_new_tail(tmp_path) -> None:
    store, turn_id = await _turn(tmp_path)
    await store.append_turn_events(turn_id, [_event(seq) for seq in range(1, 6)])
    await store.append_turn_events(turn_id, [_event(seq) for seq in range(3, 9)])
    assert [seq for seq, _content in await _contents(store, turn_id)] == list(range(1, 9))


async def test_the_same_event_twice_in_one_batch_is_stored_once(tmp_path) -> None:
    store, turn_id = await _turn(tmp_path)
    saved = await store.append_turn_events(turn_id, [_event(1), _event(2), _event(2), _event(3)])
    assert [event["seq"] for event in saved] == [1, 2, 2, 3]
    assert [seq for seq, _content in await _contents(store, turn_id)] == [1, 2, 3]


@pytest.mark.parametrize("already_stored", [True, False])
async def test_a_conflicting_event_rolls_the_whole_batch_back(tmp_path, already_stored) -> None:
    store, turn_id = await _turn(tmp_path)
    await store.append_turn_events(turn_id, [_event(1)])
    batch = [_event(2), _event(3)]
    batch.append(_event(1, "different") if already_stored else _event(3, "different"))
    with pytest.raises(ValueError, match="conflict"):
        await store.append_turn_events(turn_id, batch)
    assert await _contents(store, turn_id) == [(1, "chunk-1")]


async def test_events_without_a_number_continue_after_the_last_one(tmp_path) -> None:
    store, turn_id = await _turn(tmp_path)
    await store.append_turn_events(turn_id, [_event(1), _event(4)])
    saved = await store.append_turn_events(turn_id, [_event(0, "a"), _event(0, "b")])
    assert [event["seq"] for event in saved] == [5, 6]


async def test_an_unknown_turn_and_a_lost_lease_are_still_refused(tmp_path) -> None:
    store, turn_id = await _turn(tmp_path)
    with pytest.raises(ValueError, match="Turn not found"):
        await store.append_turn_events("turn_missing", [_event(1)])
    with pytest.raises(RuntimeError, match="lease lost"):
        await store.append_events(turn_id, [_event(1)], fencing_token=99)
    assert await _contents(store, turn_id) == []


async def test_a_new_batch_is_one_insert_and_no_lookups(tmp_path, monkeypatch) -> None:
    store, turn_id = await _turn(tmp_path)
    statements: list[str] = []
    connect = sqlite3.connect

    def traced(*args: Any, **kwargs: Any) -> sqlite3.Connection:
        connection = connect(*args, **kwargs)
        connection.set_trace_callback(statements.append)
        return connection

    monkeypatch.setattr(sqlite3, "connect", traced)
    await store.append_turn_events(turn_id, [_event(seq) for seq in range(1, 51)])
    touching = [text for text in statements if "turn_events" in text]
    assert len([text for text in touching if "INSERT INTO turn_events" in text]) == 1
    assert len(touching) == 2, touching


async def test_saving_slows_itself_down_when_writes_are_slow() -> None:
    assert lifecycle._next_flush_delay(0.0) == lifecycle._FLUSH_DELAY_SECONDS
    assert lifecycle._next_flush_delay(0.005) == lifecycle._FLUSH_DELAY_SECONDS
    assert lifecycle._next_flush_delay(0.03) == pytest.approx(0.6)
    assert lifecycle._next_flush_delay(5.0) == lifecycle._FLUSH_DELAY_MAX_SECONDS


async def test_a_late_event_of_a_finished_turn_does_not_make_a_running_chat_look_finished(
    tmp_path,
) -> None:
    """回答写完就能接着问：上一轮的标题、结算事件会落在下一轮开始之后，刷新页面仍然要接得上正在答的。"""
    store, first = await _turn(tmp_path)
    session_id = (await store.get_turn(first))["session_id"]
    await store.append_turn_events(first, [_event(1)])
    assert await store.transition_turn(first, "completed", expected_status="running")
    second = await store.create_turn(session_id, capability="chat")

    await store.append_turn_events(first, [_event(2, type="session_meta")])
    assert [seq for seq, _content in await _contents(store, first)] == [1, 2]
    session = await store.get_session_with_messages(session_id)
    assert session["status"] == "running"
    assert [turn["id"] for turn in session["active_turns"]] == [second["id"]]
    assert [row["status"] for row in await store.list_sessions()] == ["running"]
