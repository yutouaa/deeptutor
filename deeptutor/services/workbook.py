"""后台导出的 Excel 共用的写法：几张表，第一行是加粗的列名，往下滚时列名留着。"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from io import BytesIO
from typing import Any

#: 一张表：名字、每列的（列名, 宽度）、一行行的内容。
Sheet = tuple[str, Sequence[tuple[str, int]], Iterable[Iterable[Any]]]

#: Excel 一格最多放这么多个字，多了整个文件都打不开。
_MAX_CELL = 32_767


def build_workbook(sheets: Iterable[Sheet]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
    from openpyxl.styles import Font
    from openpyxl.utils import get_column_letter

    book = Workbook(write_only=True)
    for title, columns, rows in sheets:
        page = book.create_sheet(title)
        page.freeze_panes = "A2"
        for index, (_name, width) in enumerate(columns, start=1):
            page.column_dimensions[get_column_letter(index)].width = width

        def cell(value: Any, *, bold: bool = False, page: Any = page) -> Any:
            if not isinstance(value, str):
                return value
            made = WriteOnlyCell(page, value=ILLEGAL_CHARACTERS_RE.sub("", value)[:_MAX_CELL])
            # 「=」开头的文字（比如有人这样起用户名）会被当成公式执行：一律按文字写。
            made.data_type = "s"
            if bold:
                made.font = Font(bold=True)
            return made

        page.append([cell(name, bold=True) for name, _width in columns])
        for row in rows:
            page.append([cell(value) for value in row])
    output = BytesIO()
    book.save(output)
    return output.getvalue()


__all__ = ["Sheet", "build_workbook"]
