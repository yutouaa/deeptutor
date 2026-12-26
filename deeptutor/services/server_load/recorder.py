"""按时记录的那个线程，和它用来量「后端停顿」的心跳。

后端所有请求和回答共用一个事件循环。循环里有一件事占着不放，所有人就一起卡住：
心跳每 0.1 秒该跳一次，晚了多少就是停了多久。记录用单独的线程，循环停住时它还在走，
所以能看到循环停在哪一行、那段时间后端自己用了多少 CPU、还有谁在等。

不会误伤业务：读数、写盘出错只写一行日志，绝不往外抛。
"""

from __future__ import annotations

import asyncio
from collections import Counter, deque
from collections.abc import Callable
from dataclasses import asdict, dataclass
import gc
import logging
import os
import threading
import time
from typing import Any

from .probe import Probe, Reading, oom_kills, same_process_alive, this_process
from .requests import RequestMeter, Taken, Waiting, request_meter
from .stacks import busy_stack, other_threads
from .store import (
    DETAIL_SECONDS,
    SLOT_SECONDS,
    Incident,
    IncidentKind,
    LoadStore,
    Run,
    Sample,
    store_path,
)

logger = logging.getLogger(__name__)

#: 停顿是从「该跳的那一刻」量起的，最多少算这么久，所以要跳得勤。
BEAT_SECONDS = 0.1
TICK_SECONDS = 0.25
#: 停顿超过这么久才留现场；人在 1 秒以内感觉不出卡。
STALL_SECONDS = 1.0
#: 晚了这么久就开始看停在哪一行，等真的超过上面那个数时手里已经有东西。
_LOOK_AFTER = 0.3
#: 停了这么久还没好就先写下来：万一一直不好、进程被杀，现场也还在。
_WRITE_EARLY = 5.0
#: 隔不到一分钟又停，算同一次卡顿。
_SAME_TROUBLE = 60.0
_PRUNE_EVERY = 3600.0
_RETRY_SECONDS = 10.0


@dataclass(frozen=True, slots=True)
class Stall:
    ended_at: float
    seconds: float
    #: 这段时间事件循环这个线程自己用掉的 CPU 秒数、花在垃圾回收上的秒数。
    #: 不能用整个进程的：别的线程在算、它在等，也会看成是它在算。
    cpu_seconds: float
    gc_seconds: float


class Heartbeat:
    """跑在事件循环里。"""

    def __init__(self, turns: Callable[[], int]) -> None:
        self._turns = turns
        self._loop: asyncio.AbstractEventLoop | None = None
        self._handle: asyncio.TimerHandle | None = None
        self.thread_id = 0
        self._due = 0.0
        self._cpu = 0.0
        self._gc_started = 0.0
        self._gc_seconds = 0.0
        self._gc_before = 0.0
        #: 停过的，等记录线程来取。
        self.stalls: deque[Stall] = deque(maxlen=100)
        self.worst = 0.0
        self.turns = 0
        self._turns_peak = 0

    def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        self.thread_id = threading.get_ident()
        self._cpu = time.thread_time()
        gc.callbacks.append(self._watch_gc)
        self._arm()

    def stop(self) -> None:
        if self._handle is not None:
            self._handle.cancel()
        if self._watch_gc in gc.callbacks:
            gc.callbacks.remove(self._watch_gc)

    def _watch_gc(self, phase: str, _info: dict[str, Any]) -> None:
        if phase == "start":
            self._gc_started = time.monotonic()
        else:
            self._gc_seconds += time.monotonic() - self._gc_started

    def _arm(self) -> None:
        assert self._loop is not None
        # 自己记到点的时刻：uvloop 的 loop.time() 在循环停住时也停着。
        self._due = time.monotonic() + BEAT_SECONDS
        self._handle = self._loop.call_later(BEAT_SECONDS, self._beat)

    def _beat(self) -> None:
        late = max(0.0, time.monotonic() - self._due)
        cpu = time.thread_time()
        self.worst = max(self.worst, late)
        if late >= STALL_SECONDS:
            self.stalls.append(
                Stall(time.time(), late, cpu - self._cpu, self._gc_seconds - self._gc_before)
            )
        self._cpu, self._gc_before = cpu, self._gc_seconds
        try:
            self.turns = self._turns()
        except Exception:  # noqa: BLE001 - 数不出来就用上一次的，心跳不能停
            logger.debug("Could not count the running turns", exc_info=True)
        self._turns_peak = max(self._turns_peak, self.turns)
        self._arm()

    def overdue(self) -> float:
        return time.monotonic() - self._due

    def cpu_so_far(self) -> float:
        """从记录线程里看事件循环那个线程用了多少；只有 Linux 看得到，别处先当没用。"""
        try:
            clock = time.pthread_getcpuclockid(self.thread_id)
            return max(0.0, time.clock_gettime(clock) - self._cpu)
        except (AttributeError, OSError):
            return 0.0

    def take(self) -> tuple[float, int]:
        """上次取走以来最长的停顿（秒）和同时在答的最多几个。"""
        worst, peak = max(self.worst, self.overdue()), max(self._turns_peak, self.turns)
        self.worst, self._turns_peak = 0.0, self.turns
        return worst, peak


