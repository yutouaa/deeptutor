"""看一个线程这会儿停在哪一行：只有文件、行号和函数名，没有变量里的内容。"""

from __future__ import annotations

from functools import cache
import os
from pathlib import Path
import re
import sys
from types import FrameType

#: 一次最多留多少层，从最里面往外数。
MAX_FRAMES = 25

_ROOT = Path(__file__).resolve().parents[3]
#: 事件循环自己的那几层：真正在做的事从最后一个它们里面开始。
_LOOP = re.compile(
    r"asyncio/(events|base_events|runners|unix_events|windows_events)\.py:\d+ "
    r"(_run|_run_once|run|run_forever|run_until_complete)$|uvloop/|uvicorn/\S+ (run|asyncio_run)$"
)
#: 事件循环在这里等下一件事。
_LOOP_IDLE = ("selectors.py:", "asyncio/windows_events.py:")
#: 停在这些地方的线程是闲着等活，或者在等网络。
_IDLE = (
    "threading.py:",
    "queue.py:",
    "selectors.py:",
    "socket.py:",
    "ssl.py:",
    "subprocess.py:",
    "concurrent/futures/",
    "asyncio/",
)


#: 记录自己的垃圾回收回调。C 代码（比如 ``json.loads``）算的时候，只有它是 Python，
#: 看一眼多半正好看到它：不去掉的话，每次都怪到记录自己头上。
_OURSELVES = "_watch_gc"
#: 中间件只是把请求往里递，自己不干活。
_PASSING = re.compile(r" (__call__|watched)$")


@cache
def short_path(filename: str) -> str:
    """去掉安装在哪儿的前半截：``deeptutor/…``、``starlette/…``、``json/decoder.py``。"""
    name = filename.replace(os.sep, "/")
    for marker in ("/site-packages/", "/dist-packages/"):
        if marker in name:
            return name.rsplit(marker, 1)[1]
    try:
        return Path(filename).resolve().relative_to(_ROOT).as_posix()
    except (ValueError, OSError):
        pass
    head, _, tail = name.partition(f"/python{sys.version_info[0]}.{sys.version_info[1]}/")
    return tail or head.rsplit("/", 1)[-1]


def _frames(frame: FrameType | None) -> list[str]:
    """从外到里。"""
    rows: list[str] = []
    while frame is not None:
        code = frame.f_code
        if code.co_name != _OURSELVES:
            rows.append(f"{short_path(code.co_filename)}:{frame.f_lineno} {code.co_name}")
        frame = frame.f_back
    rows.reverse()
    return rows


def busy_stack(thread_id: int) -> tuple[str, ...]:
    """事件循环线程正在做的事，从外到里；它只是在等下一件事时是空的。"""
    rows = _frames(sys._current_frames().get(thread_id))
    start = max((i + 1 for i, row in enumerate(rows) if _LOOP.match(row)), default=0)
    doing = rows[start:]
    if doing and doing[0].startswith(_LOOP_IDLE):
        return ()
    return tuple(doing[-MAX_FRAMES:])


def other_threads(skip: set[int], limit: int = 5) -> list[str]:
    """别的线程里正在跑的：每个只写最里面那行，和它最靠里的一行本应用代码。"""
    found: list[str] = []
    for thread_id, frame in sys._current_frames().items():
        if thread_id in skip:
            continue
        rows = _frames(frame)
        if not rows or rows[-1].startswith(_IDLE):
            continue
        own = own_line(rows)
        found.append(rows[-1] if own in (None, rows[-1]) else f"{own} › {rows[-1]}")
    return sorted(set(found))[:limit]


def own_line(frames: list[str] | tuple[str, ...]) -> str | None:
    """最靠里的一行本应用代码：多半就是该看的地方。"""
    own = (row for row in reversed(frames) if row.startswith("deeptutor/"))
    return next((row for row in own if not _PASSING.search(row)), None)


__all__ = ["MAX_FRAMES", "busy_stack", "other_threads", "own_line", "short_path"]
