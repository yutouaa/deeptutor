"""管理员后台「服务器」页：CPU、内存、后端停顿的走势，和卡顿时的现场。只有管理员能看。"""

from __future__ import annotations

from datetime import datetime, timezone
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response

from deeptutor.api.routers.auth import require_admin
from deeptutor.services.server_load.report import (
    IncidentScene,
    RangeKey,
    ServerLoad,
    ServerMoment,
    build_incident,
    build_moment,
    build_server_load,
)

router = APIRouter(dependencies=[Depends(require_admin)])

#: 2020 年：早于任何一条记录。
_EARLIEST = 1_577_836_800.0


def _seconds(at: datetime) -> float:
    """地址里可以写任何日期；离得没边的收到能算的范围里，不然换算时会出错。"""
    seconds = (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).timestamp()
    return min(max(seconds, _EARLIEST), time.time())


@router.get("", response_model=ServerLoad)
def server_load(range: RangeKey = "day", until: datetime | None = None):
    # 一段时间的走势、发生过的卡顿和异常，以及现在的数。不给 until 就看到现在。
    return build_server_load(range, until and _seconds(until))


@router.get("/moment", response_model=ServerMoment)
def server_moment(at: datetime, seconds: float = Query(default=0, ge=0, le=86_400)):
    # 从 at 起这段时间里最吃紧的那一刻：全部的数，和当时谁在提问（没有内容）。
    return build_moment(_seconds(at), seconds)


@router.get("/incidents/{incident_id}", response_model=IncidentScene)
def server_incident(incident_id: Annotated[int, Path(ge=1, le=2**63 - 1)]):
    # 一次卡顿或异常的现场：停在哪一行、哪些请求在等、当时的数。
    found = build_incident(incident_id)
    if found is None:
        raise HTTPException(
            404,
            detail={
                "code": "incident_missing",
                "error_code": "incident_missing",
                "message": "There is no such record; it may have expired",
            },
        )
    return found


@router.get("/export", response_class=Response)
def export_server_load(range: RangeKey = "day", until: datetime | None = None):
    # 这段时间的明细和现场做成 Excel，拿去给开发排查；没有学生的名字。
    from deeptutor.services.server_load.export import build_load_workbook

    filename, content = build_load_workbook(range, until and _seconds(until))
    return Response(
        content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )
