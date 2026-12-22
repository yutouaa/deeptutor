"""家长的使用情况报告：怎么数、怎么排版、家长说的话怎么认、周报的时刻怎么算。

都是不碰磁盘的纯函数；读账本的那一步在 ``tests/multi_user/test_wechat_parent_bot.py`` 里连着账本测。
"""

from __future__ import annotations

from datetime import datetime, timedelta
import time

import pytest

from deeptutor.services.study_summary import StudySummary
from deeptutor.services.wechat import parent_messages as texts
from deeptutor.services.wechat.messages import LOCAL_TZ
from deeptutor.services.wechat.parent_bot import classify, latest_weekly_moment
from deeptutor.services.wechat.quota import QuotaSummary
from deeptutor.services.wechat.reports import (
    UsageCounts,
    UsageReport,
    count_usage,
    render,
)


def beijing(year, month, day, hour=0, minute=0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=LOCAL_TZ)


def iso(moment: datetime) -> str:
    return moment.isoformat()


# 2026-12-16 是周三；这一周从 2026-12-14（周一）算起，最近 7 天是 12-10 到 12-16。
NOW = beijing(2026, 12, 16, 12, 0)


def test_a_new_student_has_nothing_to_count():
    assert count_usage([], NOW.timestamp()) == UsageCounts()


def test_questions_are_counted_by_beijing_day_this_week_and_over_the_last_seven_days():
    starts = [
        iso(beijing(2026, 12, 9, 22)),  # 8 天内的第 8 天：哪个窗口都不算
        iso(beijing(2026, 12, 10, 8)),  # 最近 7 天的第一天，不在本周
        iso(beijing(2026, 12, 13, 23, 50)),  # 周日深夜：不在本周，在最近 7 天
        # 北京时间周一 00:10，用 UTC 写就是周日：按北京时间归到周一
        "2026-12-13T16:10:00+00:00",
        iso(beijing(2026, 12, 14, 9)),
        iso(beijing(2026, 12, 14, 9, 30)),
        iso(beijing(2026, 12, 15, 20)),
        iso(beijing(2026, 12, 16, 11)),
    ]
    counts = count_usage(starts, NOW.timestamp())
    assert (counts.week_days, counts.week_questions) == (3, 5)
    assert (counts.recent_days, counts.recent_questions) == (5, 7)
    assert counts.last_asked_at == beijing(2026, 12, 16, 11)


def test_the_week_starts_on_monday_even_when_today_is_monday():
    monday = beijing(2026, 12, 14, 8)
    counts = count_usage(
        [iso(beijing(2026, 12, 13, 21)), iso(beijing(2026, 12, 14, 7))], monday.timestamp()
    )
    assert (counts.week_days, counts.week_questions) == (1, 1)
    assert (counts.recent_days, counts.recent_questions) == (2, 2)


def test_records_from_the_future_and_unreadable_records_are_ignored():
    starts = [
        iso(NOW + timedelta(hours=1)),  # 时钟不准造成的「未来」记录
        "",
        "not a time",
        None,
        12345,
        iso(beijing(2026, 12, 16, 9)),
    ]
    counts = count_usage(starts, NOW.timestamp())  # type: ignore[arg-type]
    assert counts.week_questions == 1 and counts.recent_questions == 1


def test_a_time_without_a_zone_is_read_as_utc_and_z_means_utc():
    # 04:30 UTC 是北京时间 12:30，已经过了「现在」(12:00)——所以用更早的两个时间
    counts = count_usage(["2026-12-16T01:00:00", "2026-12-16T02:00:00Z"], NOW.timestamp())
    assert counts.week_questions == 2
    assert counts.last_asked_at == beijing(2026, 12, 16, 10)


def report(**changes) -> UsageReport:
    defaults = dict(
        student_name="xiaoming",
        now=NOW,
        counts=UsageCounts(
            week_days=3,
            week_questions=5,
            recent_days=5,
            recent_questions=7,
            last_asked_at=beijing(2026, 12, 16, 11),
        ),
        quota=QuotaSummary(
            "ok",
            plan_name="基础版",
            total_percent=62,
            week_percent=40,
            expires_at="2027-01-30T00:00:00+08:00",
        ),
    )
    defaults.update(changes)
    return UsageReport(**defaults)


