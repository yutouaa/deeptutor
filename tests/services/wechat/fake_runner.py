"""假的回合执行器：网关和学生机器人的测试用它代替真的聊天回合。"""

from __future__ import annotations

import asyncio

from deeptutor.services.wechat.turns import TurnJob, TurnOutcome


class FakeRunner:
    """记下收到的每个 ``TurnJob``，按脚本回答；没有脚本就给一个固定的好答案。"""

    def __init__(self, answer: str = "答案是 **4**。", session_id: str = "sess-1") -> None:
        self.jobs: list[TurnJob] = []
        #: 先进先出：``TurnOutcome`` 原样返回，异常对象抛出。
        self.script: list[TurnOutcome | BaseException] = []
        self.default = TurnOutcome(status="ok", text=answer, session_id=session_id)
        #: 设了它，``run`` 会等到它被 set 才返回（模拟回答很慢）。
        self.gate: asyncio.Event | None = None
        self.started = asyncio.Event()

    async def run(self, job: TurnJob) -> TurnOutcome:
        self.jobs.append(job)
        self.started.set()
        if self.gate is not None:
            await self.gate.wait()
        if self.script:
            item = self.script.pop(0)
            if isinstance(item, BaseException):
                raise item
            return item
        return self.default
