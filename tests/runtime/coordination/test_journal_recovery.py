from __future__ import annotations

import asyncio
from contextlib import closing
import json
import sqlite3
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from deeptutor.app.service import TurnApplicationService
from deeptutor.runtime.coordination import MemoryCoordinator
from deeptutor.runtime.coordination.journal import TurnEventJournal
from deeptutor.runtime.coordination.recovery import TurnRecoveryService
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.store import WEEK_SECONDS, PlanStore
from deeptutor.services.session.protocol import ActiveTurnConflict
from deeptutor.services.session.sqlite_store import SQLiteSessionStore


@pytest.mark.asyncio
async def test_journal_publishes_first_then_flushes_terminal_batch(tmp_path) -> None:
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    coordinator = MemoryCoordinator()
    lease = await coordinator.acquire_turn("turn-a", session["id"], "worker-a")
    assert lease is not None
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    journal = TurnEventJournal(
        coordinator,
        repository,
        lease,
        batch_size=10,
        flush_interval_seconds=60,
    )

    published = await journal.publish({"type": "content", "content": "hello"})
    assert (await coordinator.read_events(lease.turn_id))[0] == published
    assert await repository.get_events(lease.turn_id) == []

    await journal.flush_terminal()
    assert (await repository.get_events(lease.turn_id))[0]["content"] == "hello"


@pytest.mark.asyncio
async def test_recovery_preserves_unflushed_events_and_marks_retryable_failure(tmp_path) -> None:
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    coordinator = MemoryCoordinator(lease_ttl_seconds=0.01)
    lease = await coordinator.acquire_turn("turn-a", session["id"], "worker-a")
    assert lease is not None
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    await coordinator.publish_event(lease.turn_id, {"type": "content", "content": "survives"})
    await asyncio.sleep(0.02)

    recovery = TurnRecoveryService(coordinator, repository)
    with sqlite3.connect(repository.db_path) as conn:
        conn.execute("""CREATE TRIGGER reject_done BEFORE INSERT ON turn_events
            WHEN NEW.type = 'done' BEGIN SELECT RAISE(ABORT, 'journal unavailable'); END""")
    assert await recovery.recover_once() == 0
    assert (await repository.get_turn(lease.turn_id))["status"] != "failed"
    assert [event["type"] for event in await repository.get_events(lease.turn_id)] == ["content"]
    with sqlite3.connect(repository.db_path) as conn:
        conn.execute("DROP TRIGGER reject_done")
    assert await recovery.recover_once() == 1

    turn = await repository.get_turn(lease.turn_id)
    assert turn is not None
    assert turn["status"] == "failed"
    assert turn["failure_code"] == "worker_lost"
    assert turn["retryable"] is True
    assert (await repository.get_events(lease.turn_id))[0]["content"] == "survives"
    assert await coordinator.list_expired_turn_ids() == []


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["queued", "running", "waiting_input"])
async def test_restart_recovers_durable_turn_without_new_submission(tmp_path, status) -> None:
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    old_coordinator = MemoryCoordinator()
    lease = await old_coordinator.acquire_turn("interrupted", session["id"], "old-worker")
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    await repository.transition_turn(lease.turn_id, status)
    await repository.append_events(
        lease.turn_id,
        [
            {"type": "session", "content": ""},
            {"type": "content", "content": "partial answer"},
        ],
    )
    original = await repository.get_events(lease.turn_id)
    # A new process has neither the old lease index nor its event stream.
    coordinator = MemoryCoordinator()
    assert await coordinator.list_expired_turn_ids() == []
    recovery = TurnRecoveryService(coordinator, repository)

    assert await recovery.recover_once() == 1
    turn = await repository.get_turn(lease.turn_id)
    assert turn["status"] == "failed"
    assert turn["failure_code"] == "worker_lost"
    assert turn["retryable"] is True
    events = await repository.get_events(lease.turn_id)
    assert events[:2] == original
    assert [e["seq"] for e in events] == [1, 2, 3, 4]
    assert [e["type"] for e in events] == ["session", "content", "error", "done"]
    assert events[-1]["metadata"]["status"] == "failed"
    assert await recovery.recover_once() == 0
    assert await repository.get_events(lease.turn_id) == events
    # Recovery unblocks admission without a user-triggered reclaim path.
    assert (await repository.begin_turn(session["id"], "chat"))["id"] != lease.turn_id


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["queued", "running", "waiting_input"])
async def test_durable_scan_preserves_live_turns(tmp_path, status) -> None:
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    coordinator = MemoryCoordinator()
    lease = await coordinator.acquire_turn("live", session["id"], "worker")
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    await repository.transition_turn(lease.turn_id, status)
    assert await TurnRecoveryService(coordinator, repository).recover_once() == 0
    assert (await repository.get_turn(lease.turn_id))["status"] == status
    assert await coordinator.get_lease(lease.turn_id) == lease
    assert await repository.get_events(lease.turn_id) == []


