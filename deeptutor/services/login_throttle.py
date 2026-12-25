"""登录失败限次：同一个用户名连续输错密码，短时间锁定，防止暴力猜密码。

只存在本进程内存里。受支持的部署是单个后端进程（``backend_workers`` 默认 1）；
开了多个 worker 时每个进程各数各的，实际上限是这里的次数乘以进程数。
重启后计数清零，这对"防猜密码"够用，不需要落盘。

按用户名计数而不是按 IP：前端经 Next.js 代理转发请求，后端看到的来源地址
多半是代理本身，按 IP 数会把所有学生算成同一个人。代价是别人可以故意输错
把某个同学的账号锁住一阵，所以锁定时间很短，管理员重置密码会立刻解锁。
"""

from __future__ import annotations

from collections import OrderedDict
from collections.abc import Callable
import logging
import math
import threading
import time

logger = logging.getLogger(__name__)

# 窗口内连续输错这么多次就锁定。学生在手机上输密码容易错，所以不设得太紧。
MAX_FAILURES = 8
# 失败次数只数最近这么长时间内的。
WINDOW_SECONDS = 600.0
# 锁定多久。
LOCKOUT_SECONDS = 600.0
# 最多同时记多少个用户名，防止有人用海量随机用户名撑爆内存。
MAX_TRACKED = 4096
_MAX_NAME_LENGTH = 100


class LoginThrottle:
    """按用户名统计登录失败，超过次数后在一段时间内拒绝再试。"""

    def __init__(
        self,
        *,
        max_failures: int = MAX_FAILURES,
        window_seconds: float = WINDOW_SECONDS,
        lockout_seconds: float = LOCKOUT_SECONDS,
        max_tracked: int = MAX_TRACKED,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_failures = max_failures
        self._window = window_seconds
        self._lockout = lockout_seconds
        self._max_tracked = max_tracked
        self._clock = clock
        self._lock = threading.Lock()
        # name -> (failure times, locked_until)
        self._entries: OrderedDict[str, tuple[list[float], float]] = OrderedDict()

    @staticmethod
    def _key(name: str) -> str:
        return (name or "").strip()[:_MAX_NAME_LENGTH]

    def retry_after(self, name: str) -> int:
        """还要等多少秒才能再试；没被锁返回 0。"""
        key = self._key(name)
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return 0
            remaining = entry[1] - self._clock()
            return math.ceil(remaining) if remaining > 0 else 0

    def begin_attempt(self, name: str) -> int:
        """原子地检查并预占一次验证机会；返回非零秒数时不再验证。"""
        wait, _ = self._record_attempt(name)
        return wait

    def record_failure(self, name: str) -> int:
        """记一次失败；这一次触发了锁定就返回锁定秒数，否则返回 0。"""
        _, lockout = self._record_attempt(name)
        return lockout

    def _record_attempt(self, name: str) -> tuple[int, int]:
        """分别返回已有锁的等待时间和本次新触发的锁定时间。"""
        key = self._key(name)
        with self._lock:
            now = self._clock()
            failures, locked_until = self._entries.get(key, ([], 0.0))
            if locked_until > now:
                return math.ceil(locked_until - now), 0
            failures = [moment for moment in failures if now - moment < self._window]
            failures.append(now)
            locked_now = len(failures) >= self._max_failures
            if locked_now:
                locked_until = now + self._lockout
                failures = []
            self._entries[key] = (failures, locked_until)
            self._entries.move_to_end(key)
            self._evict(now)
        if locked_now:
            seconds = math.ceil(self._lockout)
            logger.warning("Verification attempt limit reached; cooldown=%d seconds", seconds)
            return 0, seconds
        return 0, 0

    def record_success(self, name: str) -> None:
        """输对密码，或管理员重置了密码：清掉这个用户名的失败记录和锁定。"""
        with self._lock:
            self._entries.pop(self._key(name), None)

    def _evict(self, now: float) -> None:
        if len(self._entries) <= self._max_tracked:
            return
        # 先丢没有被锁、失败记录也都过期的，再丢最老的没被锁的，最后才动被锁的。
        for key in [
            key
            for key, (failures, locked_until) in self._entries.items()
            if locked_until <= now and all(now - moment >= self._window for moment in failures)
        ]:
            self._entries.pop(key, None)
        if len(self._entries) <= self._max_tracked:
            return
        for key in [
            key for key, (_f, locked_until) in self._entries.items() if locked_until <= now
        ]:
            if len(self._entries) <= self._max_tracked:
                return
            self._entries.pop(key, None)
        while len(self._entries) > self._max_tracked:
            self._entries.popitem(last=False)


LOGIN_THROTTLE = LoginThrottle()

# 自助注册时猜邀请码：不按 IP（后端看不到真实来源，原因同上），整个站点共用一个计数。
# 12 位码约 59 比特，限到每 10 分钟 20 次错误后随手猜不可能撞上；代价是有人故意乱填
# 会让注册页暂停 10 分钟，管理员手建账号不受影响。
SIGNUP_CODE_KEY = "invite-code"
SIGNUP_CODE_THROTTLE = LoginThrottle(max_failures=20, window_seconds=600.0, lockout_seconds=600.0)

__all__ = ["LOGIN_THROTTLE", "SIGNUP_CODE_KEY", "SIGNUP_CODE_THROTTLE", "LoginThrottle"]
