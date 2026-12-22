"""家长查看页的数据：这个学生最近 14 天每天问了几次，这周和最近 7 天的次数，做题情况，额度还剩几成。

和微信里的家长简报（``services/wechat/reports.py``）用同一套数：提问次数来自套餐账本里每个提问的
「开始时间」和状态（``PlanStore.turn_history``），额度来自 ``services/wechat/quota.py`` 的摘要，
做题情况（独立做对几题、看了几次完整解答）来自 ``services/study_summary.py``，只有数字。
**不取聊天内容，也不取题目和作答**，学生用了哪个模型、花了多少点数也不出现：家长只看得到
次数、天数、时间和百分比。日期一律按北京时间算，和微信简报一致。
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import time
from typing import Any

from deeptutor.services.study_summary import StudySummary, build_study_summary
from deeptutor.services.wechat.messages import LOCAL_TZ
from deeptutor.services.wechat.quota import QuotaSummary, current_summary
from deeptutor.services.wechat.reports import count_usage

#: 图上画几天（含今天）。
CHART_DAYS = 14


def _local_day(value: object):
    if not isinstance(value, str) or not value:
        return None
    try:
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(LOCAL_TZ)


def daily_questions(
    started_at: list[str], now: float, days: int = CHART_DAYS
) -> list[dict[str, Any]]:
    """最近 ``days`` 天（含今天，北京时间）每天的提问次数，从早到晚；没有提问的日子也在，次数是 0。"""
    local_now = datetime.fromtimestamp(now, LOCAL_TZ)
    today = local_now.date()
    counts = {today - timedelta(days=offset): 0 for offset in range(days)}
    for raw in started_at:
        moment = _local_day(raw)
        # 来自未来的记录（时钟不准时可能有）和解析不了的记录都不数。
        if moment is None or moment > local_now:
            continue
        if moment.date() in counts:
            counts[moment.date()] += 1
    return [{"date": day.isoformat(), "questions": counts[day]} for day in sorted(counts)]


def _quota(summary: QuotaSummary | None) -> dict[str, Any] | None:
    if summary is None:
        return None
    return {
        "state": summary.state,
        "plan_name": summary.plan_name,
        "total_percent": summary.total_percent,
        "week_percent": summary.week_percent,
        "expires_at": summary.expires_at,
        "reset_at": summary.reset_at,
    }


def _study(summary: StudySummary | None) -> dict[str, Any] | None:
    if summary is None:
        return None
    return {
        "days": summary.days,
        "answered": summary.answered,
        "first_try": summary.first_try,
        "full_solutions": summary.full_solutions,
    }


def build_parent_view(student_id: str, now: float | None = None) -> dict[str, Any] | None:
    """读这个学生的提问记录和套餐，整理成家长页的内容。账号不在了是 None；账本打不开会抛错。"""
    from deeptutor.multi_user.identity import get_user_by_id
    from deeptutor.services.plans.store import get_plan_store

    found = get_user_by_id(student_id)
    if found is None:
        return None
    username, record = found
    # 只有学生有家长页；停用的账号（比如套餐到期暂停）家长页也一起关着。
    if record.get("preset") != "student" or record.get("disabled"):
        return None
    moment = time.time() if now is None else now
    history = get_plan_store().turn_history(student_id)
    started = [item["started_at"] for item in history]
    counts = count_usage(started, moment)
    local_now = datetime.fromtimestamp(moment, LOCAL_TZ)
    return {
        "student_name": username,
        "grade": record.get("grade") if isinstance(record.get("grade"), int) else None,
        "generated_at": local_now.isoformat(),
        "week": {"days": counts.week_days, "questions": counts.week_questions},
        "recent": {"days": counts.recent_days, "questions": counts.recent_questions},
        "last_asked_at": counts.last_asked_at.isoformat() if counts.last_asked_at else None,
        "daily": daily_questions(started, moment),
        "study": _study(build_study_summary(student_id, history, moment)),
        "quota": _quota(current_summary(student_id)),
    }


__all__ = ["CHART_DAYS", "build_parent_view", "daily_questions"]
