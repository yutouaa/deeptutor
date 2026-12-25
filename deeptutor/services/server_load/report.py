"""后台「服务器」页：这段时间的走势、发生过的卡顿和异常，以及某一刻的现场。

只有数字、接口的样子、代码的行号，和「当时谁在提问」（来自套餐账本，同样没有内容）。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime
import logging
import time
from typing import Any, Literal

from pydantic import BaseModel

from deeptutor.services.wechat.messages import LOCAL_TZ

from .recorder import STALL_SECONDS, recording_enabled, summarize
from .stacks import own_line
from .store import (
    DETAIL_DAYS,
    DETAIL_SECONDS,
    SLOT_SECONDS,
    Incident,
    IncidentKind,
    LoadStore,
    Sample,
    store_path,
)

logger = logging.getLogger(__name__)

RangeKey = Literal["hour", "day", "week", "month"]

#: 每个时间段多长、图上多少秒一个点。
RANGES: dict[RangeKey, tuple[int, int]] = {
    "hour": (3_600, 30),
    "day": (86_400, 300),
    "week": (7 * 86_400, 1_800),
    "month": (30 * 86_400, 7_200),
}
#: 列表里最多给多少条卡顿和异常。
MAX_LISTED = 100
#: 一直没结束的（磁盘一直快满着），只看开头这么久里谁在提问。
_LONGEST_LOOK = 600.0
#: 还在答的提问，一个小时以前开始的不会是真的还在答。
_LONGEST_QUESTION = 3_600.0

Cause = Literal[
    # stall：自己的代码在算 / 在等、底层库在算、垃圾回收、没轮到它跑
    "code_busy",
    "code_waiting",
    "native",
    "gc",
    "starved",
    # cpu、memory：主要是本应用、是别的程序；cpu 还可能是被宿主机占走
    "ours",
    "others",
    "stolen",
    # restart：正常关掉的、内存不够被系统杀掉、没说再见就没了
    "clean",
    "killed",
    "crashed",
]


class LoadPoint(BaseModel):
    """图上的一个点。除了 ``at`` 都可能是空：那段时间没有记录，不是 0。"""

    at: str
    cpu: float | None = None
    #: 这一段里最忙的那 10 秒。
    cpu_peak: float | None = None
    app_cpu: float | None = None
    #: 内存用掉百分之几，本应用占其中的百分之几（都是占整台机器）。
    memory: float | None = None
    app_memory: float | None = None
    #: 后端最长停顿了几秒。
    lag: float | None = None
    #: 同时在答的提问最多几个。
    turns: int | None = None


class ProgramLoad(BaseModel):
    name: str
    cpu: float
    memory: int
    count: int
    ours: bool


class WaitingRequest(BaseModel):
    #: 接口的样子，``?`` 是还没分到接口。
    route: str
    seconds: float


class ServerSample(BaseModel):
    """某一刻（前 10 秒）的全部数。读不到的是空。"""

    at: str
    cores: int
    cpu: float | None
    steal: float | None
    wait_cpu: float | None
    wait_memory: float | None
    wait_disk: float | None
    memory_used: int | None
    memory_total: int | None
    swap_used: int | None
    disk_busy: float | None
    disk_free: int | None
    disk_total: int | None
    app_cpu: float | None
    app_memory: int | None
    backend_cpu: float | None
    backend_memory: int | None
    threads: int | None
    files: int | None
    lag: float
    turns: int
    requests: int
    slowest: WaitingRequest | None
    #: 开着的网页连接数，大约是有几个人开着聊天页。
    sockets: int
    programs: list[ProgramLoad]


class LoadIncident(BaseModel):
    id: int
    kind: IncidentKind
    started_at: str
    #: 空表示还没结束。
    ended_at: str | None
    #: 合在这一条里的有几次。
    times: int
    #: stall、restart 是秒数，其余是百分之几。
    worst: float
    cause: Cause | None
    #: 最该看的地方：停在哪一行，或者最占 CPU / 内存的是哪个程序。
    culprit: str | None


class QuestionThen(BaseModel):
    """当时还没答完的一次提问；没有内容。"""

    account_id: str
    #: 账号已经删掉是空。
    username: str | None
    is_admin: bool
    mode: str
    started_at: str
    finished_at: str | None


class ServerMoment(BaseModel):
    at: str
    #: 那时候没有记录是空。
    sample: ServerSample | None
    #: 账本读不出来是空。
    questions: list[QuestionThen] | None


class ServerLoad(BaseModel):
    range: RangeKey
    generated_at: str
    #: 图上是从什么时候到什么时候。
    start_at: str
    end_at: str
    step_seconds: int
    #: 现在有没有在记；关掉了、或者记录线程没起来都是假。
    recording: bool
    #: 最早的一条记录；从没记过是空。
    recording_since: str | None
    #: 刚过去的 10 秒；现在没在记就是空。
    now: ServerMoment | None
    points: list[LoadPoint]
    incidents: list[LoadIncident]
    #: 这段时间一共多少条，``incidents`` 里最多列最近 100 条。
    incident_count: int


class SeenStack(BaseModel):
    #: 看了几眼都停在这里。
    seen: int
    #: 从外到里，最后一行是停住的地方。
    frames: list[str]


class IncidentScene(BaseModel):
    incident: LoadIncident
    moment: ServerMoment
    #: 停顿最久的那次，后端自己用了多少秒 CPU、多少秒在回收内存；不是 stall 时是空。
    cpu_seconds: float | None
    gc_seconds: float | None
    stacks: list[SeenStack]
    #: 别的线程里同时在跑的。
    others: list[str]
    waiting: list[WaitingRequest]
    #: 可以整段复制给开发看的文字；里面没有学生的名字。
    text: str


def _iso(at: float) -> str:
    return datetime.fromtimestamp(at, LOCAL_TZ).isoformat(timespec="seconds")


def _share(part: float | None, whole: float | None) -> float | None:
    return round(part / whole * 100, 1) if part is not None and whole else None


#: 几个后端进程各记各的：同一台机器的数取大的，各自的活加起来。
_ADDED = ("turns", "requests", "sockets")


def _together(samples: Iterable[Sample]) -> dict[str, Any] | None:
    by_worker: dict[str, list[dict[str, Any]]] = {}
    for sample in samples:
        by_worker.setdefault(sample.worker, []).append(sample.body)
    if not by_worker:
        return None
    bodies = [summarize(rows) for rows in by_worker.values()]
    whole = summarize(bodies)
    for key in _ADDED:
        whole[key] = sum(body[key] for body in bodies)
    return whole


def _point(at: float, body: Mapping[str, Any] | None) -> LoadPoint:
    if body is None:
        return LoadPoint(at=_iso(at))
    return LoadPoint(
        at=_iso(at),
        cpu=body["cpu"],
        cpu_peak=body["cpu_peak"],
        app_cpu=body["app_cpu"],
        memory=_share(body["memory_used"], body["memory_total"]),
        app_memory=_share(body["app_memory"], body["memory_total"]),
        lag=body["lag"],
        turns=body["turns"],
    )


def _points(samples: list[Sample], start: float, end: float, step: int) -> list[LoadPoint]:
    """每 ``step`` 秒一个点；没有记录的那几段也在，数是空的，图上才断得开。"""
    buckets: dict[int, list[Sample]] = {}
    for sample in samples:
        buckets.setdefault(int(sample.at // step), []).append(sample)
    last = int(end // step)
    if last not in buckets:  # 最后这一格才刚开始，还没轮到记
        last -= 1
    return [
        _point(slot * step, _together(buckets.get(slot, ())))
        for slot in range(int(start // step) + 1, last + 1)
    ]


def _sample(at: float, body: Mapping[str, Any] | None) -> ServerSample | None:
    if body is None:
        return None
    slowest = body["slowest"]
    return ServerSample.model_validate(
        {
            **body,
            "at": _iso(at),
            "slowest": slowest and {"route": slowest[0], "seconds": slowest[1]},
            "programs": [
                {"name": name, "cpu": cpu, "memory": memory, "count": count, "ours": bool(ours)}
                for name, cpu, memory, count, ours in body["programs"]
            ],
        }
    )


def _most(body: Mapping[str, Any] | None, column: int) -> str | None:
    """最占 CPU（1）或内存（2）的程序。"""
    programs = body["programs"] if body else []
    return max(programs, key=lambda row: row[column])[0] if programs else None


def _cause(incident: Incident) -> tuple[Cause | None, str | None]:
    scene = incident.scene
    body = scene.get("sample")
    if incident.kind == "restart":
        cause: Cause = "clean" if scene["clean"] else "killed" if scene["killed"] else "crashed"
        return cause, None
    if incident.kind == "stall":
        seconds = scene["seconds"] or 1
        busy = scene["cpu_seconds"] / seconds > 0.6
        if scene["gc_seconds"] / seconds > 0.5:
            return "gc", None
        doing = next((frames for _seen, frames in scene["stacks"] if frames), None)
        if doing:
            return "code_busy" if busy else "code_waiting", own_line(doing) or doing[-1]
        return "native" if busy else "starved", None
    if body is None or incident.kind == "disk":
        return None, None
    if incident.kind == "cpu":
        if (body["steal"] or 0) > 30:
            return "stolen", None
        ours = (body["app_cpu"] or 0) >= (body["cpu"] or 0) / 2
        return "ours" if ours else "others", _most(body, 1)
    ours = (body["app_memory"] or 0) >= (body["memory_used"] or 0) / 2
    return "ours" if ours else "others", _most(body, 2)


def listed_incident(incident: Incident) -> LoadIncident:
    cause, culprit = _cause(incident)
    return LoadIncident(
        id=incident.id or 0,
        kind=incident.kind,
        started_at=_iso(incident.started_at),
        ended_at=None if incident.ended_at is None else _iso(incident.ended_at),
        times=incident.times,
        worst=round(incident.worst, 1),
        cause=cause,
        culprit=culprit,
    )


def open_history() -> LoadStore | None:
    """已经有的记录；从没记过是空（只是看一眼页面，不去建文件）。"""
    path = store_path()
    return LoadStore(path) if path.exists() else None


def detail_kept(at: float, now: float) -> bool:
    return at > now - DETAIL_DAYS * 86_400


def window(key: RangeKey, until: float | None, now: float) -> tuple[float, float, int, int]:
    """``(开始, 结束, 几秒一个点, 读哪一种记录)``。明细已经过期的那几天只剩 5 分钟一条。"""
    length, step = RANGES[key]
    end = now if until is None else min(until, now)
    start = end - length
    if step >= SLOT_SECONDS or not detail_kept(start, now):
        return start, end, max(step, SLOT_SECONDS), SLOT_SECONDS
    return start, end, step, DETAIL_SECONDS


def build_server_load(
    key: RangeKey, until: float | None = None, now: float | None = None
) -> ServerLoad:
    """``until`` 是看到什么时候为止；不给就看到现在。"""
    now = time.time() if now is None else now
    start, end, step, span = window(key, until, now)
    store = open_history()
    since = store.recording_since() if store else None
    report = ServerLoad(
        range=key,
        generated_at=_iso(now),
        start_at=_iso(start),
        end_at=_iso(end),
        step_seconds=step,
        recording=recording_enabled(),
        recording_since=None,
        now=None,
        points=[],
        incidents=[],
        incident_count=0,
    )
    if store is None:
        return report
    latest = store.samples(DETAIL_SECONDS, now - 3 * DETAIL_SECONDS, now)
    current = [sample for sample in latest if sample.at > latest[-1].at - DETAIL_SECONDS]
    report.recording = bool(latest)
    report.recording_since = None if since is None else _iso(since)
    if current:
        at = current[-1].at
        report.now = ServerMoment(
            at=_iso(at),
            sample=_sample(at, _together(current)),
            questions=_questions(at - DETAIL_SECONDS, at),
        )
    if since is not None:
        report.points = _points(store.samples(span, start, end), start, end, step)
    report.incidents = [listed_incident(one) for one in store.incidents(start, end, MAX_LISTED)]
    report.incident_count = store.count_incidents(start, end)
    return report


def _questions(start: float, end: float) -> list[QuestionThen] | None:
    """这段时间里还没答完的提问，先问的在前。"""
    from deeptutor.multi_user.identity import list_user_info
    from deeptutor.services.plans.store import get_plan_store

    try:
        turns = get_plan_store().turn_log(start - _LONGEST_QUESTION)
    except Exception:
        logger.warning("Could not read who was asking at that time", exc_info=True)
        return None
    names = {user["id"]: user["username"] for user in list_user_info()}
    found = []
    for turn in turns:
        finished = turn["finished_at"]
        if _moment(turn["started_at"]) > end or (finished and _moment(finished) < start):
            continue
        found.append(
            QuestionThen(
                account_id=turn["account_id"],
                username=names.get(turn["account_id"]),
                is_admin=turn["is_admin"],
                mode=turn["mode"],
                started_at=turn["started_at"],
                finished_at=finished,
            )
        )
    return found


def _moment(value: str) -> float:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def _strain(sample: Sample) -> tuple[float, float]:
    """哪一刻更吃紧：先比停顿（感觉得出来的才算），再比 CPU。"""
    lag = sample.body["lag"]
    return (lag if lag >= STALL_SECONDS else 0.0, sample.body["cpu"] or 0.0)


def build_moment(at: float, seconds: float = 0, now: float | None = None) -> ServerMoment:
    """``at`` 那一刻的情况；给了 ``seconds`` 就是从 ``at`` 起这段时间里最吃紧的那一刻。"""
    now = time.time() if now is None else now
    span = DETAIL_SECONDS if detail_kept(at, now) else SLOT_SECONDS
    if span == SLOT_SECONDS:  # 5 分钟一条的，时刻记的是那一格的开头
        seconds, at = seconds + at % SLOT_SECONDS, at // SLOT_SECONDS * SLOT_SECONDS
    # 后端当时没在跑，就没有离得够近的。
    reach = 60 if span == DETAIL_SECONDS else 0
    store = open_history()
    samples = store.samples(span, at - reach, at + seconds + reach) if store else []
    # 10 秒一条的，时刻记的是那 10 秒的结尾，所以往后多看一条。
    late = DETAIL_SECONDS if span == DETAIL_SECONDS else 0
    within = [sample for sample in samples if at <= sample.at <= at + seconds + late]
    if within and seconds:
        chosen = max(within, key=_strain)
    elif samples:
        chosen = min(samples, key=lambda sample: abs(sample.at - at))
    else:
        return ServerMoment(at=_iso(at), sample=None, questions=_questions(at, at + seconds))
    together = [one for one in samples if abs(one.at - chosen.at) < span / 2]
    return ServerMoment(
        at=_iso(chosen.at),
        sample=_sample(chosen.at, _together(together)),
        questions=_questions(chosen.at - span, chosen.at),
    )


def build_incident(incident_id: int) -> IncidentScene | None:
    store = open_history()
    incident = store.incident(incident_id) if store else None
    if incident is None:
        return None
    from .export import scene_text

    scene = incident.scene
    listed = listed_incident(incident)
    # 重启的那一条看断掉的那一刻；其余的看从开始到结束。
    end = incident.started_at if incident.kind == "restart" else incident.ended_at or time.time()
    sampled_at = scene.get("sampled_at") or incident.started_at
    moment = ServerMoment(
        at=_iso(sampled_at),
        sample=_sample(sampled_at, scene.get("sample")),
        questions=_questions(incident.started_at, min(end, incident.started_at + _LONGEST_LOOK)),
    )
    return IncidentScene(
        incident=listed,
        moment=moment,
        cpu_seconds=scene.get("cpu_seconds"),
        gc_seconds=scene.get("gc_seconds"),
        stacks=[
            SeenStack(seen=seen, frames=frames)
            for seen, frames in scene.get("stacks", ())
            if frames
        ],
        others=scene.get("others", []),
        waiting=[
            WaitingRequest(route=route, seconds=seconds)
            for route, seconds in scene.get("waiting", ())
        ],
        text=scene_text(listed, incident, moment),
    )


__all__ = [
    "RANGES",
    "IncidentScene",
    "LoadIncident",
    "RangeKey",
    "ServerLoad",
    "ServerMoment",
    "build_incident",
    "build_moment",
    "build_server_load",
    "listed_incident",
    "open_history",
    "window",
]