def test_the_report_has_numbers_times_and_the_plan_and_nothing_else():
    text = render(report())
    assert text.splitlines() == [
        "「xiaoming」的学习情况（12月16日 周三）",
        "",
        "本周（周一起）：用了 3 天，共提问 5 次",
        "最近 7 天：用了 5 天，共提问 7 次",
        "最近一次提问：今天 11:00",
        "",
        "学习套餐：基础版",
        "整个套餐还剩约 62%，本周还剩约 40%。",
        "到期：2027-01-30。",
        "",
        texts.PRIVACY_LINE,
    ]


def test_the_report_says_what_was_solved_alone_and_how_many_full_solutions_were_opened():
    lines = render(
        report(study=StudySummary(answered=9, first_try=6, full_solutions=2))
    ).splitlines()
    assert lines[5:9] == [
        "",
        "练习题（最近 7 天）：做了 9 题，独立做对 6 题",
        "直接看完整解答（最近 7 天）：2 次",
        "",
    ]
    # 没做练习、没看过完整解答时说成一句话，不摆一排 0。
    quiet = render(report(study=StudySummary()))
    assert "练习题（最近 7 天）：还没有做" in quiet
    assert "直接看完整解答（最近 7 天）：没有" in quiet


def test_the_weekly_report_says_so_at_the_top():
    assert render(report(), weekly=True).startswith(texts.WEEKLY_HEADER + "\n")
    assert not render(report()).startswith(texts.WEEKLY_HEADER)


@pytest.mark.parametrize(
    ("last", "expected"),
    [
        (beijing(2026, 12, 16, 8, 5), "最近一次提问：今天 08:05"),
        (beijing(2026, 12, 15, 23, 59), "最近一次提问：昨天 23:59"),
        (beijing(2026, 12, 12, 21, 0), "最近一次提问：12月12日"),
        (None, "最近一次提问：还没有提问过"),
    ],
)
def test_the_last_question_is_said_the_way_a_person_would(last, expected):
    counts = UsageCounts(last_asked_at=last)
    assert expected in render(report(counts=counts)).splitlines()


def test_a_quiet_week_says_so_instead_of_showing_zeros():
    text = render(report(counts=UsageCounts()))
    assert "本周（周一起）：没有使用记录" in text
    assert "最近 7 天：没有使用记录" in text
    assert "0 次" not in text


def test_the_report_never_mentions_what_was_asked():
    text = render(report())
    for word in ("问题内容", "对话", "聊天记录"):
        assert word not in text.replace(texts.PRIVACY_LINE, "")
    assert "看不到" in text  # 家长每次都被提醒：这里只有次数和时间


@pytest.mark.parametrize(
    ("summary", "expected"),
    [
        (None, "学习套餐：暂时查不到。"),
        (QuotaSummary("none"), "学习套餐：还没有开通。"),
        (QuotaSummary("expired"), "学习套餐：已到期。需要续费请联系管理员。"),
        (QuotaSummary("total_exhausted"), "学习套餐：额度已经用完。需要续费或加量请联系管理员。"),
        (
            QuotaSummary("week_exhausted", reset_at="2026-12-21T00:00:00+08:00"),
            "学习套餐：本周额度已用完，周一恢复。",
        ),
        (QuotaSummary("week_exhausted"), "学习套餐：本周额度已用完。"),
        (QuotaSummary("held"), "学习套餐：有一条回答还在结算。"),
        (QuotaSummary("ok"), "学习套餐\n额度充足。"),
        (
            QuotaSummary("tight", plan_name="基础版", total_percent=15, week_percent=8),
            "学习套餐：基础版\n整个套餐还剩约 15%，本周还剩约 8%，额度有点紧张。",
        ),
        (QuotaSummary("tight"), "学习套餐\n额度有点紧张。"),
    ],
)
def test_the_plan_line_is_written_for_a_parent(summary, expected):
    assert texts.quota_lines(summary) == expected


