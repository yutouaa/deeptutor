"""「数据总览」导出的 Excel：每天、每位学生、模型和中转站，以及每一次调用。

数和页面上是同一份（``services/admin_data.py``），只有次数、用量和钱，没有提问和回答的内容。
算不出的写「未知」，不写 0。表格给国内的管理员看，固定用中文。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from decimal import Decimal
from io import BytesIO
from typing import Any

from deeptutor.multi_user.student_grades import GRADE_LABELS
from deeptutor.services.admin_data import (
    CallNumbers,
    DataOverview,
    local_time,
    overview_with_calls,
    real_cost,
    with_names,
)
from deeptutor.services.plans.points import POINT_SCALE

UNKNOWN = "未知"

#: 每一次调用最多列出多少行；再多的话表格要生成很久，手机上也打不开。截掉时「说明」里会写明。
MAX_CALL_ROWS = 20_000

_STATUS = {
    "reserved": "进行中",
    "dispatching": "进行中",
    "pending_reconciliation": "待核对",
    "settled": "已结算",
    "released": "没有扣点",
}
_MODES = {"chat": "问答", "deep_solve": "解题", "deep_question": "出题"}
_CALL_COLUMNS = (
    "调用次数",
    "输入 Token",
    "其中命中缓存",
    "输出 Token",
    "没读到用量的次数",
    "费用（元）",
    "费用未知的次数",
)


def _money(value: Decimal | str | None) -> Any:
    return UNKNOWN if value is None else float(value)


def _points(units: int | str) -> float:
    return float(Decimal(int(units)) / POINT_SCALE)


def _known(value: int | None) -> Any:
    return UNKNOWN if value is None else value


def _usage(numbers: CallNumbers) -> list[Any]:
    return [
        numbers.calls,
        _known(numbers.input_tokens),
        _known(numbers.cached_tokens),
        _known(numbers.output_tokens),
        numbers.tokens_unknown,
        _money(numbers.cost_cny),
        numbers.cost_unknown,
    ]


def _when(value: str | None) -> str:
    moment = local_time(value)
    return "" if moment is None else moment.strftime("%Y-%m-%d %H:%M:%S")


def _notes(report: DataOverview, calls: int) -> Iterable[tuple[str, Any]]:
    yield "时间段", f"{report.start_date} 至 {report.end_date}（北京时间，含今天）"
    yield "导出时间", _when(report.generated_at)
    yield "学生总数", report.students
    yield "其中已停用", report.disabled
    yield "新增学生", report.total.new_students
    yield "活跃学生", report.total.active_students
    yield "提问次数", report.total.questions
    for count in report.modes:
        yield f"　{_MODES[count.mode]}", count.questions
    yield "费用（元）", _money(report.total.cost_cny)
    yield "", ""
    yield "费用", "按调用时套餐里的价格折算，不是中转站的账单；算不出的写「未知」，没有加进合计。"
    yield "待核对", "手工处理过的，点数按处理结果记；真实花费没人知道，费用仍写「未知」。"
    yield "调用次数", "包括起标题、出建议这类系统自己发的调用，所以比提问次数多。"
    yield "范围", "管理员自己的使用不在里面；表里没有提问和回答的内容。"
    if calls > MAX_CALL_ROWS:
        yield "每次调用", f"这段时间共 {calls} 次，表里只列最近 {MAX_CALL_ROWS} 次。"


def _call_row(call: Mapping[str, Any], names: Mapping[str, str]) -> list[Any]:
    known = call["output_tokens"] is not None
    return [
        _when(call["created_at"]),
        names.get(call["account_id"], "已删除的账号"),
        call["model_name"],
        call["relay_name"],
        "换家放弃" if call["waived"] else _STATUS.get(call["status"], call["status"]),
        call["input_tokens"] if known else "",
        call["cached_tokens"] if known else "",
        call["output_tokens"] if known else "",
        _points(call["consumed_units"]),
        "" if call["status"] in {"reserved", "dispatching"} else _money(real_cost(call)),
    ]


def build_data_workbook(days: int, now: float | None = None) -> tuple[str, bytes]:
    """``(文件名, 内容)``。"""
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
    from openpyxl.styles import Font
    from openpyxl.utils import get_column_letter

    report, calls = overview_with_calls(days, now)
    listed = with_names(reversed(calls[-MAX_CALL_ROWS:]))
    names = {row.account_id: row.username for row in report.rows}
    book = Workbook(write_only=True)

    def sheet(
        title: str, columns: Iterable[str], rows: Iterable[Iterable[Any]], widths: Iterable[int]
    ) -> None:
        page = book.create_sheet(title)
        page.freeze_panes = "A2"
        for index, width in enumerate(widths, start=1):
            page.column_dimensions[get_column_letter(index)].width = width

        def cell(value: Any, *, bold: bool = False) -> Any:
            if not isinstance(value, str):
                return value
            made = WriteOnlyCell(page, value=ILLEGAL_CHARACTERS_RE.sub("", value))
            # 「=」开头的文字（比如有人这样起用户名）会被当成公式执行：一律按文字写。
            made.data_type = "s"
            if bold:
                made.font = Font(bold=True)
            return made

        page.append([cell(column, bold=True) for column in columns])
        for row in rows:
            page.append([cell(value) for value in row])

    sheet("说明", ("项目", "内容"), _notes(report, len(calls)), (16, 90))
    sheet(
        "每天",
        ("日期", "新增学生", "活跃学生", "提问次数", "没答成", *_CALL_COLUMNS),
        (
            [day.date, day.new_students, day.active_students, day.questions, day.failed]
            + _usage(day)
            for day in report.daily
        ),
        (12, *[12] * 11),
    )
    students = [
        [
            row.username,
            GRADE_LABELS.get(row.grade or 0, ""),
            "已停用" if row.disabled else "正常",
            _when(row.created_at),
            _when(row.last_asked_at) or "还没提过问",
            row.active_days,
            row.questions,
            row.failed,
            *_usage(row),
            _points(row.consumed_units),
        ]
        for row in report.rows
    ]
    if report.removed is not None:
        gone = report.removed
        students.append(
            ["已删除的账号", "", "已删除", "", "", "", gone.questions, gone.failed]
            + [*_usage(gone), _points(gone.consumed_units)]
        )
    sheet(
        "学生",
        ("用户名", "年级", "状态", "注册时间", "最近提问", "提问天数", "提问次数", "没答成")
        + (*_CALL_COLUMNS, "扣掉的点数"),
        students,
        (20, 12, 10, 20, 20, *[12] * 11),
    )
    sheet(
        "模型和中转站",
        ("分类", "名称", *_CALL_COLUMNS),
        (
            [kind, share.label, *_usage(share)]
            for kind, shares in (("模型", report.models), ("中转站", report.relays))
            for share in shares
        ),
        (10, 28, *[12] * 7),
    )
    sheet(
        "每次调用",
        ("时间", "学生", "模型", "中转站", "状态", "输入 Token", "其中命中缓存", "输出 Token")
        + ("扣掉的点数", "费用（元）"),
        (_call_row(call, names) for call in listed),
        (20, 20, 24, 20, 10, *[12] * 5),
    )
    output = BytesIO()
    book.save(output)
    return f"deeptutor-{report.start_date}-{report.end_date}.xlsx", output.getvalue()


__all__ = ["MAX_CALL_ROWS", "build_data_workbook"]