class Alarm:
    """一个数连着几次过高就算出事，降下来、连着几次都正常才算过去。"""

    def __init__(self, kind: IncidentKind, enter: float, leave: float, patience: int) -> None:
        self.kind = kind
        self.enter, self.leave, self.patience = enter, leave, patience
        self.incident: Incident | None = None
        self._bad: list[float] = []
        self._good = 0

    def feed(self, at: float, value: float | None, worker: str, scene: Callable[[], dict]) -> bool:
        """返回要不要把 ``incident`` 写下来。"""
        if value is None:
            return False
        current = self.incident
        if current is None:
            self._bad = [*self._bad, at] if value >= self.enter else []
            if len(self._bad) < self.patience:
                return False
            self.incident = Incident(self.kind, worker, self._bad[0], None, value, scene())
            self._bad, self._good = [], 0
            return True
        self._good = self._good + 1 if value < self.leave else 0
        if self._good >= 3:
            current.ended_at = at
            return True
        if value > current.worst:
            current.worst, current.scene = value, scene()
            return True
        return False

    def settle(self) -> None:
        if self.incident is not None and self.incident.ended_at is not None:
            self.incident = None


#: 一格 5 分钟里取最大的、取平均的，其余的（磁盘还剩多少这类）用最后一次的。
_PEAKS = (
    "memory_used swap_used disk_busy app_memory backend_memory threads files lag turns "
    "sockets steal wait_cpu wait_memory wait_disk waiting"
).split()
_AVERAGES = ("cpu", "app_cpu", "backend_cpu")


def summarize(samples: list[dict[str, Any]]) -> dict[str, Any]:
    """同一格里的明细合成一条；程序名单用 CPU 最忙的那一刻的。

    ``seconds`` 是这几条一共盖住了多久，再往上合时按它算平均：半格里刚起来的那个后端
    只记了 10 秒，不能和前面记了 4 分钟的各算一半。
    """
    body = dict(samples[-1])
    body["seconds"] = sum(sample["seconds"] for sample in samples)

    def known(key: str) -> list[float]:
        return [sample[key] for sample in samples if sample[key] is not None]

    for key in _PEAKS:
        body[key] = max(known(key), default=None)
    for key in _AVERAGES:
        rows = [(one[key], one["seconds"]) for one in samples if one[key] is not None]
        covered = sum(seconds for _value, seconds in rows)
        body[key] = (
            round(sum(value * seconds for value, seconds in rows) / covered, 1) if covered else None
        )
    body["cpu_peak"] = max(known("cpu_peak"), default=None)
    body["requests"] = sum(sample["requests"] for sample in samples)
    for key in ("slowest", "longest"):
        slow = [sample[key] for sample in samples if sample[key]]
        body[key] = max(slow, key=lambda one: one[1], default=None)
    body["programs"] = max(samples, key=lambda sample: sample["cpu"] or 0)["programs"]
    return body


def _route(one: Waiting | None) -> list[Any] | None:
    return [one.route, round(one.seconds, 3)] if one else None


def _body(
    reading: Reading, taken: Taken, waiting: list[Waiting], lag: float, turns: int, cores: int
) -> dict[str, Any]:
    body = asdict(reading)
    body["programs"] = [[p.name, p.cpu, p.memory, p.count, int(p.ours)] for p in reading.programs]
    body.update(
        cpu_peak=reading.cpu,
        cores=cores,
        lag=round(lag, 3),
        turns=turns,
        requests=taken.requests,
        slowest=_route(taken.slowest),
        # 还没应答的：卡在锁上、线程用光了的请求不会出现在上一行里。
        waiting=len(waiting),
        longest=_route(waiting[0]) if waiting else None,
        sockets=taken.sockets,
    )
    return body


