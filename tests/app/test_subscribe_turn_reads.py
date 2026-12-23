"""看着一条回答往外出字时，不再每个片段都去读一次库；该结束的时候照样立刻结束。"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest

from deeptutor.app.container import RuntimeRegistry
from deeptutor.app.service import TurnApplicationService
from deeptutor.runtime.coordination import MemoryCoordinator
from deeptutor.services.session.sqlite_store import SQLiteSessionStore

pytestmark = pytest.mark.asyncio

TURN = "turn-live"


class _Stores:
    def __init__(self, store: SQLiteSessionStore) -> None:
        self.store = store

    def get(self) -> SQLiteSessionStore:
        return self.store


class _CountingStore(SQLiteSessionStore):
    turn_reads = 0

    async def get_turn(self, turn_id: str) -> dict[str, Any] | None:
        self.turn_reads += 1
        return await super().get_turn(turn_id)


async def _live_turn(tmp_path: Path):
    store = _CountingStore(tmp_path / "chat_history.db")
    coordinator = MemoryCoordinator(lease_ttl_seconds=30)
    service = TurnApplicationService(
        _Stores(store), RuntimeRegistry(coordinator, "worker"), coordinator
    )
    session = await store.ensure_session("live")
    lease = await coordinator.acquire_turn(TURN, f"scope:{session['id']}", "worker")
    assert lease is not None
    await store.begin_turn(
        session["id"],
        capability="chat",
        turn_id=TURN,
        owner_id="worker",
        fencing_token=lease.fencing_token,
    )

    async def publish(kind: str, content: str = "", **metadata: Any) -> None:
        await coordinator.publish_event(
            TURN,
            {
                "type": kind,
                "content": content,
                "session_id": session["id"],
                "metadata": metadata,
            },
        )

    return service, store, coordinator, lease, publish


async def test_streaming_a_long_answer_reads_the_turn_row_a_handful_of_times(tmp_path) -> None:
    service, store, coordinator, lease, publish = await _live_turn(tmp_path)

    async def answer() -> None:
        for index in range(120):
            await publish("content", str(index))
            await asyncio.sleep(0.002)
        await publish("done", status="completed")
        await coordinator.release_turn(lease)

    writer = asyncio.create_task(answer())
    seen = [event async for event in service.subscribe_turn(TURN)]
    await writer
    assert [event["content"] for event in seen[:-1]] == [str(index) for index in range(120)]
    assert seen[-1]["type"] == "done"
    assert store.turn_reads <= 4


async def test_a_deleted_turn_still_ends_the_stream(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(TurnApplicationService, "_OWNED_STATUS_CHECK_SECONDS", 0.05)
    service, store, _coordinator, _lease, publish = await _live_turn(tmp_path)
    await publish("content", "one")
    stream = service.subscribe_turn(TURN)
    assert (await asyncio.wait_for(anext(stream), 5))["content"] == "one"
    with store._connect() as connection:
        connection.execute("DELETE FROM turns WHERE id = ?", (TURN,))
    with pytest.raises(StopAsyncIteration):
        await asyncio.wait_for(anext(stream), 5)


async def test_an_owner_that_vanished_is_noticed_without_waiting_for_the_next_check(
    tmp_path, monkeypatch
) -> None:
    """租约没了就马上核对持久化状态，不等那几秒。"""
    monkeypatch.setattr(TurnApplicationService, "_OWNED_STATUS_CHECK_SECONDS", 3600.0)
    service, store, coordinator, lease, publish = await _live_turn(tmp_path)
    await publish("content", "one")
    stream = service.subscribe_turn(TURN)
    assert (await asyncio.wait_for(anext(stream), 5))["content"] == "one"
    following = asyncio.create_task(anext(stream))
    await asyncio.sleep(0.05)
    await store.transition_turn(
        TURN, "failed", expected_status="running", fencing_token=lease.fencing_token
    )
    await coordinator.release_turn(lease)
    event = await asyncio.wait_for(following, 5)
    assert event["metadata"]["status"] == "failed"
    await stream.aclose()
