"""正在等应答的网页请求，和这几秒里最慢的一个。

只看到「开始应答」为止：流式回答要出很久的字，那不算慢。写下来的是接口的样子
（``GET /api/sessions/{session_id}``），从不写真的地址：里面可能有对话编号、家长链接的口令。
"""

from __future__ import annotations

from collections.abc import MutableMapping
from dataclasses import dataclass
import time
from typing import Any

#: 还没分到接口的请求（比如卡在前面的检查里）只写这个，不写地址。
UNROUTED = "?"


@dataclass(frozen=True, slots=True)
class Waiting:
    route: str
    seconds: float


@dataclass(frozen=True, slots=True)
class Taken:
    """从上一次取走到现在。"""

    requests: int
    slowest: Waiting | None
    sockets: int


def route_of(scope: MutableMapping[str, Any]) -> str:
    """「方法 + 接口的样子」。"""
    # 新版 FastAPI 里 ``route.path`` 只剩最里面那一截，带前缀的在它自己的上下文里。
    whole = (scope.get("fastapi") or {}).get("effective_route_context")
    path = getattr(whole, "path", None) or getattr(scope.get("route"), "path", None) or UNROUTED
    return f"{scope.get('method', '')} {path}"


class RequestMeter:
    """接口那边在事件循环里记，记录线程来取；都是单步的字典操作，不用锁。"""

    def __init__(self) -> None:
        self._open: dict[int, tuple[MutableMapping[str, Any], float]] = {}
        self._next = 0
        self._finished = 0
        self._slowest: Waiting | None = None
        self.sockets = 0

    def begin(self, scope: MutableMapping[str, Any]) -> int:
        self._next += 1
        self._open[self._next] = (scope, time.monotonic())
        return self._next

    def answered(self, key: int) -> None:
        """开始应答了，或者没应答就断了；同一个请求只算一次。"""
        found = self._open.pop(key, None)
        if found is None:
            return
        scope, started = found
        self._finished += 1
        seconds = time.monotonic() - started
        if self._slowest is None or seconds > self._slowest.seconds:
            self._slowest = Waiting(route_of(scope), seconds)

    def waiting(self) -> list[Waiting]:
        """还没得到应答的请求，等得最久的在前。"""
        now = time.monotonic()
        rows = [
            Waiting(route_of(scope), now - started) for scope, started in list(self._open.values())
        ]
        return sorted(rows, key=lambda row: -row.seconds)

    def take(self) -> Taken:
        taken = Taken(self._finished, self._slowest, self.sockets)
        self._finished, self._slowest = 0, None
        return taken


#: 整个后端进程共用这一份：中间件往里记，记录线程来取。
request_meter = RequestMeter()


class RequestMeterMiddleware:
    """放在 CORS 里面、别的中间件外面，把每个网页请求从进来到开始应答的时间记下来。探活的请求不算。"""

    def __init__(self, app: Any, meter: RequestMeter = request_meter) -> None:
        self.app = app
        self.meter = meter

    async def __call__(self, scope: MutableMapping[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] == "websocket":
            self.meter.sockets += 1
            try:
                await self.app(scope, receive, send)
            finally:
                self.meter.sockets -= 1
            return
        if scope["type"] != "http" or scope.get("path", "").startswith("/health"):
            await self.app(scope, receive, send)
            return
        key = self.meter.begin(scope)

        async def watched(message: MutableMapping[str, Any]) -> None:
            if message["type"] == "http.response.start":
                self.meter.answered(key)
            await send(message)

        try:
            await self.app(scope, receive, watched)
        finally:
            self.meter.answered(key)


__all__ = [
    "UNROUTED",
    "RequestMeter",
    "RequestMeterMiddleware",
    "Taken",
    "Waiting",
    "request_meter",
    "route_of",
]