@pytest.mark.asyncio
async def test_recovery_rechecks_lease_after_expired_scan(tmp_path, monkeypatch) -> None:
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    coordinator = MemoryCoordinator()
    lease = await coordinator.acquire_turn("live", session["id"], "worker")
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    monkeypatch.setattr(coordinator, "list_expired_turn_ids", AsyncMock(return_value=["live"]))
    assert await TurnRecoveryService(coordinator, repository).recover_once() == 0
    assert (await repository.get_turn("live"))["status"] != "failed"
    assert await repository.get_events("live") == []


@pytest.mark.asyncio
async def test_recovery_does_not_publish_failure_if_terminal_transition_loses(
    tmp_path, monkeypatch
):
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    coordinator = MemoryCoordinator()
    lease = await coordinator.acquire_turn("finished", session["id"], "worker")
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    await coordinator.release_turn(lease)
    transition = repository.transition_turn

    async def complete_first(*args, **kwargs):
        await transition("finished", "completed")
        return False

    monkeypatch.setattr(repository, "transition_turn", complete_first)
    publish = AsyncMock(wraps=coordinator.publish_event)
    monkeypatch.setattr(coordinator, "publish_event", publish)
    assert await TurnRecoveryService(coordinator, repository).recover_once() == 0
    assert (await repository.get_turn("finished"))["status"] == "completed"
    assert await repository.get_events("finished") == []
    publish.assert_not_awaited()