def test_plan_points_are_never_shown():
    summary = QuotaSummary("ok", plan_name="基础版", total_percent=62, week_percent=40)
    assert "点" not in texts.quota_lines(summary).replace("点数", "?")


# ---------------------------------------------------------------------------
# 家长说的话
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "said",
    [
        "同意",
        "我同意",
        " 同意 ",
        "同意。",
        "同意！",
        "「同意」",
        "确认",
        "确认同意",
        "Yes",
        "AGREE",
        "同 意",
    ],
)
def test_consent_is_only_a_whole_sentence_that_says_so(said):
    assert classify(said) == "agree"


@pytest.mark.parametrize(
    "said",
    [
        "我同意你说的，但是我想先问问孩子",
        "不同意",  # 不是同意
        "同意吗？",
        "好的",  # 看懂了不等于同意
        "ok",
        "好",
        "",
    ],
)
def test_nothing_else_counts_as_consent(said):
    assert classify(said) != "agree"


@pytest.mark.parametrize("said", ["取消", "不同意", "拒绝", "不是家长", "No", "取消！"])
def test_declining_words(said):
    assert classify(said) == "decline"


@pytest.mark.parametrize(
    ("said", "meaning"),
    [
        ("帮助", "help"),
        ("/帮助", "help"),
        ("／帮助", "help"),  # 全角斜杠
        ("help", "help"),
        ("？", "help"),
        ("取消连接", "unbind"),
        ("取消 连接", "unbind"),
        ("解除绑定", "unbind"),
        ("解绑", "unbind"),
        ("关闭周报", "weekly_off"),
        ("关闭周报。", "weekly_off"),
        ("退订", "weekly_off"),
        ("开启周报", "weekly_on"),
        ("订阅", "weekly_on"),
        ("链接", "link"),
        ("/链接。", "link"),
        ("家长链接", "link"),
        ("发我链接", "link"),
        ("我要看链接里的内容", "other"),
        ("不要", "cancel"),
        ("停止", "cancel"),
        ("学习情况", "other"),
        ("孩子今天问了什么？", "other"),
        ("谢谢", "other"),
    ],
)
def test_commands_are_whole_words(said, meaning):
    assert classify(said) == meaning


# ---------------------------------------------------------------------------
# 周报的时刻
# ---------------------------------------------------------------------------


def moment(ts: int) -> datetime:
    return datetime.fromtimestamp(ts, LOCAL_TZ)


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        # 周日 19:59 还没到今晚的汇报：用上一个周日
        (beijing(2026, 12, 20, 19, 59), beijing(2026, 12, 13, 20)),
        (beijing(2026, 12, 20, 20, 0), beijing(2026, 12, 20, 20)),
        (beijing(2026, 12, 20, 23, 59), beijing(2026, 12, 20, 20)),
        (beijing(2026, 12, 21, 10, 0), beijing(2026, 12, 20, 20)),  # 周一
        (beijing(2026, 12, 19, 23, 59), beijing(2026, 12, 13, 20)),  # 周六
        (beijing(2027, 1, 1, 0, 0), beijing(2026, 12, 27, 20)),  # 跨年
    ],
)
def test_the_latest_weekly_moment_is_the_most_recent_sunday_at_eight_pm_in_beijing(now, expected):
    result = latest_weekly_moment(int(now.timestamp()))
    assert moment(result) == expected
    assert isinstance(result, int)
    assert moment(result).weekday() == 6 and moment(result).hour == 20


@pytest.mark.skipif(not hasattr(time, "tzset"), reason="这个平台不能在进程里换时区")
def test_the_weekly_moment_does_not_depend_on_the_servers_timezone(monkeypatch):
    now = beijing(2026, 12, 21, 10, 0)
    try:
        with monkeypatch.context() as patch:
            patch.setenv("TZ", "America/Los_Angeles")
            time.tzset()
            assert moment(latest_weekly_moment(int(now.timestamp()))) == beijing(2026, 12, 20, 20)
    finally:
        time.tzset()
