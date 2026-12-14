"""微信机器人和学生聊天回合之间的接口：这里只定义形状，真正起回合的实现在 ``deeptutor/app/wechat_turns.py``。

机器人这一层属于 ``services``，不能反过来导入 ``app``（分层规则），所以网关只认这里的
``TurnRunner``，由 ``api/main.py`` 把应用层的实现接进来。测试用一个假的实现。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol


@dataclass(frozen=True, slots=True)
class TurnImage:
    """一张准备好发给模型的图片（已经缩小、转成常见格式）。"""

    data: bytes = field(repr=False)
    mime: str
    filename: str


@dataclass(frozen=True, slots=True)
class TurnJob:
    student_id: str
    text: str
    images: tuple[TurnImage, ...] = ()
    #: 同一条微信消息永远是同一个值：重复投递、网关重启后重放都不会重复起回合或重复扣额度。
    submission_id: str = ""
    #: 接着哪一段对话；空就开一段新的。
    session_id: str = ""


@dataclass(frozen=True, slots=True)
class TurnOutcome:
    #: ok 有回答；plan 套餐不让答（额度、没开套餐、到期）；refused 学生规则不让答；
    #: failed 没出结果；timeout 想太久被停掉；gone 账号已经停用或删除。
    status: str
    text: str = ""
    session_id: str = ""
    #: ``plan_error_code`` 或 ``error_code``，给机器选话用，学生看不到。
    code: str = ""
    #: 服务端已经写好学生能看的话（如 ``image_limit``），原样给学生。
    detail: str = ""
    retryable: bool = False


class TurnRunner(Protocol):
    async def run(self, job: TurnJob) -> TurnOutcome: ...