@pytest.mark.asyncio
async def test_wrong_user_repository_does_not_acknowledge_expired_turn(tmp_path) -> None:
    owner_repository = SQLiteSessionStore(tmp_path / "owner.db")
    other_repository = SQLiteSessionStore(tmp_path / "other.db")
    session = await owner_repository.ensure_session(None)
    coordinator = MemoryCoordinator(lease_ttl_seconds=0.01)
    lease = await coordinator.acquire_turn("turn-scoped", session["id"], "worker-a")
    assert lease is not None
    await owner_repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    await asyncio.sleep(0.02)

    assert await TurnRecoveryService(coordinator, other_repository).recover_once() == 0
    assert await coordinator.list_expired_turn_ids() == [lease.turn_id]

    assert await TurnRecoveryService(coordinator, owner_repository).recover_once() == 1
    assert await coordinator.list_expired_turn_ids() == []


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["queued", "running", "waiting_input"])
async def test_other_process_turn_survives_server_recovery_then_recovers_after_exit(
    tmp_path, status
):
    import subprocess
    import sys

    script = """
import asyncio, sys
from pathlib import Path
from deeptutor.runtime.coordination import MemoryCoordinator
from deeptutor.runtime.coordination.worker_identity import new_worker_id
from deeptutor.services.session.sqlite_store import SQLiteSessionStore
async def run():
    store = SQLiteSessionStore(Path(sys.argv[1]))
    session = await store.ensure_session(None)
    coordinator = MemoryCoordinator()
    lease = await coordinator.acquire_turn('cli-turn', session['id'], new_worker_id())
    await store.begin_turn(session['id'], 'chat', turn_id=lease.turn_id,
                          owner_id=lease.owner_id, fencing_token=lease.fencing_token)
    await store.transition_turn(lease.turn_id, sys.argv[2])
    await store.append_events(lease.turn_id, [{'type':'content', 'content':'live CLI'}])
    print('ready', flush=True)
    await asyncio.to_thread(sys.stdin.readline)
asyncio.run(run())
"""
    db = tmp_path / "shared.db"
    process = subprocess.Popen(
        [sys.executable, "-c", script, str(db), status],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        ready = await asyncio.wait_for(asyncio.to_thread(process.stdout.readline), 15)
        assert ready == "ready\n", process.stderr.read() if not ready else ready
        store = SQLiteSessionStore(db)
        coordinator = MemoryCoordinator()
        recovery = TurnRecoveryService(coordinator, store)
        runtime = AsyncMock()
        runtime.start_turn.side_effect = ActiveTurnConflict("Session already has an active turn")
        application = TurnApplicationService(
            SimpleNamespace(get=lambda: store), SimpleNamespace(get=lambda _: runtime), coordinator
        )
        original = await store.get_events("cli-turn")
        for _ in range(3):
            assert await recovery.recover_once() == 0
        assert not await application.cancel_turn("cli-turn")
        assert not await application.submit_user_reply("cli-turn", text="continue")
        session_id = (await store.get_turn("cli-turn"))["session_id"]
        with pytest.raises(ActiveTurnConflict):
            await application.start_turn({"session_id": session_id, "content": "next"})
        runtime.start_turn.assert_awaited_once()
        assert (await store.get_turn("cli-turn"))["status"] == status
        assert await store.get_events("cli-turn") == original
        process.stdin.write("\n")
        process.stdin.flush()
        await asyncio.to_thread(process.wait, 5)
        # Windows keeps a just-exited PID visible to psutil for a few
        # milliseconds, so a single immediate tick can legitimately defer.
        recovered = 0
        for _ in range(100):
            recovered = await recovery.recover_once()
            if recovered:
                break
            await asyncio.sleep(0.02)
        assert recovered == 1
        assert (await store.get_turn("cli-turn"))["failure_code"] == "worker_lost"
        assert [event["seq"] for event in await store.get_events("cli-turn")] == [1, 2, 3]
        assert await recovery.recover_once() == 0
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=5)
        for stream in (process.stdin, process.stdout, process.stderr):
            stream.close()


def test_worker_identity_handles_pid_reuse_legacy_and_inaccessible_processes(monkeypatch):
    import os
    import socket
    import time

    import psutil

    from deeptutor.runtime.coordination import worker_identity as identity

    owner = identity.new_worker_id()
    assert identity.owner_process_may_be_alive({"owner_id": owner})
    parts = owner.split(":")
    parts[-1] = str(float(parts[-1]) - 100)
    assert not identity.owner_process_may_be_alive({"owner_id": ":".join(parts)})
    legacy = f"{socket.gethostname()}:{os.getpid()}:old"
    assert identity.owner_process_may_be_alive({"owner_id": legacy, "created_at": time.time()})
    assert not identity.owner_process_may_be_alive({"owner_id": legacy, "created_at": 1})
    assert identity.owner_process_may_be_alive({"owner_id": "another-host:123:old"})

    def denied(pid):
        raise psutil.AccessDenied(pid)

    monkeypatch.setattr(identity.psutil, "Process", denied)
    assert identity.owner_process_may_be_alive({"owner_id": owner})


@pytest.mark.asyncio
async def test_locally_expired_lease_still_recovers_even_while_owner_process_exists(tmp_path):
    from deeptutor.runtime.coordination.worker_identity import new_worker_id

    store = SQLiteSessionStore(tmp_path / "expired.db")
    session = await store.ensure_session(None)
    coordinator = MemoryCoordinator(lease_ttl_seconds=-1)
    lease = await coordinator.acquire_turn("expired", session["id"], new_worker_id())
    await store.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    assert await TurnRecoveryService(coordinator, store).recover_once() == 1


