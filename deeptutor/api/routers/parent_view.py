"""家长查看页的接口：凭链接里的口令（不用登录）读孩子的使用情况。

口令对不上、被撤销、被新链接替换、学生被删或停用，一律答同一个 404，不说是哪一种。
答案里只有次数、天数、时间、做题的对错数和额度百分比（``services/parent_view.py``），没有聊天内容和照片。
响应不缓存、不带来源页地址、不让搜索引擎收录。

口令有 128 位认证码，猜不出来，所以这里不另做失败限次；每次请求先验认证码，对不上就不会碰账本。
管理员生成、查看、撤销链接的接口在 ``auth.py``（``/api/auth/users/{username}/parent-link``）。
"""

from __future__ import annotations

import logging

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from deeptutor.multi_user import parent_links
from deeptutor.services.parent_view import build_parent_view

logger = logging.getLogger(__name__)

router = APIRouter()

_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
}


class ParentPeriod(BaseModel):
    days: int
    questions: int


class ParentDay(BaseModel):
    """一天（北京时间的日历日，``YYYY-MM-DD``）的提问次数。"""

    date: str
    questions: int


class ParentStudy(BaseModel):
    """最近 ``days`` 天的做题情况：只有题数和次数，没有题目和作答。"""

    days: int
    answered: int
    first_try: int
    full_solutions: int


class ParentQuota(BaseModel):
    """额度摘要：只有百分比和日期，没有点数。"""

    state: str
    plan_name: str | None = None
    total_percent: int | None = None
    week_percent: int | None = None
    expires_at: str | None = None
    reset_at: str | None = None


class ParentViewResponse(BaseModel):
    student_name: str
    grade: int | None = None
    generated_at: str
    week: ParentPeriod
    recent: ParentPeriod
    last_asked_at: str | None = None
    daily: list[ParentDay]
    study: ParentStudy | None = None
    quota: ParentQuota | None = None


def _not_found() -> JSONResponse:
    return JSONResponse(status_code=404, content={"detail": "Not found"}, headers=_HEADERS)


@router.get("/{token}", response_model=ParentViewResponse)
async def read_parent_view(token: str):
    student_id = parent_links.resolve_token(token)
    if student_id is None:
        return _not_found()
    try:
        view = build_parent_view(student_id)
    except Exception:
        # 账本暂时打不开：对家长说「暂时看不了」，不把内部错误带出去。
        logger.exception("Could not build the parent view of %s", student_id)
        return JSONResponse(
            status_code=503, content={"detail": "Temporarily unavailable"}, headers=_HEADERS
        )
    if view is None:
        return _not_found()
    return JSONResponse(content=ParentViewResponse(**view).model_dump(), headers=_HEADERS)
