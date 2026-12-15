"""往微信发话：整理文字、分段、守住「每条入站消息之后最多回几条」，发不出去的先存着。

微信机器人只能在收到用户一条消息之后回话（每条入站消息带一个 ``context_token``，回复要带上它，
条数有限）。所以：

* 每收到一条入站消息就换一个 ``context_token``，已回条数从 0 重新数；
* 一个回答分成几段发，段数不超过剩下的条数，超出的截掉并说明；
* 发不出去（微信拒绝、网络断了）的段落存进 ``extra.outbox``，等用户的下一条消息到了、
  有了新的 ``context_token`` 再补发；存得太久的丢掉。

状态都放在传进来的 ``state`` 字典里（网关负责落盘），这里不碰磁盘。
"""

from __future__ import annotations

from dataclasses import dataclass
import logging
import time
from typing import Any

from deeptutor.multi_user.wechat_bindings import Bot

from . import messages
from .formatting import MAX_SEGMENT_CHARS, fit_segments, split_text, to_plain_text
from .ilink import MAX_REPLIES_PER_INBOUND, ILinkClient, ILinkError, ILinkSessionExpired

logger = logging.getLogger(__name__)

#: 发不出去的段落最多存几段、最多存多久（秒）。
OUTBOX_MAX_SEGMENTS = 8
OUTBOX_MAX_AGE_S = 24 * 3600


@dataclass(frozen=True, slots=True)
class DeliveryReport:
    """一次发送的结果。"""

    #: 发出去了几条。
    sent: int = 0
    #: 没发出去、存进了发送队列的段数。
    stashed: int = 0
    #: 回答太长，超出条数的部分被截掉了。
    truncated: bool = False
    #: 没发出去、也不存（``stash=False``）而丢掉的段数。
    dropped: int = 0

    @property
    def complete(self) -> bool:
        return self.stashed == 0 and self.dropped == 0