@pytest.fixture
def recovery_ledger(tmp_path, monkeypatch):
    from deeptutor.services.plans import store as plans_module
    from tests.services.plans.conftest import install_price_catalog, make_priced_payload

    clock = [1_800_000_000.0]
    ledger = PlanStore(tmp_path / "plans.sqlite3", clock=lambda: clock[0])
    install_price_catalog(monkeypatch)
    payload = {
        "operation_id": "fixture-template",
        "kind": "plan",
        "enabled": True,
        "name": "恢复账本隔离测试",
        "level": 1,
        "duration_days": 14,
        "total_points": "0.000100",
        "weekly_points": "0.000008",
        "models": [
            {
                "profile_id": "fixture",
                "model_id": "fixture",
                "meter_id": "openai_text_v1",
                "rates": {
                    "input": "1",
                    "output": "1",
                    "cache_read": "0",
                    "cache_write": "0",
                    "reasoning": "0",
                },
            }
        ],
    }
    template = ledger.save_template(
        "fixture-admin", make_priced_payload(ledger, "fixture-admin", payload)
    )
    ledger.apply_action(
        "fixture-admin",
        {
            "operation_id": "fixture-activate",
            "action": "activate",
            "account_id": "student",
            "template_id": template["template_id"],
            "version": template["version"],
            "period_id": None,
            "expected_revision": None,
            "source_note": "隔离测试授权",
        },
    )
    monkeypatch.setattr(plans_module, "get_plan_store", lambda: ledger)
    return ledger, clock


def _ledger_rows(ledger):
    with closing(sqlite3.connect(ledger.path)) as db:
        return {
            table: {
                key: json.loads(body)
                for key, body in db.execute(
                    f"SELECT {key_column}, body FROM {table} ORDER BY {key_column}"
                )
            }
            for table, key_column in (
                ("attempts", "id"),
                ("executions", "operation_id"),
                ("periods", "id"),
            )
        }


async def _expired_accounted_turn(tmp_path, recovery_ledger):
    ledger, clock = recovery_ledger
    repository = SQLiteSessionStore(tmp_path / "turns.db")
    session = await repository.ensure_session(None)
    coordinator = MemoryCoordinator(lease_ttl_seconds=0.01)
    lease = await coordinator.acquire_turn("turn-accounted", session["id"], "lost-worker")
    assert lease is not None
    await repository.begin_turn(
        session["id"],
        "chat",
        turn_id=lease.turn_id,
        owner_id=lease.owner_id,
        fencing_token=lease.fencing_token,
    )
    identity = BillingIdentity("student", "original-operation", "original-execution", "turn")
    payload = {"user_message": "保留原正文", "client_submission_id": identity.operation_id}
    assert ledger.begin_execution(identity, payload)["created"] is True
    ledger.bind_execution(identity, session["id"], lease.turn_id)
    ledger.reserve_attempt(identity, "fixture", "fixture", 3, "openai_text_v1", "reserved-attempt")
    sent = ledger.reserve_attempt(
        identity, "fixture", "fixture", 4, "openai_text_v1", "sent-attempt"
    )
    ledger.mark_sent(sent["attempt_id"], sent["fence"])
    other = BillingIdentity("student", "other-operation", "other-execution", "turn")
    ledger.begin_execution(other, {"user_message": "其他执行"})
    ledger.bind_execution(other, session["id"], "other-turn")
    ledger.reserve_attempt(other, "fixture", "fixture", 1, "openai_text_v1", "other-attempt")
    await coordinator.publish_event(lease.turn_id, {"type": "content", "content": "未完成正文保留"})
    assert await repository.get_events(lease.turn_id) == []
    await asyncio.sleep(0.02)
    assert await coordinator.list_expired_turn_ids() == [lease.turn_id]
    return SimpleNamespace(
        ledger=ledger,
        clock=clock,
        repository=repository,
        coordinator=coordinator,
        lease=lease,
        session=session,
        identity=identity,
        payload=payload,
    )


