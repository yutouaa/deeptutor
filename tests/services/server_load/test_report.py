"""后台「服务器」页、某一刻、现场和导出：都从记录算，读不到的不写成 0。"""

from __future__ import annotations

from datetime import datetime
from io import BytesIO
import time

from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import load_workbook
import pytest

from deeptutor.api.routers import server_load
from deeptutor.services.server_load import report as report_module
from deeptutor.services.server_load.export import build_load_workbook
from deeptutor.services.server_load.recorder import summarize
from deeptutor.services.server_load.report import build_incident, build_moment, build_server_load
from deeptutor.services.server_load.store import Incident, LoadStore, Run, store_path

GB = 1024**3
#: 离整点远一点，免得一格正好切在边上。
NOW = 1_766_650_000.0 // 300 * 300 + 150


def body(**changes):
    return {
        "seconds": 10.0,
        "cpu": 20.0,
        "cpu_peak": changes.get("cpu", 20.0),
        "steal": 0.0,
        "wait_cpu": None,
        "wait_memory": None,
        "wait_disk": None,
        "memory_used": 2 * GB,
        "memory_total": 4 * GB,
        "swap_used": 0,
        "disk_busy": 1.0,
        "disk_free": 10 * GB,
        "disk_total": 40 * GB,
        "app_cpu": 12.0,
        "app_memory": GB,
        "backend_cpu": 8.0,
        "backend_memory": GB // 2,
        "threads": 30,
        "files": 60,
        "oom_kills": 0,
        "programs": [["backend", 8.0, GB // 2, 1, 1], ["tar", 3.0, GB // 8, 2, 0]],
        "cores": 4,
        "lag": 0.01,
        "turns": 0,
        "requests": 5,
        "slowest": ["GET /api/sessions/{session_id}", 0.4],
        "waiting": 0,
        "longest": None,
        "sockets": 1,
        **changes,
    }


@pytest.fixture
def store(tmp_path):
    """``tests/conftest.py`` 已经把系统目录换到临时目录。"""
    assert str(store_path()).startswith(str(tmp_path))
    return LoadStore(store_path())


@pytest.fixture(autouse=True)
def asking(monkeypatch):
    """账本里的提问，默认一次都没有。"""
    turns: list[dict] = []
    ledger = type("Ledger", (), {"turn_log": lambda self, since: turns})()
    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: ledger)
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.list_user_info",
        lambda: [{"id": "u1", "username": "小明"}],
    )
    return turns


def add(store, at, worker="w1", **changes):
    row = body(**changes)
    store.add(worker, at, row, row)


def test_nothing_recorded_yet_is_not_a_row_of_zeros():
    load = build_server_load("day", now=NOW)
    assert load.points == [] and load.now is None and load.recording_since is None
    assert not load.recording  # 一条都没有就不能说在记
    assert not store_path().exists()  # 只是看一眼，不去建文件
    assert build_moment(NOW, now=NOW).sample is None
    assert build_incident(1) is None


def test_points_break_where_nothing_was_recorded(store):
    add(store, NOW - 1200, cpu=40.0, lag=2.0, turns=2)
    add(store, NOW - 5)
    load = build_server_load("hour", now=NOW)
    assert load.step_seconds == 30 and len(load.points) in {119, 120}
    known = [point for point in load.points if point.cpu is not None]
    assert [point.cpu for point in known] == [40.0, 20.0]
    assert known[0].lag == 2.0 and known[0].turns == 2
    assert known[0].memory == 50.0 and known[0].app_memory == 25.0  # 都是占整台机器
    assert load.points[-1].cpu == 20.0
    assert load.recording and load.now and load.now.sample and load.now.sample.cores == 4


def test_two_backends_share_a_machine_but_each_has_its_own_work(store):
    add(store, NOW - 6, "w1", cpu=60.0, turns=2, requests=5, lag=0.1)
    add(store, NOW - 2, "w2", cpu=62.0, turns=3, requests=7, lag=1.5)
    now = build_server_load("hour", now=NOW).now
    assert now and now.sample
    sample = now.sample
    assert 60 <= sample.cpu <= 62 and sample.lag == 1.5
    assert (sample.turns, sample.requests, sample.sockets) == (5, 12, 2)


