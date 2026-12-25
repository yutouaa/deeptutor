"""记录线程：真的事件循环、真的卡住它，看现场有没有留下来。"""

from __future__ import annotations

import asyncio
from contextlib import closing
import os
import sqlite3
import time

import psutil
import pytest

from deeptutor.services.server_load import recorder as recorder_module
from deeptutor.services.server_load.probe import Probe, Program, Reading
from deeptutor.services.server_load.recorder import Alarm, LoadRecorder, summarize
from deeptutor.services.server_load.requests import RequestMeter
from deeptutor.services.server_load.store import (
    DETAIL_SECONDS,
    SLOT_SECONDS,
    Incident,
    LoadStore,
    Run,
)


@pytest.fixture
def store(tmp_path):
    return LoadStore(tmp_path / "server-load" / "load.sqlite3")


def sleeping_on_the_loop(seconds: float) -> None:
    time.sleep(seconds)


def computing_on_the_loop(seconds: float) -> None:
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        sum(range(1000))


async def record(store, tmp_path, work, *, turns=lambda: 0, meter=None):
    recorder = LoadRecorder(
        "worker-1",
        turns,
        open_store=lambda: store,
        make_probe=lambda: Probe(tmp_path),
        meter=meter or RequestMeter(),
    )
    await recorder.start()
    await asyncio.sleep(0.6)
    await work()
    await asyncio.sleep(0.6)
    await recorder.stop()
    return recorder


@pytest.mark.asyncio
async def test_a_blocked_loop_leaves_the_line_it_was_stuck_on(store, tmp_path):
    meter = RequestMeter()
    route = type("Route", (), {"path": "/api/sessions/{session_id}"})()

    async def work():
        meter.begin({"type": "http", "method": "GET", "path": "/api/sessions/私密", "route": route})
        sleeping_on_the_loop(1.8)

    await record(store, tmp_path, work, meter=meter)
    [stall] = store.incidents(0, time.time(), 10)
    assert stall.kind == "stall" and 1.0 < stall.worst < 2.5 and stall.ended_at
    seen, frames = stall.scene["stacks"][0]
    assert seen >= 2
    assert frames[-1].endswith(" sleeping_on_the_loop") and "test_recorder.py:" in frames[-1]
    assert stall.scene["cpu_seconds"] < 0.9  # 在等，不是在算
    [[waited, seconds]] = stall.scene["waiting"]
    assert waited == "GET /api/sessions/{session_id}" and seconds > 0
    assert "私密" not in str(stall.scene)


@pytest.mark.asyncio
async def test_computing_and_waiting_are_told_apart(store, tmp_path):
    async def work():
        computing_on_the_loop(1.8)

    await record(store, tmp_path, work)
    [stall] = store.incidents(0, time.time(), 10)
    assert stall.scene["cpu_seconds"] / stall.scene["seconds"] > 0.6


@pytest.mark.asyncio
async def test_a_loop_that_keeps_up_leaves_nothing(store, tmp_path):
    async def work():
        for _ in range(4):
            sleeping_on_the_loop(0.2)
            await asyncio.sleep(0)

    await record(store, tmp_path, work)
    assert store.incidents(0, time.time(), 10) == []


@pytest.mark.asyncio
async def test_stalls_close_together_are_one_line(store, tmp_path):
    async def work():
        sleeping_on_the_loop(1.7)
        await asyncio.sleep(0.8)
        sleeping_on_the_loop(2.4)

    await record(store, tmp_path, work)
    [stall] = store.incidents(0, time.time(), 10)
    assert stall.times == 2 and stall.worst > 1.8


@pytest.mark.asyncio
async def test_a_loop_that_never_comes_back_is_written_down_early(store, tmp_path, monkeypatch):
    """进程这时候被杀的话，停在哪儿已经在盘上了。"""
    monkeypatch.setattr(recorder_module, "_WRITE_EARLY", 1.2)
    midway = []

    def stuck():
        time.sleep(2.2)
        midway.extend(store.incidents(0, time.time(), 10))
        time.sleep(0.4)

    async def work():
        stuck()

    await record(store, tmp_path, work)
    [open_one] = midway
    assert open_one.ended_at is None and open_one.scene["stacks"][0][1][-1].endswith(" stuck")
    [closed] = store.incidents(0, time.time(), 10)
    assert (closed.id, closed.times) == (open_one.id, 1) and closed.worst > open_one.worst


@pytest.mark.asyncio
async def test_samples_are_written_on_time_with_the_slot_summary(store, tmp_path, monkeypatch):
    monkeypatch.setattr(recorder_module, "DETAIL_SECONDS", 0.5)
    meter = RequestMeter()

    async def work():
        meter.answered(meter.begin({"type": "http", "method": "GET"}))
        await asyncio.sleep(0.8)

    await record(store, tmp_path, work, turns=lambda: 3, meter=meter)
    samples = store.samples(DETAIL_SECONDS, 0, time.time())
    assert len(samples) >= 2
    last = samples[-1].body
    assert last["turns"] == 3 and last["backend_memory"] > 0 and last["memory_total"] > 0
    assert sum(one.body["requests"] for one in samples) == 1
    slots = store.samples(SLOT_SECONDS, 0, time.time())
    assert sum(slot.body["requests"] for slot in slots) == 1
    assert store.open_runs() == []  # 正常关掉了


