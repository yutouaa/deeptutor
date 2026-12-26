"""读一次服务器的数：整台机器、本应用的各个进程、存数据的那块盘。

都是「从上一次读到现在」这段时间里的平均占用，第一次读没有上一次，只用来起头。
读不到的（系统不提供、没有权限）是 ``None``，不当成 0。
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
import os
from pathlib import Path
import time
from typing import Any

from deeptutor.runtime import memory_probe

#: 每次记下最占地方的几个程序：按 CPU、按内存各取这么多个。
TOP_PROCESSES = 4

_PRESSURE = Path("/proc/pressure")
_CGROUP = Path("/sys/fs/cgroup")


@dataclass(frozen=True, slots=True)
class Program:
    """同名的进程合成一行。名字是角色（backend、web 这些）或程序名，从不带命令行参数。"""

    name: str
    #: 占整台机器 CPU 的百分之几。
    cpu: float
    memory: int
    count: int
    #: 是不是本应用自己的进程。
    ours: bool


@dataclass(frozen=True, slots=True)
class Reading:
    #: 距上一次读过了多少秒。
    seconds: float
    #: 整台机器的 CPU 忙了百分之几。
    cpu: float | None
    #: 云主机的 CPU 被宿主机上别的机器占走了百分之几（只有 Linux 虚拟机有）。
    steal: float | None
    #: 有程序在排队等 CPU / 内存 / 磁盘的时间占百分之几（较新的 Linux 才有）。
    wait_cpu: float | None
    wait_memory: float | None
    wait_disk: float | None
    memory_used: int | None
    memory_total: int | None
    swap_used: int | None
    #: 最忙的那块盘忙了百分之几（Windows、macOS 没有）。
    disk_busy: float | None
    disk_free: int | None
    disk_total: int | None
    #: 本应用全部进程、其中的后端这个进程。
    app_cpu: float | None
    app_memory: int | None
    backend_cpu: float | None
    backend_memory: int | None
    #: 后端进程的线程数、打开的文件和连接数：一直涨就是漏了。
    threads: int | None
    files: int | None
    #: 系统因为内存不够在这个容器里杀过几次进程（累计）。
    oom_kills: int | None
    programs: tuple[Program, ...] = field(default=())


def _percent(part: float, whole: float) -> float:
    return round(min(100.0, max(0.0, part / whole * 100)), 1) if whole > 0 else 0.0


def _pressure_total(kind: str) -> int | None:
    """``some`` 一行的累计微秒数。"""
    try:
        line = (_PRESSURE / kind).read_text(encoding="ascii").split("\n", 1)[0]
        return int(line.rsplit("total=", 1)[1])
    except (OSError, ValueError, IndexError):
        return None


def _cgroup_stat(file: str, key: str) -> int | None:
    try:
        for line in (_CGROUP / file).read_text(encoding="ascii").splitlines():
            name, _, value = line.partition(" ")
            if name == key:
                return int(value)
    except (OSError, ValueError):
        pass
    return None


def oom_kills() -> int | None:
    return _cgroup_stat("memory.events", "oom_kill")


class Probe:
    """一个进程一份：要记着上一次的累计数才算得出这段时间的占用。"""

    def __init__(self, data_dir: Path, *, clock: Callable[[], float] = time.monotonic) -> None:
        import psutil

        self._psutil = psutil
        self._data_dir = data_dir
        self._clock = clock
        self._cores = psutil.cpu_count() or 1
        self._self = psutil.Process()
        self._at: float | None = None
        self._cpu: Any = None
        self._waits: dict[str, int | None] = {}
        self._disks: dict[str, int] = {}
        #: 进程号 → (启动时刻, 累计用掉的 CPU 秒数)。
        self._spent: dict[int, tuple[float, float]] = {}
        self._labels: dict[tuple[int, float], str] = {}

    @property
    def cores(self) -> int:
        return self._cores

    def read(self) -> Reading:
        now = self._clock()
        seconds = 0.0 if self._at is None else max(now - self._at, 0.001)
        self._at = now
        cpu, steal = self._machine_cpu()
        waits = {kind: self._wait(kind, seconds) for kind in ("cpu", "memory", "io")}
        used, total, swap = self._memory()
        free, disk_total = self._disk_space()
        programs, backend = self._programs(seconds)
        ours = [program for program in programs if program.ours]
        return Reading(
            seconds=seconds,
            cpu=cpu,
            steal=steal,
            wait_cpu=waits["cpu"],
            wait_memory=waits["memory"],
            wait_disk=waits["io"],
            memory_used=used,
            memory_total=total,
            swap_used=swap,
            disk_busy=self._disk_busy(seconds),
            disk_free=free,
            disk_total=disk_total,
            app_cpu=round(sum(program.cpu for program in ours), 1) if ours else None,
            app_memory=sum(program.memory for program in ours) if ours else None,
            backend_cpu=backend.cpu if backend else None,
            backend_memory=backend.memory if backend else None,
            threads=self._ask(lambda: self._self.num_threads()),
            files=self._ask(lambda: self._self.num_fds()),
            oom_kills=oom_kills(),
            programs=_largest(programs),
        )

    def _ask(self, read: Callable[[], Any]) -> Any | None:
        """这台机器上没有这个数就算了：少一个数，不能让整次记录没了。"""
        try:
            return read()
        except (self._psutil.Error, OSError, AttributeError, NotImplementedError, RuntimeError):
            return None

    def _machine_cpu(self) -> tuple[float | None, float | None]:
        times = self._ask(self._psutil.cpu_times)
        before, self._cpu = self._cpu, times
        if times is None or before is None:
            return None, None
        spent = {name: getattr(times, name) - getattr(before, name) for name in times._fields}
        # Linux 把虚拟机用掉的（guest）又记了一遍在 user、nice 里。
        whole = sum(spent.values()) - spent.get("guest", 0) - spent.get("guest_nice", 0)
        if whole <= 0:
            return None, None
        idle = spent["idle"] + spent.get("iowait", 0)
        steal = _percent(spent["steal"], whole) if "steal" in spent else None
        return _percent(whole - idle, whole), steal

    def _wait(self, kind: str, seconds: float) -> float | None:
        total = _pressure_total(kind)
        before = self._waits.get(kind)
        self._waits[kind] = total
        if total is None or before is None or not seconds:
            return None
        return _percent(total - before, seconds * 1_000_000)

    def _memory(self) -> tuple[int | None, int | None, int | None]:
        """用掉的、总共的、换到磁盘上的。容器有内存上限时按上限算。"""
        memory = self._ask(self._psutil.virtual_memory)
        swap = self._ask(self._psutil.swap_memory)
        swapped = int(swap.used) if swap else None
        limit = memory_probe._cgroup_limit()
        if limit is not None and (memory is None or limit[0] < memory.total):
            # 容器的「已用」里有随时能让出来的文件缓存，扣掉才是真的占着的。
            cache = (
                _cgroup_stat("memory.stat", "inactive_file")
                or _cgroup_stat("memory/memory.stat", "total_inactive_file")  # 老的 cgroup v1
                or 0
            )
            return max(limit[1] - cache, 0), limit[0], swapped
        if memory is None:
            return None, None, swapped
        return int(memory.total - memory.available), int(memory.total), swapped

    def _disk_space(self) -> tuple[int | None, int | None]:
        usage = self._ask(lambda: self._psutil.disk_usage(str(self._data_dir)))
        return (int(usage.free), int(usage.total)) if usage else (None, None)

    def _disk_busy(self, seconds: float) -> float | None:
        counters = self._ask(lambda: self._psutil.disk_io_counters(perdisk=True)) or {}
        now = {name: c.busy_time for name, c in counters.items() if hasattr(c, "busy_time")}
        before, self._disks = self._disks, now
        spent = [now[name] - before[name] for name in now if name in before]
        return _percent(max(spent), seconds * 1000) if spent and seconds else None

    def _programs(self, seconds: float) -> tuple[list[Program], Program | None]:
        """看得见的全部进程，同名的合在一起；和后端这一个进程自己。"""
        psutil = self._psutil
        rows: list[tuple[int, int, float, str, float, int]] = []
        spent: dict[int, tuple[float, float]] = {}
        try:
            for process in psutil.process_iter():
                try:
                    with process.oneshot():
                        times = process.cpu_times()
                        born = process.create_time()
                        row = (process.pid, process.ppid(), born, process.name())
                        memory = int(process.memory_info().rss)
                except (psutil.Error, OSError):
                    continue  # 刚好退出了，或者不让看
                total = times.user + times.system
                before = self._spent.get(process.pid)
                if before is not None and before[0] == born:
                    used = total - before[1]
                else:  # 这段时间里新起来的：到现在用掉的都算在这段里
                    used = total if self._spent else 0.0
                spent[process.pid] = (born, total)
                share = _percent(used, seconds * self._cores) if seconds else 0.0
                rows.append((*row, share, memory))
        except (psutil.Error, OSError):  # 受限的 /proc 连列都列不出来
            pass
        self._spent = spent
        ours = self._our_tree({pid: parent for pid, parent, *_ in rows})
        root = memory_probe._supervisor_pid(lambda pid: pid in spent)
        labels: dict[tuple[int, float], str] = {}
        merged: dict[tuple[str, bool], list[float]] = {}
        backend: Program | None = None
        for pid, _parent, born, name, share, memory in rows:
            label = name[:32] or "process"
            if pid in ours:
                label = self._labels.get((pid, born)) or self._role(pid, name, root)
                labels[pid, born] = label
            if pid == self._self.pid:
                backend = Program("backend", share, memory, 1, True)
            one = merged.setdefault((label, pid in ours), [0.0, 0, 0])
            one[0] += share
            one[1] += memory
            one[2] += 1
        self._labels = labels
        programs = [
            Program(name, round(min(cpu, 100.0), 1), int(memory), int(count), mine)
            for (name, mine), (cpu, memory, count) in merged.items()
        ]
        return programs, backend

    def _our_tree(self, parents: dict[int, int]) -> set[int]:
        root = memory_probe._supervisor_pid(lambda pid: pid in parents) or self._self.pid
        children: dict[int, list[int]] = {}
        for pid, parent in parents.items():
            children.setdefault(parent, []).append(pid)
        found: set[int] = set()
        queue = [root, self._self.pid]
        while queue:
            pid = queue.pop()
            if pid in parents and pid not in found:
                found.add(pid)
                queue.extend(children.get(pid, ()))
        return found

    def _role(self, pid: int, name: str, root: int | None) -> str:
        command = self._ask(lambda: " ".join(self._psutil.Process(pid).cmdline()[:3])) or ""
        return memory_probe._classify(pid, name, command, root)


def _largest(programs: Iterable[Program]) -> tuple[Program, ...]:
    """最占 CPU 的几个和最占内存的几个，合起来按 CPU 从多到少。"""
    programs = list(programs)
    by_cpu = sorted(programs, key=lambda p: (-p.cpu, -p.memory))[:TOP_PROCESSES]
    by_memory = sorted(programs, key=lambda p: -p.memory)[:TOP_PROCESSES]
    chosen = {(p.name, p.ours): p for p in (*by_cpu, *by_memory)}
    return tuple(sorted(chosen.values(), key=lambda p: (-p.cpu, -p.memory)))


def same_process_alive(pid: int, born: float) -> bool:
    """那个进程还在不在。进程号会被重新用，所以连启动时刻一起对。"""
    import psutil

    try:
        return abs(psutil.Process(pid).create_time() - born) < 1
    except (psutil.Error, OSError):
        return False


def this_process() -> tuple[int, float]:
    import psutil

    return os.getpid(), psutil.Process().create_time()


__all__ = [
    "TOP_PROCESSES",
    "Probe",
    "Program",
    "Reading",
    "oom_kills",
    "same_process_alive",
    "this_process",
]
