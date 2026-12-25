"""后台「服务器」页、某一刻、现场和导出：都从记录算，读不到的不写成 0。"""

from __future__ import annotations

from datetime import datetime
from io import BytesIO
import time

from openpyxl import load_workbook
import pytest

from deeptutor.services.server_load import report as report_module
from deeptutor.services.server_load.export import build_load_workbook
from deeptutor.services.server_load.report import build_incident, build_moment, build_server_load
from deeptutor.services.server_load.store import Incident, LoadStore, store_path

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
    iso = lambda at: datetime.fromtimestamp(at).astimezone().isoformat()  # noqa: E731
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
    exact = build_moment(start + 21, now=NOW)
    assert exact.sample and exact.sample.cpu == 95.0
    assert build_moment(start + 3000, now=NOW + 5000).sample is None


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
        ("cpu", {"sample": body(cpu=95.0, app_cpu=5.0)}, "others", "backend"),
        ("cpu", {"sample": body(cpu=95.0, steal=60.0)}, "stolen", None),
        ("memory", {"sample": body(app_memory=0)}, "others", "backend"),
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
