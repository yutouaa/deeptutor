"""家长的使用情况报告：孩子这周、最近 7 天提了几个问题、用了几天，最近一次是什么时候，做题情况怎样。

提问次数来自套餐账本里每个提问的「开始时间」和状态（``PlanStore.turn_history``），做题情况是
``services/study_summary.py`` 的三个数字：不取聊天内容，也不取题目和作答。日期按北京时间算
（家长和学生都在国内，服务器所在的时区不该影响家长看到的话）。

分成三步，各自能单独测：``count_usage``（只数数，纯函数）、``build_report``（读账本和套餐，
有 I/O）、``render``（排成一段文字，纯函数）。
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import time

from deeptutor.services.study_summary import StudySummary, build_study_summary

from . import parent_messages as texts
from .messages import LOCAL_TZ, weekday_of
from .quota import QuotaSummary, current_summary

#: 「最近 7 天」包括今天在内的 7 个日历日。
RECENT_DAYS = 7


@dataclass(frozen=True, slots=True)
class UsageCounts:
    week_days: int = 0
    week_questions: int = 0
    recent_days: int = 0
    recent_questions: int = 0
    #: 最近一次提问的时间（北京时间）；一次都没有就是 None。
    last_asked_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class UsageReport:
    student_name: str
    #: 生成报告的时刻（北京时间）。
    now: datetime
    counts: UsageCounts
    quota: QuotaSummary | None
    #: 做题情况；读不到时是 None，报告里就不写这一栏。
    study: StudySummary | None = None


def _parse(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(LOCAL_TZ)


def count_usage(started_at: Iterable[str], now: float) -> UsageCounts:
    """把一串「提问开始时间」（ISO）数成这周和最近 7 天的天数和次数。

    「这周」从周一零点算起；没有来自未来的记录（时钟不准时可能出现），解析不了的记录跳过。
    """
    local_now = datetime.fromtimestamp(now, LOCAL_TZ)
    today = local_now.date()
    week_start = today - timedelta(days=today.weekday())
    recent_start = today - timedelta(days=RECENT_DAYS - 1)
    week_dates: list = []
    recent_dates: list = []
    last: datetime | None = None
    for raw in started_at:
        moment = _parse(raw)
        if moment is None or moment > local_now:
            continue
        day = moment.date()
        if day >= week_start:
            week_dates.append(day)
        if day >= recent_start:
            recent_dates.append(day)
        if last is None or moment > last:
            last = moment
    return UsageCounts(
        week_days=len(set(week_dates)),
        week_questions=len(week_dates),
        recent_days=len(set(recent_dates)),
        recent_questions=len(recent_dates),
        last_asked_at=last,
    )


def build_report(student_id: str, now: float | None = None) -> UsageReport | None:
    """读这个学生的提问记录和套餐，整理成报告。学生账号不在了就是 None；账本打不开会抛错。"""
    from deeptutor.multi_user.identity import get_user_by_id
    from deeptutor.services.plans.store import get_plan_store

    found = get_user_by_id(student_id)
    if found is None:
        return None
    moment = time.time() if now is None else now
    history = get_plan_store().turn_history(student_id)
    return UsageReport(
        student_name=found[0],
        now=datetime.fromtimestamp(moment, LOCAL_TZ),
        counts=count_usage((item["started_at"] for item in history), moment),
        quota=current_summary(student_id),
        study=build_study_summary(student_id, history, moment),
    )


def _period_line(label: str, days: int, questions: int) -> str:
    if questions <= 0:
        return f"{label}：没有使用记录"
    return f"{label}：用了 {days} 天，共提问 {questions} 次"


def _last_line(counts: UsageCounts, now: datetime) -> str:
    last = counts.last_asked_at
    if last is None:
        return "最近一次提问：还没有提问过"
    clock = last.strftime("%H:%M")
    gap_days = (now.date() - last.date()).days
    if gap_days <= 0:
        return f"最近一次提问：今天 {clock}"
    if gap_days == 1:
        return f"最近一次提问：昨天 {clock}"
    return f"最近一次提问：{last.month}月{last.day}日"


def render(report: UsageReport, *, weekly: bool = False) -> str:
    """排成发给家长的文字：只有次数、天数、时间、做题的对错数和套餐百分比。"""
    now = report.now
    counts = report.counts
    day = weekday_of(now.isoformat())
    lines = [texts.WEEKLY_HEADER] if weekly else []
    lines += [
        f"「{report.student_name}」的学习情况（{now.month}月{now.day}日 {day}）",
        "",
        _period_line("本周（周一起）", counts.week_days, counts.week_questions),
        _period_line("最近 7 天", counts.recent_days, counts.recent_questions),
        _last_line(counts, now),
        "",
        *([*texts.study_lines(report.study), ""] if report.study is not None else []),
        texts.quota_lines(report.quota),
        "",
        texts.PRIVACY_LINE,
    ]
    return "\n".join(lines)


__all__ = [
    "RECENT_DAYS",
    "UsageCounts",
    "UsageReport",
    "build_report",
    "count_usage",
    "render",
]
