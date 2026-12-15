"""学生的年级：1 到 12 的整数（小学一年级 = 1，初一 = 7，高一 = 10，高三 = 12）。

只有 ``student`` 账号有年级。它由管理员建号时填、事后改，学生也能在自己的账号页改；
进到辅导提示里（``learner_profile`` 那一块运行时信息），让讲解的方法和例子贴合他这个阶段。
存成整数而不是文字：标签以后改叫法不影响记录，也方便按学段比较。
"""

from __future__ import annotations

from typing import Any

from .learner_profile import prompt_block

GRADE_MIN = 1
GRADE_MAX = 12

#: 年级的中文叫法。小学写全，初中高中用大家平时的说法。
GRADE_LABELS: dict[int, str] = {
    1: "小学一年级",
    2: "小学二年级",
    3: "小学三年级",
    4: "小学四年级",
    5: "小学五年级",
    6: "小学六年级",
    7: "初一",
    8: "初二",
    9: "初三",
    10: "高一",
    11: "高二",
    12: "高三",
}


def normalize_grade(value: Any) -> int | None:
    """``None``（没填）或 1 到 12 的整数；别的一律 ``ValueError``。

    布尔值不算整数，字符串不转换：前端发的是数字，发别的就是请求写错了。
    """
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("grade must be an integer from 1 to 12")
    if not GRADE_MIN <= value <= GRADE_MAX:
        raise ValueError("grade must be an integer from 1 to 12")
    return value


def stored_grade(value: Any) -> int | None:
    """读用户记录里的年级：不合法的当没填，坏数据不挡住别的功能。"""
    try:
        return normalize_grade(value)
    except ValueError:
        return None


def grade_label(grade: int | None) -> str:
    return GRADE_LABELS.get(grade, "") if grade is not None else ""


def grade_prompt(grade: Any) -> str:
    """给辅导提示的一块「学习者资料」：只有年级，没填就是空串。"""
    label = grade_label(stored_grade(grade))
    if not label:
        return ""
    return prompt_block({"grade_level": label})


def account_profile_prompt(record: dict[str, Any]) -> str:
    """一个账号该带进回合的「学习者资料」块：学习者账号是整张资料，学生只有年级，别的账号没有。"""
    preset = str(record.get("preset") or "standard")
    if preset == "learner":
        return prompt_block(record.get("learner_profile"))
    if preset == "student":
        return grade_prompt(record.get("grade"))
    return ""


__all__ = [
    "GRADE_LABELS",
    "account_profile_prompt",
    "GRADE_MAX",
    "GRADE_MIN",
    "grade_label",
    "grade_prompt",
    "normalize_grade",
    "stored_grade",
]