class Outbound:
    def __init__(
        self,
        client: ILinkClient,
        bot: Bot,
        state: dict[str, Any],
        *,
        max_replies: int = MAX_REPLIES_PER_INBOUND,
        segment_chars: int = MAX_SEGMENT_CHARS,
        clock=time.time,
    ) -> None:
        self._client = client
        self._bot = bot
        self._state = state
        self._max_replies = max(1, int(max_replies))
        self._segment_chars = max(200, int(segment_chars))
        self._clock = clock
        #: 状态有变化、需要落盘。
        self.dirty = False

    # -- 上下文 ------------------------------------------------------------

    @property
    def _contexts(self) -> dict[str, Any]:
        contexts = self._state.setdefault("contexts", {})
        if not isinstance(contexts, dict):
            contexts = self._state["contexts"] = {}
        return contexts

    def note_inbound(self, user_id: str, context_token: str) -> None:
        """收到用户一条消息：记下新的 ``context_token``，已回条数归零。"""
        token = str(context_token or "").strip()
        if not user_id or not token:
            return
        self._contexts[user_id] = {"token": token, "at": self._clock(), "used": 0}
        self.dirty = True

    def has_context(self, user_id: str) -> bool:
        context = self._contexts.get(user_id)
        return isinstance(context, dict) and bool(context.get("token"))

    def context_token(self, user_id: str) -> str:
        """这个用户最近一条入站消息的 ``context_token``，没有就是空串。"""
        context = self._contexts.get(user_id)
        return str(context.get("token") or "") if isinstance(context, dict) else ""

    def replies_left(self, user_id: str) -> int:
        context = self._contexts.get(user_id)
        if not isinstance(context, dict) or not context.get("token"):
            return 0
        return max(0, self._max_replies - int(context.get("used") or 0))

    # -- 发送队列 ----------------------------------------------------------

    def _outbox(self) -> dict[str, Any] | None:
        extra = self._state.setdefault("extra", {})
        box = extra.get("outbox") if isinstance(extra, dict) else None
        if not isinstance(box, dict):
            return None
        segments = box.get("segments")
        if not isinstance(segments, list) or not segments:
            return None
        if self._clock() - float(box.get("at") or 0) > OUTBOX_MAX_AGE_S:
            extra.pop("outbox", None)
            self.dirty = True
            return None
        return box

    def pending(self, user_id: str) -> int:
        box = self._outbox()
        return len(box["segments"]) if box and box.get("user") == user_id else 0

    def _stash(self, user_id: str, segments: list[str]) -> int:
        if not segments:
            return 0
        extra = self._state.setdefault("extra", {})
        existing = self._outbox()
        kept = list(existing["segments"]) if existing and existing.get("user") == user_id else []
        merged = (kept + segments)[:OUTBOX_MAX_SEGMENTS]
        extra["outbox"] = {"user": user_id, "segments": merged, "at": self._clock()}
        self.dirty = True
        return len(segments)

    # -- 发送 --------------------------------------------------------------

    async def say(
        self, user_id: str, text: str, *, plain: bool = False, stash: bool = True
    ) -> DeliveryReport:
        """把 ``text`` 发给 ``user_id``。``plain=True`` 表示这是机器自己写的固定句子，不再做 Markdown 整理。

        发不出去的部分默认存进发送队列，等用户的下一条消息再补发；``stash=False`` 用于过了时就
        没意义的话（每周汇报、自我介绍）：发不出去就丢掉，``DeliveryReport.dropped`` 记下丢了几段。
        """
        body = text if plain else to_plain_text(text)
        if not body.strip():
            return DeliveryReport()
        room = self.replies_left(user_id)
        if room <= 0:
            # 这条入站消息的回复条数用完了（或根本没有 context_token）：留到下一条入站消息再发
            segments, truncated = fit_segments(
                body,
                max_chars=self._segment_chars,
                max_segments=OUTBOX_MAX_SEGMENTS,
                truncated_note=messages.TRUNCATED_NOTE,
            )
            if not stash:
                return DeliveryReport(dropped=len(segments), truncated=truncated)
            return DeliveryReport(stashed=self._stash(user_id, segments), truncated=truncated)
        segments, truncated = fit_segments(
            body,
            max_chars=self._segment_chars,
            max_segments=room,
            truncated_note=messages.TRUNCATED_NOTE,
        )
        return await self._send(user_id, segments, truncated, stash=stash)

    async def flush(self, user_id: str, *, share: int = 2) -> DeliveryReport:
        """用户来了新消息：把上次没发出去的段落补发（带一句说明）。没有就什么也不做。

        最多用掉剩余回复条数的 ``1/share``（默认一半），留给对这条新消息的回答；没补完的继续存着。
        """
        box = self._outbox()
        if not box or box.get("user") != user_id:
            return DeliveryReport()
        stored = [str(item) for item in box["segments"]]
        room = self.replies_left(user_id)
        allowance = max(1, room // max(1, share)) if room > 0 else 0
        if allowance == 0:
            return DeliveryReport(stashed=len(stored))
        self._state.setdefault("extra", {}).pop("outbox", None)
        self.dirty = True
        pieces = split_text(
            messages.OUTBOX_PREFIX + "\n".join(stored),
            max(100, self._segment_chars - len(messages.OUTBOX_PREFIX)),
        )
        now, later = pieces[:allowance], pieces[allowance:]
        report = await self._send(user_id, now, False)
        if later:
            report = DeliveryReport(
                sent=report.sent, stashed=report.stashed + self._stash(user_id, later)
            )
        return report

    async def _send(
        self, user_id: str, segments: list[str], truncated: bool, *, stash: bool = True
    ) -> DeliveryReport:
        context = self._contexts[user_id]
        sent = 0
        for index, segment in enumerate(segments):
            try:
                await self._client.send_text(
                    base_url=self._bot.base_url,
                    token=self._bot.token,
                    to_user_id=user_id,
                    text=segment,
                    context_token=str(context.get("token") or ""),
                )
            except ILinkSessionExpired:
                raise
            except ILinkError as exc:
                # 微信拒绝或网络不通：这一段和后面的都存起来，等用户的下一条消息
                logger.info(
                    "wechat send failed (%s); keeping %d segment(s)",
                    exc.code,
                    len(segments) - index,
                )
                if not stash:
                    return DeliveryReport(
                        sent=sent, dropped=len(segments) - index, truncated=truncated
                    )
                stashed = self._stash(user_id, segments[index:])
                return DeliveryReport(sent=sent, stashed=stashed, truncated=truncated)
            sent += 1
            context["used"] = int(context.get("used") or 0) + 1
            self.dirty = True
        return DeliveryReport(sent=sent, truncated=truncated)
