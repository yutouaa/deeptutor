"""家长看到的三个做题数字是怎么数出来的：什么算「独立做对」，什么算「看了完整解答」。"""

from __future__ import annotations

from datetime import datetime

import pytest

from deeptutor.services.study_summary import count_full_solutions, count_practice
from deeptutor.services.wechat.messages import LOCAL_TZ

NOW = datetime(2026, 12, 16, 12, tzinfo=LOCAL_TZ).timestamp()


def row(**changes):
    return {
        "question_type": "choice",
        "result": "",
        "is_correct": 0,
        "answer_changed": 0,
        "ai_verdict_json": "",
        **changes,
    }


@pytest.mark.parametrize(
    ("entry", "expected"),
    [
        (row(is_correct=1), (1, 1)),
        (row(result="correct", is_correct=1), (1, 1)),
        (row(), (1, 0)),
        # 看过答案再改对：做过，不算独立做对。
        (row(is_correct=1, answer_changed=1), (1, 0)),
        # 卡片把题目自带的题型名原样存下来，写法不一样也要认得。
        (row(question_type="Fill in the blank"), (1, 0)),
        (row(question_type="multiple-choice"), (1, 0)),
        # 开放题没点 AI 批改时还没有对错，不能让家长以为做错了。
        (row(question_type="written"), (0, 0)),
        (row(question_type="written", result="ungraded"), (0, 0)),
        (row(question_type="written", result="partial", ai_verdict_json="{}"), (1, 0)),
        (row(question_type="written", is_correct=1), (1, 1)),
        (row(result="voided", is_correct=1), (0, 0)),
        # 从聊天里收进错题本的讲解不是练习题。
        (row(question_type="chat_saved", is_correct=1), (0, 0)),
    ],
)
def test_what_counts_as_practised_and_as_solved_alone(entry, expected):
    assert count_practice([entry]) == expected


def turn(day: int, hour: int = 10, *, mode: str = "deep_solve", outcome: str = "completed"):
    moment = datetime(2026, 12, day, hour, tzinfo=LOCAL_TZ)
    return {"started_at": moment.isoformat(), "mode": mode, "outcome": outcome, "state": "settled"}


def test_only_answered_solve_turns_of_the_last_seven_beijing_days_are_full_solutions():
    assert count_full_solutions([turn(16), turn(10, 0)], NOW) == 2
    assert count_full_solutions([turn(9, 23)], NOW) == 0
    assert count_full_solutions([turn(16, mode=""), turn(16, mode="deep_question")], NOW) == 0
    assert count_full_solutions([turn(16, outcome="failed"), turn(16, outcome="")], NOW) == 0


def test_a_record_with_a_broken_time_is_skipped():
    assert count_full_solutions([{**turn(16), "started_at": "not a time"}], NOW) == 0