async def _recover(context, entry):
    if entry == "leader":
        return await TurnRecoveryService(context.coordinator, context.repository).recover_once()
    from deeptutor.app.service import TurnApplicationService

    service = TurnApplicationService(
        SimpleNamespace(get=lambda: context.repository),
        SimpleNamespace(get=lambda _store: None),
        context.coordinator,
    )
    return await service._reap_unowned_live_turn(context.lease.turn_id)


@pytest.mark.asyncio
async def test_recovery_expired_list_does_not_reap_new_live_lease(
    tmp_path,
    monkeypatch,
    recovery_ledger,
) -> None:
    context = await _expired_accounted_turn(tmp_path, recovery_ledger)
    before = _ledger_rows(context.ledger)
    list_expired = context.coordinator.list_expired_turn_ids
    fresh = []

    async def stale_list_after_new_owner():
        ids = await list_expired()
        context.coordinator.lease_ttl_seconds = 30
        lease = await context.coordinator.acquire_turn(
            context.lease.turn_id, context.session["id"], "new-worker"
        )
        assert lease is not None and lease.fencing_token > context.lease.fencing_token
        fresh.append(lease)
        with context.repository._connect() as db:
            db.execute(
                "UPDATE turns SET owner_id=?, fencing_token=? WHERE id=?",
                (lease.owner_id, lease.fencing_token, lease.turn_id),
            )
        return ids

    monkeypatch.setattr(context.coordinator, "list_expired_turn_ids", stale_list_after_new_owner)
    assert await _recover(context, "leader") == 0
    assert _ledger_rows(context.ledger) == before
    turn = await context.repository.get_turn(context.lease.turn_id)
    assert turn["status"] == "running"
    assert turn["fencing_token"] == fresh[0].fencing_token
    assert await context.coordinator.get_lease(context.lease.turn_id) == fresh[0]
    assert await context.repository.get_events(context.lease.turn_id) == []
    assert await context.coordinator.release_turn(fresh[0]) is True
    assert await list_expired() == [context.lease.turn_id]


@pytest.mark.asyncio
@pytest.mark.parametrize("entry", ["leader", "interactive"])
@pytest.mark.parametrize("race", ["new_fence", "completed"])
async def test_recovery_terminal_cas_failure_keeps_accounting_unchanged(
    tmp_path,
    monkeypatch,
    recovery_ledger,
    entry,
    race,
) -> None:
    context = await _expired_accounted_turn(tmp_path, recovery_ledger)
    before = _ledger_rows(context.ledger)
    transition = context.repository.transition_turn

    async def race_before_terminal_cas(turn_id, status, **kwargs):
        if race == "new_fence":
            with context.repository._connect() as db:
                db.execute("UPDATE turns SET fencing_token=fencing_token+1 WHERE id=?", (turn_id,))
        else:
            assert await transition(turn_id, "completed", fencing_token=context.lease.fencing_token)
        return await transition(turn_id, status, **kwargs)

    monkeypatch.setattr(context.repository, "transition_turn", race_before_terminal_cas)
    assert not await _recover(context, entry)
    assert _ledger_rows(context.ledger) == before
    # 官方 v1.7.5 会先保存过期 worker 未落盘的事件，再做终态围栏；围栏失败时不写终态事件、不对账。
    events = await context.repository.get_events(context.lease.turn_id)
    assert not {"error", "done"} & {event["type"] for event in events}


def _assert_original_attempts_pending(context, before):
    after = _ledger_rows(context.ledger)
    assert set(after["attempts"]) == set(before["attempts"])
    for attempt_id in ("reserved-attempt", "sent-attempt"):
        old = before["attempts"][attempt_id]
        current = after["attempts"][attempt_id]
        assert current == {
            **old,
            "status": "pending_reconciliation",
            "pending_reason": "worker_lost",
        }
        assert current["snapshot"]["week_index"] == 0
    assert after["attempts"]["other-attempt"] == before["attempts"]["other-attempt"]
    assert after["executions"]["other-operation"] == before["executions"]["other-operation"]
    execution = after["executions"][context.identity.operation_id]
    assert execution["state"] == "pending_reconciliation"
    assert execution["execution_id"] == context.identity.execution_id
    assert execution["result"] == {
        "session_id": context.session["id"],
        "turn_id": context.lease.turn_id,
        "status": "failed",
    }
    for period_id, old in before["periods"].items():
        expected = json.loads(json.dumps(old))
        expected["base"]["pending_units"] += 7
        expected["weeks"]["0"]["pending_units"] += 7
        assert after["periods"][period_id] == expected
    claim = context.ledger.begin_execution(context.identity, context.payload)
    assert claim["created"] is False
    assert claim["turn_id"] == context.lease.turn_id
    assert _ledger_rows(context.ledger) == after


