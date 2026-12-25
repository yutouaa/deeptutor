"""登录失败限次的计数规则。"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

from deeptutor.services.login_throttle import LoginThrottle


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _throttle(clock: _Clock, **overrides) -> LoginThrottle:
    options = {
        "max_failures": 3,
        "window_seconds": 60,
        "lockout_seconds": 120,
        "max_tracked": 4,
        "clock": clock,
    }
    return LoginThrottle(**{**options, **overrides})


def test_the_failure_that_reaches_the_limit_locks_the_name() -> None:
    clock = _Clock()
    throttle = _throttle(clock)
    assert throttle.record_failure("a") == 0
    assert throttle.record_failure("a") == 0
    assert throttle.retry_after("a") == 0
    assert throttle.record_failure("a") == 120
    assert throttle.retry_after("a") == 120


def test_attempts_share_one_budget_across_threads_without_extending_lockout(caplog):
    clock = _Clock()
    throttle = _throttle(clock)
    name = "student@example.test"
    with ThreadPoolExecutor(max_workers=4) as pool:
        waits = list(pool.map(throttle.begin_attempt, [name] * 6))
    assert sorted(waits) == [0, 0, 0, 120, 120, 120]
    assert "cooldown=120" in caplog.text
    assert name not in caplog.text
    clock.now += 30
    assert throttle.begin_attempt(name) == 90
    clock.now += 90
    assert throttle.begin_attempt(name) == 0


def test_the_lock_counts_down_and_then_lifts() -> None:
    clock = _Clock()
    throttle = _throttle(clock)
    for _ in range(3):
        throttle.record_failure("a")
    clock.now += 100
    assert throttle.retry_after("a") == 20
    clock.now += 21
    assert throttle.retry_after("a") == 0
    # 解锁后重新计数，不是再错一次就锁。
    assert throttle.record_failure("a") == 0


def test_failures_outside_the_window_are_forgotten() -> None:
    clock = _Clock()
    throttle = _throttle(clock)
    throttle.record_failure("a")
    throttle.record_failure("a")
    clock.now += 61
    assert throttle.record_failure("a") == 0
    assert throttle.retry_after("a") == 0


def test_names_are_counted_separately_and_a_success_clears_one() -> None:
    clock = _Clock()
    throttle = _throttle(clock)
    for _ in range(3):
        throttle.record_failure("a")
    throttle.record_failure("b")
    assert throttle.retry_after("a") > 0
    assert throttle.retry_after("b") == 0
    throttle.record_success("a")
    assert throttle.retry_after("a") == 0


def test_surrounding_spaces_do_not_make_a_new_name() -> None:
    clock = _Clock()
    throttle = _throttle(clock)
    for _ in range(3):
        throttle.record_failure(" a ")
    assert throttle.retry_after("a") > 0


def test_a_flood_of_random_names_cannot_evict_a_locked_name() -> None:
    clock = _Clock()
    throttle = _throttle(clock)
    for _ in range(3):
        throttle.record_failure("victim")
    for index in range(50):
        throttle.record_failure(f"random-{index}")
    assert throttle.retry_after("victim") > 0
    assert len(throttle._entries) <= 4