def test_a_restart_is_not_two_backends_working_side_by_side(store):
    slot = NOW // 1800 * 1800 - 1800

    def record(worker, offsets, **changes):
        """和真的一样：每条明细都重写它那 5 分钟的汇总。"""
        slots = {}
        for offset in offsets:
            rows = slots.setdefault(offset // 300, [])
            rows.append(body(**changes))
            store.add(worker, slot + offset, rows[-1], summarize(rows))

    store.begin_run(Run("w1", 11, 1.0, slot - 9000))
    record("w1", range(5, 1000, 10), cpu=90.0, turns=3)
    store.end_run("w1", slot + 995)
    store.begin_run(Run("w2", 12, 2.0, slot + 1030))
    record("w2", range(1040, 1090, 10), cpu=10.0, turns=2)
    for key in ("day", "week"):
        load = build_server_load(key, now=NOW)
        known = [point for point in load.points if point.cpu is not None]
        assert max(point.turns or 0 for point in known) == 3, key
    # 一周的图上半小时一个点：前面 16 分钟 90%，后面不到 1 分钟 10%，不是一半一半。
    assert len(known) == 1 and 80 < (known[0].cpu or 0) < 90


def test_the_window_can_end_earlier_and_old_days_use_the_summaries(store):
    day = 86_400
    add(store, NOW - 3 * day, cpu=70.0)
    add(store, NOW - 20 * day, cpu=80.0)
    past = build_server_load("hour", until=NOW - 3 * day + 600, now=NOW)
    assert [point.cpu for point in past.points if point.cpu] == [70.0]
    assert past.step_seconds == 30 and datetime.fromisoformat(past.end_at).timestamp() == (
        NOW - 3 * day + 600
    )
    old = build_server_load("hour", until=NOW - 20 * day + 600, now=NOW)
    assert old.step_seconds == 300
    assert [point.cpu for point in old.points if point.cpu] == [80.0]
    month = build_server_load("month", now=NOW)
    assert [point.cpu for point in month.points if point.cpu] == [80.0, 70.0]
    # 看到以后去的，就只看到现在。
    later = build_server_load("hour", until=NOW + day, now=NOW)
    assert later.end_at == later.generated_at


def test_a_picked_stretch_shows_its_worst_ten_seconds_and_who_was_asking(store, asking):
    start = NOW - 600
    for offset, changes in ((10, {}), (20, {"cpu": 95.0}), (30, {"lag": 3.0}), (40, {})):
        add(store, start + offset, **changes)
    asking += [
        {"account_id": "u1", "is_admin": False, "mode": "chat"}
        | {"started_at": iso(start + 5), "finished_at": iso(start + 25)},
        {"account_id": "gone", "is_admin": False, "mode": "deep_solve"}
        | {"started_at": iso(start + 28), "finished_at": None},
        {"account_id": "u1", "is_admin": False, "mode": "chat"}
        | {"started_at": iso(start + 200), "finished_at": None},
    ]
    worst = build_moment(start, 300, now=NOW)
    assert worst.sample and worst.sample.lag == 3.0  # 感觉得到的停顿比 CPU 高更要紧
    assert worst.questions is not None
    assert [(one.account_id, one.username) for one in worst.questions] == [
        ("u1", "小明"),
        ("gone", None),
    ]
    assert worst.seconds == 10
    exact = build_moment(start + 21, now=NOW)
    assert exact.sample and exact.sample.cpu == 95.0
    assert build_moment(start + 3000, now=NOW + 5000).sample is None


def iso(at):
    return datetime.fromtimestamp(at).astimezone().isoformat()


def chat(started, finished):
    row = {"account_id": "u1", "is_admin": False, "mode": "chat"}
    return row | {"started_at": iso(started), "finished_at": finished and iso(finished)}


def test_an_expired_moment_lists_who_was_asking_in_those_five_minutes(store, asking):
    slot = (NOW - 20 * 86_400) // 300 * 300
    store.add("w1", slot + 125, body(), body(cpu=88.0))
    asking += [chat(slot - 100, slot - 50), chat(slot + 120, slot + 160)]
    found = build_moment(slot + 120, 40, now=NOW)
    assert found.sample and found.sample.cpu == 88.0 and found.seconds == 300
    assert [one.started_at for one in found.questions or []] == [iso(slot + 120)]


def test_the_question_that_came_just_before_a_crash_is_not_lost(store, asking):
    at = NOW - 500
    add(store, at - 10)
    add(store, at)
    asking += [chat(at + 3, None)]
    scene = {"clean": False, "killed": True, "sample": body(), "sampled_at": at}
    store.save(Incident("restart", "w2", at, at + 40, 40.0, scene))
    [listed] = store.incidents(0, NOW, 1)
    found = build_incident(listed.id or 0)
    assert found and len(found.moment.questions or []) == 1
    assert "当时还没答完的提问：1 个" in found.text
    assert len(build_moment(at, now=NOW).questions or []) == 1
    # 后面还有记录的，就只看那 10 秒里的。
    assert build_moment(at - 10, now=NOW).questions == []


def test_the_address_can_hold_any_date(store):
    add(store, time.time() - 5)
    app = FastAPI()
    app.include_router(server_load.router, prefix="/load")
    app.dependency_overrides[server_load.require_admin] = lambda: None
    client = TestClient(app)
    for address in (
        "?until=0001-01-01T00:00:00Z&range=month",
        "?until=9999-12-31T23:59:59Z",
        "/export?until=0001-01-01T00:00:00",
        "/moment?at=9999-12-31T23:59:59Z",
        "/moment?at=0001-01-01T00:00:00Z&seconds=86400",
    ):
        assert client.get(f"/load{address}").status_code == 200, address
    assert client.get("/load/incidents/7").status_code == 404
    assert client.get("/load/incidents/99999999999999999999").status_code == 422


def test_an_unreadable_ledger_is_not_nobody_asking(store, monkeypatch):
    monkeypatch.setattr(
        "deeptutor.services.plans.store.get_plan_store",
        lambda: (_ for _ in ()).throw(OSError("busy")),
    )
    add(store, NOW - 5)
    assert build_moment(NOW - 5, now=NOW).questions is None


def stall_scene(**changes):
    return {
        "seconds": 4.0,
        "cpu_seconds": 3.8,
        "gc_seconds": 0.0,
        "stacks": [
            [6, ["deeptutor/api/routers/sessions.py:9 get", "json/decoder.py:353 raw_decode"]]
        ],
        "others": [],
        "waiting": [["GET /api/sessions/{session_id}", 3.9], ["GET ?", 1.0]],
        "sample": body(lag=4.0),
        "sampled_at": NOW - 90,
        **changes,
    }


@pytest.mark.parametrize(
    ("kind", "scene", "cause", "culprit"),
    [
        ("stall", {}, "code_busy", "deeptutor/api/routers/sessions.py:9 get"),
        ("stall", {"cpu_seconds": 0.1}, "code_waiting", "deeptutor/api/routers/sessions.py:9 get"),
        ("stall", {"stacks": [[3, []]]}, "native", None),
        ("stall", {"stacks": [], "cpu_seconds": 0.0}, "starved", None),
        ("stall", {"gc_seconds": 3.0}, "gc", None),
        ("cpu", {"sample": body(cpu=95.0, app_cpu=80.0)}, "ours", "backend"),
        ("cpu", {"sample": body(cpu=9.0, app_cpu=1.0)}, "others", "tar"),
        (
            "cpu",
            {"sample": body(cpu=95.0, app_cpu=5.0, programs=[["backend", 4.0, GB, 1, 1]])},
            "others",
            None,
        ),
        # 容器里看得见的「别的程序」只占了一丁点：真正忙的在外面，不能拿它顶罪。
        (
            "cpu",
            {"sample": body(cpu=95.0, app_cpu=5.0, programs=[["curl", 0.3, GB, 1, 0]])},
            "others",
            None,
        ),
        ("cpu", {"sample": body(cpu=95.0, steal=60.0)}, "stolen", None),
        ("memory", {"sample": body(app_memory=0, memory_used=GB // 4)}, "others", "tar"),
        ("memory", {"sample": body(app_memory=2 * GB)}, "ours", "backend"),
        ("disk", {}, None, None),
        ("restart", {"clean": True, "killed": None, "sample": None}, "clean", None),
        ("restart", {"clean": False, "killed": True}, "killed", None),
        ("restart", {"clean": False, "killed": None}, "crashed", None),
    ],
)
def test_what_the_trouble_most_likely_was(store, kind, scene, cause, culprit):
    store.save(Incident(kind, "w1", NOW - 100, NOW - 60, 4.0, stall_scene(**scene)))
    [listed] = build_server_load("hour", now=NOW).incidents
    assert (listed.cause, listed.culprit) == (cause, culprit)


def test_a_scene_reads_well_as_text_and_names_nobody(store, asking):
    asking.append(
        {"account_id": "u1", "is_admin": False, "mode": "chat", "finished_at": None}
        | {"started_at": datetime.fromtimestamp(NOW - 95).astimezone().isoformat()}
    )
    store.save(Incident("stall", "w1", NOW - 100, NOW - 60, 4.0, stall_scene(), times=2))
    [listed] = build_server_load("hour", now=NOW).incidents
    scene = build_incident(listed.id)
    assert scene is not None
    assert scene.moment.questions and scene.moment.questions[0].username == "小明"
    assert scene.moment.sample and scene.moment.sample.lag == 4.0
    assert scene.stacks[0].frames[-1] == "json/decoder.py:353 raw_decode"
    for part in ("后端停顿", "最长 4.0 秒，共 2 次", "自己的代码在计算", "sessions.py:9 get"):
        assert part in scene.text
    assert "当时还没答完的提问：1 个" in scene.text and "（还没分到接口）" in scene.text
    assert "小明" not in scene.text and "u1" not in scene.text


def test_trouble_that_never_ends_only_looks_at_its_beginning(store, monkeypatch):
    seen = []
    monkeypatch.setattr(report_module, "_questions", lambda start, end: seen.append(end - start))
    at = time.time() - 5 * 86_400
    scene = {"sample": body(), "sampled_at": at, "waiting": []}
    store.save(Incident("disk", "w1", at, None, 97.0, scene))
    [listed] = store.incidents(0, time.time(), 1)
    found = build_incident(listed.id or 0)
    assert found and found.incident.ended_at is None and seen == [600]


def test_the_workbook_keeps_every_record_of_a_day_and_five_minutes_of_a_week(store):
    for ago in (700, 690, 680):
        add(store, NOW - ago)

    def rows(key):
        return load_workbook(BytesIO(build_load_workbook(key, now=NOW)[1]))["走势"].max_row - 1

    assert (rows("hour"), rows("day"), rows("week")) == (3, 3, 1)


def test_the_workbook_leaves_no_trouble_out(store):
    for ago in range(1, 1200):
        store.save(Incident("stall", "w1", NOW - ago * 60, NOW - ago * 60 + 2, 2.0, stall_scene()))
    book = load_workbook(BytesIO(build_load_workbook("day", now=NOW)[1]))
    assert book["卡顿和异常"].max_row - 1 == 1199


def test_the_workbook_opens_and_says_what_is_unknown(store):
    add(store, NOW - 700, cpu=None, cpu_peak=None, programs=[["=1+1", 1.0, GB, 1, 0]])
    store.save(Incident("stall", "w1", NOW - 100, NOW - 60, 4.0, stall_scene()))
    name, content = build_load_workbook("day", now=NOW)
    assert name.startswith("deeptutor-server-day-") and name.endswith(".xlsx")
    book = load_workbook(BytesIO(content))
    assert book.sheetnames == ["说明", "走势", "卡顿和异常"]
    header, row = book["走势"].iter_rows(values_only=True)
    numbers = dict(zip(header, row, strict=True))
    assert numbers["CPU %"] == "未知" and numbers["内存 GB"] == 2
    assert numbers["最慢的是哪个接口"] == "GET /api/sessions/{session_id}"
    assert all(cell.data_type != "f" for cell in book["走势"][2])
    trouble = list(book["卡顿和异常"].iter_rows(values_only=True))[1]
    assert trouble[2] == "后端停顿" and "raw_decode" in trouble[5]

    empty = load_workbook(BytesIO(build_load_workbook("hour", until=NOW - 9e6, now=NOW)[1]))
    assert empty["走势"].max_row == 1