@pytest.mark.asyncio
@pytest.mark.parametrize("entry", ["leader", "interactive"])
async def test_worker_lost_preserves_original_holds_week_rates_and_replay(
    tmp_path,
    recovery_ledger,
    entry,
) -> None:
    context = await _expired_accounted_turn(tmp_path, recovery_ledger)
    before = _ledger_rows(context.ledger)
    context.clock[0] += WEEK_SECONDS + 1
    assert await _recover(context, entry) == 1
    _assert_original_attempts_pending(context, before)
    turn = await context.repository.get_turn(context.lease.turn_id)
    assert (turn["status"], turn["failure_code"], turn["retryable"]) == (
        "failed",
        "worker_lost",
        True,
    )
    events = await context.repository.get_events(context.lease.turn_id)
    assert [event["type"] for event in events] == ["content", "error", "done"]
    assert events[0]["content"] == "未完成正文保留"
    if entry == "leader":
        assert await context.coordinator.list_expired_turn_ids() == []
        after = _ledger_rows(context.ledger)
        assert await _recover(context, entry) == 0
        assert _ledger_rows(context.ledger) == after


@pytest.mark.asyncio
@pytest.mark.parametrize("entry", ["leader", "interactive"])
async def test_worker_lost_sqlite_failure_does_not_ack_and_original_recovery_retries(
    tmp_path,
    recovery_ledger,
    caplog,
    entry,
) -> None:
    context = await _expired_accounted_turn(tmp_path, recovery_ledger)
    before = _ledger_rows(context.ledger)
    with closing(sqlite3.connect(context.ledger.path)) as db:
        db.execute("""CREATE TRIGGER fail_recovery BEFORE UPDATE ON attempts
                      WHEN NEW.id='sent-attempt'
                      BEGIN SELECT RAISE(ABORT, 'fixture recovery ledger failure'); END""")
        db.commit()
    if entry == "leader":
        assert await _recover(context, entry) == 0
        assert "PlanAccessError" in caplog.text
    else:
        with pytest.raises(PlanAccessError) as captured:
            await _recover(context, entry)
        assert captured.value.code == "ledger_unavailable"
    assert _ledger_rows(context.ledger) == before
    turn = await context.repository.get_turn(context.lease.turn_id)
    assert (turn["status"], turn["failure_code"]) == ("failed", "worker_lost")
    # 官方 v1.7.5 的终态迁移与终态事件在同一事务里写入；对账失败只是不确认过期标记，留待重试。
    assert await context.coordinator.list_expired_turn_ids() == [context.lease.turn_id]
    assert [
        event["type"] for event in await context.repository.get_events(context.lease.turn_id)
    ] == ["content", "error", "done"]
    with closing(sqlite3.connect(context.ledger.path)) as db:
        db.execute("DROP TRIGGER fail_recovery")
        db.commit()
    # 重试按已是 worker_lost 的终态行补做对账（不再重复写事件），返回 False 并确认过期标记。
    assert not await _recover(context, entry)
    _assert_original_attempts_pending(context, before)
    assert (await context.repository.get_events(context.lease.turn_id))[0][
        "content"
    ] == "未完成正文保留"
    assert await TurnRecoveryService(context.coordinator, context.repository).recover_once() == 0
    assert await context.coordinator.list_expired_turn_ids() == []
    _assert_original_attempts_pending(context, before)
