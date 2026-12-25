"""把服务器记录变成能带走的东西：一条现场的文字，和一段时间的 Excel。

都是拿去给开发排查用的，所以只写数字、接口的样子和代码行号，不写学生的名字，只写当时有几个人在问。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime
import time
from typing import TYPE_CHECKING, Any

from deeptutor.services.wechat.messages import LOCAL_TZ
from deeptutor.services.workbook import build_workbook

from .requests import UNROUTED
from .store import DETAIL_SECONDS, MAX_INCIDENTS, SLOT_SECONDS, Incident

if TYPE_CHECKING:
    from .report import LoadIncident, RangeKey, ServerMoment

UNKNOWN = "未知"

_KINDS = {
    "stall": "后端停顿",
    "cpu": "CPU 占满",
    "memory": "内存快用完",
    "disk": "磁盘快满",
    "restart": "后端重启",
}
_CAUSES = {
    "code_busy": "自己的代码在计算",
    "code_waiting": "自己的代码在等（磁盘、锁、别的线程或者别的服务）",
    "native": "底层库在计算，没看到是哪一行",
    "gc": "在回收内存",
    "starved": "没有轮到后端运行：机器太忙、在换页，或者云主机被暂停",
    "ours": "主要是本应用",
    "others": "主要是别的程序",
    "stolen": "CPU 被宿主机上别的机器占走了",
    "clean": "正常关掉后重新启动",
    "killed": "内存不够，被系统杀掉",
    "crashed": "没有正常关掉就没了，原因不明",
}


def _gigabytes(value: int | None) -> str:
    return UNKNOWN if value is None else f"{value / 1024**3:.2f} GB"


def _percent(value: float | None) -> str:
    return UNKNOWN if value is None else f"{value:g}%"


def _when(at: float | None) -> str:
    if at is None:
        return "还没结束"
    return datetime.fromtimestamp(at, LOCAL_TZ).strftime("%Y-%m-%d %H:%M:%S")


def _numbers(body: Mapping[str, Any]) -> Iterable[str]:
    yield (
        f"CPU {_percent(body['cpu'])}（{body['cores']} 核；本应用 {_percent(body['app_cpu'])}，"
        f"后端 {_percent(body['backend_cpu'])}，被宿主机占走 {_percent(body['steal'])}）"
    )
    yield (
        f"内存 {_gigabytes(body['memory_used'])} / {_gigabytes(body['memory_total'])}"
        f"（本应用 {_gigabytes(body['app_memory'])}，后端 {_gigabytes(body['backend_memory'])}，"
        f"换到磁盘 {_gigabytes(body['swap_used'])}）"
    )
    yield (
        f"排队等：CPU {_percent(body['wait_cpu'])}，内存 {_percent(body['wait_memory'])}，"
        f"磁盘 {_percent(body['wait_disk'])}；磁盘忙 {_percent(body['disk_busy'])}，"
        f"还剩 {_gigabytes(body['disk_free'])}"
    )
    slowest = body["slowest"]
    yield (
        f"后端最长停顿 {body['lag']:g} 秒；同时在答 {body['turns']} 个提问；"
        f"这段时间应答了 {body['requests']} 个请求"
        + (f"，最慢 {slowest[0]}（{slowest[1]:g} 秒）" if slowest else "")
    )
    longest = body["longest"]
    if longest:
        yield f"还有 {body['waiting']} 个请求没应答，等得最久的 {longest[0]}（{longest[1]:g} 秒）"
    yield (
        f"后端线程 {body['threads'] or UNKNOWN}，打开的文件和连接 {body['files'] or UNKNOWN}，"
        f"开着的网页连接 {body['sockets']}"
    )
    for name, cpu, memory, count, _ours in body["programs"]:
        times = f" ×{count}" if count > 1 else ""
        yield f"  {name}{times}：CPU {_percent(cpu)}，内存 {_gigabytes(memory)}"


def _worst(incident: Incident) -> str:
    if incident.kind == "stall":
        return f"最长 {incident.worst:.1f} 秒，共 {incident.times} 次"
    if incident.kind == "restart":
        return f"中断约 {incident.worst:.0f} 秒"
    return f"最高 {incident.worst:g}%"


def scene_text(listed: LoadIncident, incident: Incident, moment: ServerMoment | None) -> str:
    scene = incident.scene
    lines = [
        f"【{_KINDS[incident.kind]}】{_when(incident.started_at)} 至 {_when(incident.ended_at)}"
        "（北京时间）",
        _worst(incident) + (f"；{_CAUSES[listed.cause]}" if listed.cause else ""),
    ]
    if incident.kind == "stall":
        lines.append(
            f"停顿 {scene['seconds']} 秒里，停住的线程自己用了 {scene['cpu_seconds']} 秒 CPU，"
            f"其中回收内存 {scene['gc_seconds']} 秒"
        )
    if moment is not None and moment.questions is not None:
        lines.append(f"当时还没答完的提问：{len(moment.questions)} 个")
    body = scene.get("sample")
    if body:
        lines += ["", f"{_when(scene['sampled_at'])} 的记录（前 10 秒）：", *_numbers(body)]
    waiting = scene.get("waiting")
    if waiting:
        lines += ["", "还在等应答的请求："]
        lines += [
            f"  {route.replace(UNROUTED, '（还没分到接口）')}，等了 {seconds:g} 秒"
            for route, seconds in waiting
        ]
    for seen, frames in scene.get("stacks", ()):
        if frames:
            lines += ["", f"停在这里（看了 {seen} 眼，最后一行是停住的地方）："]
            lines += [f"  {frame}" for frame in frames]
    if scene.get("others"):
        lines += ["", "别的线程同时在跑：", *(f"  {row}" for row in scene["others"])]
    return "\n".join(lines)


_COLUMNS: tuple[tuple[str, int], ...] = (
    ("时间", 20),
    ("后端进程", 12),
    ("CPU %", 9),
    ("CPU 最高 %", 11),
    ("本应用 CPU %", 13),
    ("后端 CPU %", 12),
    ("被宿主机占走 %", 14),
    ("等 CPU %", 10),
    ("等内存 %", 10),
    ("等磁盘 %", 10),
    ("内存 GB", 10),
    ("内存总共 GB", 12),
    ("换到磁盘 GB", 12),
    ("本应用内存 GB", 14),
    ("后端内存 GB", 12),
    ("磁盘忙 %", 10),
    ("磁盘剩余 GB", 12),
    ("后端最长停顿（秒）", 18),
    ("同时在答", 10),
    ("应答的请求", 12),
    ("最慢的请求（秒）", 16),
    ("最慢的是哪个接口", 40),
    ("还没应答的请求", 14),
    ("等得最久（秒）", 14),
    ("等得最久的是哪个接口", 40),
    ("网页连接", 10),
    ("后端线程", 10),
    ("打开的文件和连接", 16),
    ("最占资源的程序", 60),
)


def _row(at: float, worker: str, body: Mapping[str, Any]) -> list[Any]:
    def known(key: str) -> Any:
        return UNKNOWN if body[key] is None else body[key]

    def size(key: str) -> Any:
        return UNKNOWN if body[key] is None else round(body[key] / 1024**3, 3)

    slowest, longest = (body[key] or ["", ""] for key in ("slowest", "longest"))
    return [
        _when(at),
        worker[:8],
        *map(known, ("cpu", "cpu_peak", "app_cpu", "backend_cpu", "steal")),
        *map(known, ("wait_cpu", "wait_memory", "wait_disk")),
        *map(size, ("memory_used", "memory_total", "swap_used", "app_memory", "backend_memory")),
        known("disk_busy"),
        size("disk_free"),
        body["lag"],
        body["turns"],
        body["requests"],
        slowest[1],
        slowest[0],
        body["waiting"],
        longest[1],
        longest[0],
        body["sockets"],
        known("threads"),
        known("files"),
        "；".join(
            f"{name} CPU {cpu:g}% 内存 {memory / 1024**2:.0f}MB"
            for name, cpu, memory, _count, _ours in body["programs"]
        ),
    ]


def build_load_workbook(
    key: RangeKey, until: float | None = None, now: float | None = None
) -> tuple[str, bytes]:
    """``(文件名, 内容)``。一天以内每 10 秒一行；更长的、明细已经过期的，每 5 分钟一行。"""
    from .report import detail_kept, listed_incident, open_history, window

    now = time.time() if now is None else now
    start, end, step, span = window(key, until, now)
    if step <= SLOT_SECONDS and detail_kept(start, now):
        span = DETAIL_SECONDS
    store = open_history()
    samples = store.samples(span, start, end) if store else []
    incidents = store.incidents(start, end, MAX_INCIDENTS) if store else []
    notes = [
        ("时间段", f"{_when(start)} 至 {_when(end)}（北京时间）"),
        ("走势", f"每 {span if span < 60 else span // 60} {'秒' if span < 60 else '分钟'}一行"),
        ("百分比", "都是占整台机器的百分之几；读不到的写「未知」。"),
        ("后端停顿", "后端有多久什么都没处理。平时接近 0，超过 1 秒学生就会觉得卡。"),
        ("内容", "只有数字、接口和代码的行号，没有学生的名字，也没有提问和回答。"),
    ]
    content = build_workbook(
        [
            ("说明", (("项目", 14), ("内容", 80)), notes),
            ("走势", _COLUMNS, (_row(one.at, one.worker, one.body) for one in samples)),
            (
                "卡顿和异常",
                (
                    ("开始", 20),
                    ("结束", 20),
                    ("种类", 12),
                    ("多严重", 24),
                    ("原因", 40),
                    ("现场", 100),
                ),
                (
                    [
                        _when(one.started_at),
                        _when(one.ended_at),
                        _KINDS[one.kind],
                        _worst(one),
                        _CAUSES.get(listed_incident(one).cause or "", ""),
                        scene_text(listed_incident(one), one, None),
                    ]
                    for one in incidents
                ),
            ),
        ]
    )
    day = datetime.fromtimestamp(end, LOCAL_TZ).strftime("%Y-%m-%d")
    return f"deeptutor-server-{key}-{day}.xlsx", content


__all__ = ["build_load_workbook", "scene_text"]
