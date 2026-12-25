"""给家长看的「做题情况」：最近 7 天独立做对几道练习题，看了几次完整解答。

只有三个数，没有题目、作答和聊天内容。家长网页（``services/parent_view.py``）、微信里的家长简报
（``services/wechat/reports.py``）和后台的学生汇总页（``services/admin_data.py``，天数可选）用同一套数：

* **练习题**来自学生自己聊天库里出题卡片留下的记录。「独立做对」指第一次提交就答对；卡片提交后会
  亮出答案，所以改过答案再对的不算（``notebook_entries.answer_changed``）。还没批改出对错的题
  （开放题没点 AI 批改、照片作答还没判）不计入，不能让家长以为孩子做错了。学生从聊天里收进错题本的
  讲解不是练习题，也不计入。
* **完整解答**来自套餐账本里每个提问的模式：用「解题」模式问一次、答完了算一次。学生删掉那次对话，
  账本里的记录还在，所以这个数不会变少。

问答里先提示后讲解的讨论分不出「做对」和「看答案」，不计入，页面上会说明。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timedelta
import logging
from pathlib import Path
import re
import sqlite3
from typing import Any

from deeptutor.services.wechat.messages import LOCAL_TZ

logger = logging.getLogger(__name__)

#: 「最近 7 天」包括今天在内的 7 个日历日（北京时间），和提问次数那一栏一致。
STUDY_DAYS = 7

#: 「解题」模式的名字（``student_access.STUDENT_CAPABILITIES``）。
FULL_SOLUTION_MODE = "deep_solve"

#: 回合答成了（``PlanStore.turn_history`` 的 ``outcome``）：答失败、中途停掉、还在答的都不算。
_ANSWERED = "completed"

#: 出题卡片自己就能判对错的题型；其余题型要点了 AI 批改才有对错。
#: 别名和 ``web/lib/quiz-question-type.ts`` 一致：卡片把题目自带的题型名原样存下来。
_SELF_GRADED_TYPES = frozenset(
    {
        "choice",
        "multiple_choice",
        "multiple-choice",
        "mcq",
        "concept",
        "true_false",
        "true-false",
        "tf",
        "judgement",
        "fill_in_blank",
        "fill-in-the-blank",
        "fill_in_the_blank",
        "cloze",
    }
)

#: 学生从聊天里收进错题本的讲解（``web/features/student-shell/mistakes/model.ts``）。
CHAT_SAVED_TYPE = "chat_saved"


@dataclass(frozen=True, slots=True)
class StudySummary:
    #: 批改出对错的练习题数。
    answered: int = 0
    #: 其中第一次提交就答对的。
    first_try: int = 0
    #: 用「解题」看完整解答的次数。
    full_solutions: int = 0
    days: int = STUDY_DAYS


def _window(now: float, days: int = STUDY_DAYS) -> tuple[float, float]:
    """最近 ``days`` 个日历日（北京时间，含今天）的起点和终点（时间戳）。"""
    today = datetime.fromtimestamp(now, LOCAL_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    return (today - timedelta(days=days - 1)).timestamp(), now


def practice_result(row: Mapping[str, Any]) -> bool | None:
    """这道练习题现在是对（``True``）还是错（``False``）；还没判、作废、不是练习题是 ``None``。"""
    question_type = re.sub(r"\s+", "_", str(row["question_type"] or "").strip().lower())
    result = str(row["result"] or "") or ("correct" if row["is_correct"] else "incorrect")
    if question_type == CHAT_SAVED_TYPE or result in {"ungraded", "voided"}:
        return None
    right = result == "correct"
    judged = question_type in _SELF_GRADED_TYPES or bool(row["ai_verdict_json"])
    return right if right or judged else None


def count_practice(rows: Iterable[Mapping[str, Any]]) -> tuple[int, int]:
    """``(批改出对错的题数, 第一次就答对的题数)``。"""
    answered = first_try = 0
    for row in rows:
        right = practice_result(row)
        if right is None:
            continue
        answered += 1
        if right and not row["answer_changed"]:
            first_try += 1
    return answered, first_try


def count_full_solutions(
    history: Iterable[Mapping[str, Any]], now: float, days: int = STUDY_DAYS
) -> int:
    since, until = _window(now, days)
    count = 0
    for item in history:
        if item.get("mode") != FULL_SOLUTION_MODE or item.get("outcome") != _ANSWERED:
            continue
        try:
            started = datetime.fromisoformat(str(item["started_at"]).replace("Z", "+00:00"))
        except ValueError:
            continue
        if since <= started.timestamp() <= until:
            count += 1
    return count


def student_chat_db(student_id: str) -> Path:
    from deeptutor.multi_user.paths import get_path_service_for_scope, scope_for_user

    scope = scope_for_user(student_id, is_admin=False)
    return get_path_service_for_scope(scope).get_chat_history_db()


def _practice_rows(db_path: Path, now: float, days: int) -> list[sqlite3.Row]:
    """只读打开学生的聊天库，只取判对错要用的几列，不取题目和作答。"""
    since, until = _window(now, days)
    uri = f"{db_path.resolve().as_uri()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as conn:
        conn.row_factory = sqlite3.Row
        return conn.execute(
            "SELECT question_type, result, is_correct, answer_changed, ai_verdict_json "
            "FROM notebook_entries "
            "WHERE source = 'deep_question' AND created_at BETWEEN ? AND ?",
            (since, until),
        ).fetchall()


def build_study_summary(
    student_id: str, history: Iterable[Mapping[str, Any]], now: float, days: int = STUDY_DAYS
) -> StudySummary | None:
    """``history`` 是 ``PlanStore.turn_history`` 的结果。聊天库读不了时是 ``None``：不报假的 0。"""
    db_path = student_chat_db(student_id)
    rows: list[sqlite3.Row] = []
    # 学生还没聊过天就没有聊天库，那就是真的 0。
    if db_path.exists():
        try:
            rows = _practice_rows(db_path, now, days)
        except sqlite3.Error:
            logger.warning("Could not read the practice record of %s", student_id, exc_info=True)
            return None
    answered, first_try = count_practice(rows)
    return StudySummary(
        answered=answered,
        first_try=first_try,
        full_solutions=count_full_solutions(history, now, days),
        days=days,
    )


__all__ = [
    "CHAT_SAVED_TYPE",
    "FULL_SOLUTION_MODE",
    "STUDY_DAYS",
    "StudySummary",
    "build_study_summary",
    "count_full_solutions",
    "count_practice",
    "practice_result",
    "student_chat_db",
]