class LoadRecorder:
    def __init__(
        self,
        worker: str,
        turns: Callable[[], int],
        *,
        open_store: Callable[[], LoadStore],
        make_probe: Callable[[], Probe],
        meter: RequestMeter = request_meter,
    ) -> None:
        self.worker = worker
        self.heart = Heartbeat(turns)
        self._open_store = open_store
        self._make_probe = make_probe
        self._meter = meter
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._slot: list[dict[str, Any]] = []
        self._slot_at = 0.0
        #: 上一条明细，和它的时刻。
        self._last: dict[str, Any] | None = None
        self._last_at: float | None = None
        self._stacks: Counter[tuple[str, ...]] = Counter()
        self._others: Counter[str] = Counter()
        self._waiting: list[list[Any]] = []
        self._stall: Incident | None = None
        #: 刚停过，下一条明细正好盖住它：到时换进现场里。
        self._stall_unsampled = False
        self._early_at = _WRITE_EARLY
        self._alarms = (
            Alarm("cpu", 90, 80, patience=3),
            Alarm("memory", 90, 85, patience=1),
            Alarm("disk", 95, 94, patience=1),
        )
        self._complained_at = 0.0

    async def start(self) -> None:
        self.heart.start()
        self._thread = threading.Thread(target=self._run, name="server-load", daemon=True)
        self._thread.start()

    async def stop(self) -> None:
        self.heart.stop()
        self._stop.set()
        thread, self._thread = self._thread, None
        if thread is not None:
            await asyncio.to_thread(thread.join, 5)

    # ---- 以下都在记录线程里 ----

    def _run(self) -> None:
        while not self._ready():
            if self._stop.wait(_RETRY_SECONDS):
                return
        next_sample = time.monotonic() + DETAIL_SECONDS
        next_prune = 0.0
        while not self._stop.wait(TICK_SECONDS):
            try:
                self._look()
                now = time.monotonic()
                if now >= next_sample:
                    next_sample = now + DETAIL_SECONDS
                    self._sample()
                if now >= next_prune:
                    next_prune = now + _PRUNE_EVERY
                    self._store.prune(time.time())
            except Exception:
                self._complain()
                self._reopen()
        try:
            self._store.end_run(self.worker, time.time())
        except Exception:
            self._complain()
        finally:
            self._keeper.close()

    def _ready(self) -> bool:
        """盘满着、别的进程正占着库，都会过去：起不来就过一会儿再试。"""
        try:
            self._store = self._open_store()
            self._probe = self._make_probe()
            self._begin()
            self._keeper = self._store.keep_open()
            self._probe.read()  # 第一次只起头：占用是两次之间的差
        except Exception:
            self._complain()
            return False
        return True

    def _reopen(self) -> None:
        """写不进去时重新打开：目录被人删掉了就重新建，不用等下次重启。"""
        try:
            self._store = self._open_store()
            self._store.begin_run(self._run_row)
            self._keeper.close()
            self._keeper = self._store.keep_open()
        except Exception:
            logger.debug("Could not reopen the server load history", exc_info=True)

    def _complain(self) -> None:
        """出错只写日志，一小时最多一次：盘满的时候不要再往日志里灌。"""
        now = time.monotonic()
        if not self._complained_at or now - self._complained_at > _PRUNE_EVERY:
            self._complained_at = now
            logger.warning("Could not record the server load", exc_info=True)

    def _begin(self) -> None:
        """记下自己起来了；上一个进程要是没说再见就没了，把它最后的样子留下来。"""
        now = time.time()
        before = self._store.open_runs()
        gone = [run for run in before if not same_process_alive(run.pid, run.born)]
        last_end, gap = self._store.last_run_end(), self._store.take_gap()
        pid, born = this_process()
        self._run_row = Run(self.worker, pid, born, now)
        self._store.begin_run(self._run_row)
        crashed: tuple[float, Sample | None] | None = None
        for run in gone:
            last = self._store.last_sample(run.worker)
            ended_at = self._store.last_sign(run.worker)
            # 已经有人记过的，是同时起来的另一个进程记的。
            if self._store.end_run(run.worker, ended_at) and (
                crashed is None or ended_at > crashed[0]
            ):
                crashed = ended_at, last
        if gap:  # 上次启动没开记录，中间那段在不在跑不知道
            return
        if crashed is not None:
            ended_at, last = crashed
            body = last.body if last else None
            kills, known = oom_kills(), body.get("oom_kills") if body else None
            # 容器没换、被杀的次数多了，就是内存不够被系统杀的；说不准时是空。
            killed = kills > known if kills is not None and known is not None else None
            scene = {"clean": False, "killed": killed, "sample": body}
            scene["sampled_at"] = last.at if last else ended_at
        elif not before and last_end is not None:
            ended_at, scene = last_end, {"clean": True, "killed": None, "sample": None}
        else:
            return  # 第一次用，或者别的进程还在跑
        self._store.save_restart(
            Incident("restart", self.worker, ended_at, now, now - ended_at, scene)
        )

    def _look(self) -> None:
        """看一眼事件循环还在不在走。"""
        overdue = self.heart.overdue()
        if overdue >= _LOOK_AFTER:
            self._stacks[busy_stack(self.heart.thread_id)] += 1
            self._others.update(other_threads({self.heart.thread_id, threading.get_ident()}))
            waiting = self._meter.waiting()
            if len(waiting) >= len(self._waiting):
                self._waiting = [[one.route, round(one.seconds, 1)] for one in waiting[:8]]
            if overdue >= self._early_at:
                self._early_at = overdue * 2
                self._keep_stall(overdue, self.heart.cpu_so_far(), 0.0, ended_at=None)
        elif not self.heart.stalls:
            self._stacks.clear()
            self._others.clear()
            self._waiting = []
        while self.heart.stalls:
            stall = self.heart.stalls.popleft()
            self._keep_stall(stall.seconds, stall.cpu_seconds, stall.gc_seconds, stall.ended_at)
            self._early_at = _WRITE_EARLY
            self._stacks.clear()
            self._others.clear()
            self._waiting = []

    def _keep_stall(
        self, seconds: float, cpu_seconds: float, gc_seconds: float, ended_at: float | None
    ) -> None:
        now = time.time()
        scene = {
            "seconds": round(seconds, 2),
            "cpu_seconds": round(cpu_seconds, 2),
            "gc_seconds": round(gc_seconds, 2),
            "stacks": [[seen, list(rows)] for rows, seen in self._stacks.most_common(3)],
            "others": [row for row, _seen in self._others.most_common(5)],
            "waiting": self._waiting,
            "sample": self._last,
            "sampled_at": self._last_at,
        }
        started_at = (ended_at or now) - seconds
        stall = self._stall
        # 先写下来的那次等到了结果、或者刚停过又停：都接在同一条上。
        same = stall is not None and (
            stall.ended_at is None or started_at - stall.ended_at < _SAME_TROUBLE
        )
        if not same or stall is None:
            stall = self._stall = Incident(
                "stall", self.worker, started_at, ended_at, seconds, scene
            )
            self._stall_unsampled = True
        else:
            stall.times += stall.ended_at is not None
            stall.ended_at = ended_at
            if seconds >= stall.worst:
                stall.worst, stall.scene = seconds, scene
                self._stall_unsampled = True
        self._store.save(stall)

    def _sample(self) -> None:
        reading = self._probe.read()
        lag, turns = self.heart.take()
        waiting = self._meter.waiting()
        body = _body(reading, self._meter.take(), waiting, lag, turns, self._probe.cores)
        at = time.time()
        slot_at = at // SLOT_SECONDS * SLOT_SECONDS
        if slot_at != self._slot_at:
            self._slot_at, self._slot = slot_at, []
        self._slot.append(body)
        self._last, self._last_at = body, at
        self._store.add(self.worker, at, body, summarize(self._slot))
        if self._stall_unsampled and self._stall is not None and self._stall.ended_at:
            self._stall_unsampled = False
            self._stall.scene.update(sample=body, sampled_at=at)
            self._store.save(self._stall)
        for alarm, used, total in (
            (self._alarms[0], reading.cpu, 100),
            (self._alarms[1], reading.memory_used, reading.memory_total),
            (
                self._alarms[2],
                None
                if reading.disk_total is None or reading.disk_free is None
                else reading.disk_total - reading.disk_free,
                reading.disk_total,
            ),
        ):
            value = round(used / total * 100, 1) if used is not None and total else None
            if alarm.feed(at, value, self.worker, lambda: self._scene(at, body)):
                assert alarm.incident is not None
                self._store.save(alarm.incident)
                alarm.settle()

    def _scene(self, at: float, body: dict[str, Any]) -> dict[str, Any]:
        waiting = [[one.route, round(one.seconds, 1)] for one in self._meter.waiting()[:8]]
        return {"sample": body, "sampled_at": at, "waiting": waiting}


