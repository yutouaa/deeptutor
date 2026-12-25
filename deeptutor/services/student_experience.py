"""给管理员看的「学生体验」：每个学生提问后等了多久、有没有没答成的。

只有次数、时间和比例，没有提问和回答的内容。两个来源对起来看：

* **套餐账本**（``PlanStore.turn_log``）：每次提问什么时候开始和结束、答成没有、问过哪几家中转站。
* **调用记录**（学生自己目录里的 ``usage.sqlite3``）：每次模型调用什么时候出的第一个字、多少输入命中了缓存。

「等了多久」从服务器收到提问算起，到模型出第一个字为止，中间重试、换家的时间都在里面。
学生删掉那次对话，这两处记录都还在，所以数不会变少；删掉整个账号，就不再列出来。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from contextlib import closing
from datetime import datetime, timezone
import logging
from pathlib import Path
import sqlite3
from statistics import median
import time
from typing import Any, Literal

from pydantic import BaseModel

from deeptutor.services.student_memory.distill import SOURCE as NOTES_SOURCE

logger = logging.getLogger(__name__)

DAY_SECONDS = 24 * 60 * 60

#: 等第一个字超过这么久算「等得久」。和自动换家的首字时限（``routing.FIRST_OUTPUT_SECONDS``）一样长：
#: 能换家的提问正常不会超过它，超过了就值得看一眼。
SLOW_SECONDS = 20.0

#: 每个学生最多列出几次没答成或等得久的提问。
MAX_TROUBLES = 10

Outcome = Literal["completed", "failed", "cancelled", "running"]


class TroubledQuestion(BaseModel):
    """一次没答成或等得久的提问。"""

    started_at: str
    mode: str
    outcome: Outcome
    #: 等第一个字等了几秒；一个字都没出是空。
    wait_seconds: float | None
    #: 从提问到结束一共几秒；还没结束是空。
    total_seconds: float | None
    #: 问过几家中转站；0 是请求根本没发出去（点数不够、模型停用等）。
    relays: int


class ExperienceNumbers(BaseModel):
    questions: int
    failed: int
    #: 学生自己点了停止的。
    stopped: int
    #: 等得久的，包括等了很久、一个字没出就停掉的。
    slow: int
    #: 不止问过一家中转站的。
    switched: int
    #: 等第一个字的中位数和最久的一次；没有出过字是空。
    typical_wait_seconds: float | None
    slowest_wait_seconds: float | None
    #: 输入里命中缓存的比例（0–1）；中转站没报这个数就是空，不当成 0。
    cache_hit_rate: float | None


class StudentExperience(ExperienceNumbers):
    account_id: str
    username: str
    disabled: bool
    last_asked_at: str | None
    #: 这个学生的调用记录读不出来：等待时间和缓存比例因此是空的。
    unreadable: bool
    troubles: list[TroubledQuestion]


class ExperienceReport(BaseModel):
    days: int
    slow_seconds: float
    total: ExperienceNumbers
    students: list[StudentExperience]


class _Calls:
    """一个学生在这段时间里的模型调用：每次提问的第一个字是什么时候出的，以及缓存用量。"""

    def __init__(self) -> None:
        self.first_word_at: dict[str, float] = {}
        self.prompt_tokens = 0
        self.cached_tokens = 0
        self.unreadable = False

    def add(self, row: Mapping[str, Any]) -> None:
        if row["turn_id"] and row["ttft"] is not None:
            at = row["started_at"] + row["ttft"]
            self.first_word_at[row["turn_id"]] = min(at, self.first_word_at.get(row["turn_id"], at))
        if row["cached"] is not None and row["prompt"]:
            self.prompt_tokens += row["prompt"]
            self.cached_tokens += row["cached"]


def _usage_db(student_id: str) -> Path:
    from deeptutor.multi_user.paths import get_path_service_for_scope, scope_for_user

    scope = scope_for_user(student_id, is_admin=False)
    return get_path_service_for_scope(scope).get_user_root() / "usage.sqlite3"


def _read_calls(path: Path, since: float) -> _Calls:
    calls = _Calls()
    if not path.exists():  # 还没提过问就没有这个文件
        return calls
    try:
        uri = f"{path.resolve().as_uri()}?mode=ro"
        with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as conn:
            conn.row_factory = sqlite3.Row
            for row in conn.execute(
                "SELECT turn_id, started_at, "
                "json_extract(usage_json, '$.ttft_seconds') AS ttft, "
                "json_extract(usage_json, '$.prompt_tokens') AS prompt, "
                "json_extract(usage_json, '$.cache_read_input_tokens') AS cached "
                # 后台整理学习笔记不是学生在等的提问，每次都是新内容，会把缓存比例拉低。
                "FROM llm_calls WHERE started_at >= ? AND source <> ?",
                (since, NOTES_SOURCE),
            ):
                calls.add(row)
    except sqlite3.Error:
        logger.warning("Could not read the model calls behind %s", path, exc_info=True)
        calls = _Calls()
        calls.unreadable = True
    return calls


def _seconds(value: object) -> float | None:
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment.replace(tzinfo=moment.tzinfo or timezone.utc).timestamp()


def turn_outcome(turn: Mapping[str, Any]) -> Outcome:
    """``PlanStore.turn_log`` 里的一次提问答成了没有。"""
    if turn["outcome"] in {"completed", "cancelled"}:
        return turn["outcome"]
    return "failed" if turn["outcome"] or turn["finished_at"] else "running"


def _question(turn: Mapping[str, Any], calls: _Calls) -> TroubledQuestion:
    asked = _seconds(turn["started_at"]) or 0.0
    first_word = calls.first_word_at.get(turn["turn_id"])
    finished = _seconds(turn["finished_at"]) if turn["finished_at"] else None
    return TroubledQuestion(
        started_at=turn["started_at"],
        mode=turn["mode"],
        outcome=turn_outcome(turn),
        wait_seconds=None if first_word is None else max(first_word - asked, 0.0),
        total_seconds=None if finished is None else max(finished - asked, 0.0),
        relays=len(turn["relays"]),
    )


def _is_slow(question: TroubledQuestion) -> bool:
    waited = question.wait_seconds
    # 没答成的单独算；等了很久没等到字、自己停掉的，也是等得久。
    if waited is None and question.outcome == "cancelled":
        waited = question.total_seconds
    return waited is not None and waited > SLOW_SECONDS


def _numbers(questions: Iterable[TroubledQuestion], calls: Iterable[_Calls]) -> dict[str, Any]:
    asked, read = list(questions), list(calls)
    waits = [q.wait_seconds for q in asked if q.wait_seconds is not None]
    prompt = sum(c.prompt_tokens for c in read)
    return {
        "questions": len(asked),
        "failed": sum(q.outcome == "failed" for q in asked),
        "stopped": sum(q.outcome == "cancelled" for q in asked),
        "slow": sum(map(_is_slow, asked)),
        "switched": sum(q.relays > 1 for q in asked),
        "typical_wait_seconds": median(waits) if waits else None,
        "slowest_wait_seconds": max(waits, default=None),
        "cache_hit_rate": sum(c.cached_tokens for c in read) / prompt if prompt else None,
    }


def _student(
    user: Mapping[str, Any], turns: Iterable[Mapping[str, Any]], since: float
) -> tuple[StudentExperience, list[TroubledQuestion], _Calls]:
    calls = _read_calls(_usage_db(user["id"]), since)
    questions = [_question(turn, calls) for turn in turns]
    troubles = [q for q in questions if q.outcome == "failed" or _is_slow(q)]
    row = StudentExperience(
        account_id=user["id"],
        username=user["username"],
        disabled=bool(user.get("disabled")),
        last_asked_at=questions[-1].started_at if questions else None,
        unreadable=calls.unreadable,
        troubles=troubles[: -MAX_TROUBLES - 1 : -1],  # 最近的在前
        **_numbers(questions, [calls]),
    )
    return row, questions, calls


def student_experience(
    user: Mapping[str, Any], turns: Iterable[Mapping[str, Any]], since: float
) -> StudentExperience:
    """一个学生 ``since``（时间戳）以来的情况；``turns`` 是他自己的 ``PlanStore.turn_log``。"""
    return _student(user, turns, since)[0]


def build_experience_report(days: int, now: float | None = None) -> ExperienceReport:
    """最近 ``days`` 个 24 小时里每个学生的情况；没答成或等得久的排在前面。"""
    from deeptutor.multi_user.identity import list_user_info
    from deeptutor.services.plans.store import get_plan_store

    since = (time.time() if now is None else now) - days * DAY_SECONDS
    turns: dict[str, list[dict]] = {}
    for turn in get_plan_store().turn_log(since):
        turns.setdefault(turn["account_id"], []).append(turn)

    students: list[StudentExperience] = []
    everyone: list[TroubledQuestion] = []
    every_call: list[_Calls] = []
    for user in list_user_info():
        if user.get("preset") != "student":
            continue
        row, questions, calls = _student(user, turns.get(user["id"], []), since)
        everyone += questions
        every_call.append(calls)
        students.append(row)
    students.sort(key=lambda s: s.last_asked_at or "", reverse=True)
    students.sort(key=lambda s: (-s.failed, -s.slow))
    return ExperienceReport(
        days=days,
        slow_seconds=SLOW_SECONDS,
        total=ExperienceNumbers(**_numbers(everyone, every_call)),
        students=students,
    )


__all__ = [
    "SLOW_SECONDS",
    "ExperienceReport",
    "StudentExperience",
    "build_experience_report",
    "student_experience",
    "turn_outcome",
]