@pytest.mark.asyncio
async def test_a_full_disk_never_reaches_the_app(store, tmp_path, monkeypatch, caplog):
    monkeypatch.setattr(recorder_module, "DETAIL_SECONDS", 0.3)
    monkeypatch.setattr(store, "add", lambda *_: (_ for _ in ()).throw(sqlite3.OperationalError()))

    async def work():
        await asyncio.sleep(1.2)

    await record(store, tmp_path, work)
    assert caplog.text.count("Could not record the server load") == 1


@pytest.mark.asyncio
async def test_a_backend_that_vanished_is_noticed_at_the_next_start(store, tmp_path):
    gone_at = time.time() - 40
    store.begin_run(Run("old", 4_000_000, 1.0, gone_at - 500))
    body = {"oom_kills": None, "marker": 1}
    store.add("old", gone_at, body, body)
    store.save(Incident("memory", "old", gone_at - 20, None, 96.0, {"sample": body}))

    async def work():
        pass

    await record(store, tmp_path, work)
    restart, memory = store.incidents(0, time.time(), 10)
    assert restart.kind == "restart" and restart.scene["clean"] is False
    assert restart.started_at == gone_at and 39 < restart.worst < 60
    assert restart.scene["sample"]["marker"] == 1
    assert memory.ended_at == gone_at  # 没收尾的跟着收尾

    await record(store, tmp_path, work)  # 这一次上一个是正常关掉的
    newest = store.incidents(0, time.time(), 10)[0]
    assert newest.kind == "restart" and newest.scene["clean"] is True


@pytest.mark.asyncio
async def test_another_worker_still_running_is_not_a_crash(store, tmp_path):
    me = psutil.Process()
    store.begin_run(Run("sibling", os.getpid(), me.create_time(), time.time() - 5))

    async def work():
        pass

    await record(store, tmp_path, work)
    assert store.incidents(0, time.time(), 10) == []
    assert [run.worker for run in store.open_runs()] == ["sibling"]


def test_an_alarm_needs_patience_and_ends_when_things_calm_down():
    alarm = Alarm("cpu", 90, 80, patience=3)
    feed = lambda at, value: alarm.feed(at, value, "w", lambda: {"at": at})  # noqa: E731
    assert not feed(0, 99) and not feed(10, 50)  # 一下子就过去的不算
    assert [feed(at, 95) for at in (20, 30, 40)] == [False, False, True]
    assert alarm.incident.started_at == 20 and alarm.incident.ended_at is None
    assert not feed(50, 92)  # 没有更糟，不用重写
    assert feed(60, 99) and alarm.incident.scene == {"at": 60}
    assert [feed(at, 70) for at in (70, 80)] == [False, False]
    assert not feed(90, 85) and not feed(100, None)  # 又上来了：重新数
    assert [feed(at, 70) for at in (110, 120, 130)] == [False, False, True]
    assert alarm.incident.ended_at == 130
    alarm.settle()
    assert alarm.incident is None


def _reading(cpu, memory, programs=()):
    fields = dict.fromkeys(Reading.__dataclass_fields__, None)
    return Reading(
        **{**fields, "seconds": 10.0, "cpu": cpu, "memory_used": memory, "programs": programs}
    )


def test_a_slot_keeps_the_peak_and_says_who_was_busiest():
    from deeptutor.services.server_load.requests import Taken, Waiting

    def body(cpu, memory, who, lag, slowest=None):
        reading = _reading(cpu, memory, (Program(who, cpu, 1, 1, True),))
        return recorder_module._body(reading, Taken(2, slowest, 1), lag, 0, 4)

    whole = summarize(
        [
            body(10, 500, "web", 0.01, Waiting("GET /a", 0.2)),
            body(90, 700, "backend", 2.5, Waiting("GET /b", 3.0)),
            body(20, 600, "web", 0.02),
        ]
    )
    assert (whole["cpu"], whole["cpu_peak"], whole["memory_used"]) == (40.0, 90, 700)
    assert (whole["lag"], whole["requests"], whole["slowest"]) == (2.5, 6, ["GET /b", 3.0])
    assert whole["programs"][0][0] == "backend"
    assert whole["steal"] is None  # 读不到的还是读不到，不变成 0


def test_old_records_are_dropped_and_a_damaged_file_starts_over(store):
    now = time.time()
    day = 86_400
    for age in (0, 8, 61):
        store.add("w", now - age * day, {"age": age}, {"age": age})
        store.save(Incident("cpu", "w", now - age * 2 * day, now, 95.0, {}))
    store.prune(now)
    assert [one.body["age"] for one in store.samples(DETAIL_SECONDS, 0, now)] == [0]
    assert [one.body["age"] for one in store.samples(SLOT_SECONDS, 0, now)] == [8, 0]
    assert store.count_incidents(0, now) == 2

    with closing(sqlite3.connect(store.path)) as db:
        db.execute("PRAGMA journal_mode=DELETE")
    store.path.write_bytes(b"not a database, " * 200)
    assert LoadStore(store.path).recording_since() is None
    assert store.path.with_name("load.damaged.sqlite3").exists()