def recording_enabled() -> bool:
    """默认开着；环境变量 ``DEEPTUTOR_LOAD_RECORDER=off`` 关掉（记录本身出问题时的退路）。"""
    return os.environ.get("DEEPTUTOR_LOAD_RECORDER", "").strip().lower() not in {"off", "0", "no"}


def _leave_gap() -> None:
    try:
        if store_path().exists():
            LoadStore(store_path()).leave_gap()
    except Exception:
        logger.debug("Could not mark the server load history", exc_info=True)


async def start_recorder(worker: str, turns: Callable[[], int]) -> LoadRecorder | None:
    """在当前的事件循环上开始记录；``turns`` 数出这个进程里正在答几个提问。"""
    if not recording_enabled():
        await asyncio.to_thread(_leave_gap)
        return None

    def make_probe() -> Probe:
        from deeptutor.multi_user import paths

        return Probe(paths.SYSTEM_ROOT)

    recorder = LoadRecorder(
        worker, turns, open_store=lambda: LoadStore(store_path()), make_probe=make_probe
    )
    await recorder.start()
    return recorder


__all__ = [
    "STALL_SECONDS",
    "Alarm",
    "Heartbeat",
    "LoadRecorder",
    "Stall",
    "recording_enabled",
    "start_recorder",
    "summarize",
]
