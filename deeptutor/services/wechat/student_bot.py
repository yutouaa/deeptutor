"""学生机器人：学生自己的那个微信机器人，每收到一条消息怎么办。

两个阶段：

* ``pending``（刚扫码）：只认网页上显示的 4 位绑定码。输对了转为 ``active``；输错 5 次这个机器人
  就删掉（令牌作废）。别人拿到二维码截图扫了码，没有绑定码也用不了这个机器人。
* ``active``：命令（``/新对话`` ``/额度`` ``/帮助``）和问题。问题交给 ``TurnRunner`` 以学生的身份
  走一遍正常的聊天回合（套餐计量、学生规则都在回合里，这里不重复），回答整理成纯文字发回去。

处理器一次只处理一条消息（网关保证），所以这里没有并发。不记录消息正文：日志和审计里只有机器人 id、
学生 id 和结果。
"""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
import contextlib
import hashlib
import hmac
import logging
import re
import time
from typing import Any
import uuid

from deeptutor.multi_user import audit
from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.wechat_bindings import Bot

from . import messages, quota
from .common import BotGone, normalize_text
from .ilink import ILinkClient, ILinkError, extract_image_items, extract_text, message_id
from .intake import collect_images
from .outbound import DeliveryReport, Outbound
from .turns import TurnJob, TurnOutcome, TurnRunner

logger = logging.getLogger(__name__)

#: 超过这么久没说话，下一个问题另开一段对话。
SESSION_IDLE_S = 6 * 3600
#: 额度紧张的提醒，同一个学生最多这么久提醒一次。
QUOTA_NOTE_GAP_S = 12 * 3600
#: 一条消息里文字最多收多少字（再长的多半是误粘贴）。
MAX_INPUT_CHARS = 6000

_PAIR_CODE_RE = re.compile(r"[0-9]{4}")
_COMMAND_RE = re.compile(r"^/\s*([a-z一-鿿]{1,8})$")
_COMMANDS = {
    "新对话": "new",
    "新话题": "new",
    "new": "new",
    "额度": "quota",
    "quota": "quota",
    "帮助": "help",
    "help": "help",
}
#: 不带斜杠、整条消息就是这个词的，也当命令（手机上打斜杠不方便）。
_BARE_COMMANDS = frozenset({"新对话", "额度", "帮助"})


def parse_command(text: str) -> str | None:
    """``/新对话`` 之类的命令 → ``new`` | ``quota`` | ``help`` | ``unknown``；不是命令就是 None。"""
    cleaned = normalize_text(text).casefold()
    if cleaned in _BARE_COMMANDS:
        return _COMMANDS[cleaned]
    found = _COMMAND_RE.match(cleaned)
    if found is None:
        return None
    return _COMMANDS.get(found.group(1), "unknown")


def submission_id(bot_id: str, wechat_message_id: str) -> str:
    """同一条微信消息永远得到同一个提交号：重复投递和重放不会重复起回合、重复扣额度。

    没有消息 id（iLink 没给）就没法去重，给一个随机的。
    """
    mid = str(wechat_message_id or "").strip()
    if not mid:
        return f"wx-{uuid.uuid4().hex}"
    plain = f"wx-{bot_id[-12:]}-{mid}"
    if len(plain) <= 100 and re.fullmatch(r"[0-9A-Za-z_.:-]+", plain):
        return plain
    return "wx-" + hashlib.sha256(f"{bot_id}:{mid}".encode()).hexdigest()[:40]


class _Typing:
    """回答要等一会儿时，让学生的微信显示「对方正在输入」。每一步都只是尽力而为，失败了就算了。"""

    GAP_S = 6.0
    CLEAR_TIMEOUT_S = 3.0
    MAX_FAILURES = 3

    def __init__(self, client: ILinkClient, bot: Bot, user_id: str, context_token: str) -> None:
        self._client = client
        self._bot = bot
        self._user = user_id
        self._context = context_token
        self._ticket = ""
        self._task: asyncio.Task[None] | None = None

    def start(self) -> None:
        self._task = asyncio.create_task(self._run())

    async def _run(self) -> None:
        try:
            self._ticket = await self._client.get_typing_ticket(
                base_url=self._bot.base_url,
                token=self._bot.token,
                to_user_id=self._user,
                context_token=self._context,
            )
            failures = 0
            while self._ticket and failures < self.MAX_FAILURES:
                try:
                    await self._send(True)
                    failures = 0
                except ILinkError:
                    failures += 1
                await asyncio.sleep(self.GAP_S)
        except asyncio.CancelledError:
            raise
        except Exception:  # 「正在输入」不是必须的，什么错都不该影响回答
            logger.debug("typing indicator unavailable", exc_info=True)

    async def _send(self, typing: bool) -> None:
        await self._client.send_typing(
            base_url=self._bot.base_url,
            token=self._bot.token,
            to_user_id=self._user,
            typing_ticket=self._ticket,
            typing=typing,
        )

    async def stop(self, *, clear: bool) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        if clear and self._ticket:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(self._send(False), self.CLEAR_TIMEOUT_S)


class StudentBotHandler:
    def __init__(
        self,
        *,
        client: ILinkClient,
        bot: Bot,
        state: dict[str, Any],
        outbound: Outbound,
        runner: TurnRunner,
        clock=time.time,
    ) -> None:
        self._client = client
        self._bot = bot
        self._state = state
        self._outbound = outbound
        self._runner = runner
        self._clock = clock
        self._sent = 0

    # -- 小工具 ------------------------------------------------------------

    @property
    def _extra(self) -> dict[str, Any]:
        extra = self._state.get("extra")
        if not isinstance(extra, dict):
            extra = self._state["extra"] = {}
        return extra

    async def _say(self, user: str, text: str, *, plain: bool = True) -> DeliveryReport:
        report = await self._outbound.say(user, text, plain=plain)
        self._sent += report.sent
        return report

    def _fresh_session(self) -> str:
        info = self._extra.get("session")
        if not isinstance(info, dict):
            return ""
        session_id = info.get("id")
        try:
            idle = self._clock() - float(info.get("at") or 0)
        except (TypeError, ValueError):
            return ""
        return session_id if isinstance(session_id, str) and idle <= SESSION_IDLE_S else ""

    def _remember_session(self, session_id: str) -> None:
        if session_id:
            self._extra["session"] = {"id": session_id, "at": self._clock()}

    # -- 入口 --------------------------------------------------------------

    async def handle(self, message: Mapping[str, Any]) -> None:
        """处理一条（已经确认是主人发来的、没处理过的）消息。"""
        user = str(message.get("from_user_id") or "")
        current = await asyncio.to_thread(store.get_bot, self._bot.id)
        if current is None or current.token != self._bot.token:
            raise BotGone("removed")
        self._bot = current
        self._sent = 0
        await asyncio.to_thread(store.touch, current.id, inbound=True)
        if current.state == store.STATE_PENDING:
            await self._pair(current, user, message)
        elif current.state == store.STATE_ACTIVE:
            await self._outbound.flush(user)
            await self._on_active(current, user, message)
        else:
            raise BotGone(current.state)
        if self._sent:
            await asyncio.to_thread(store.touch, current.id, outbound=True)

    # -- 配对 --------------------------------------------------------------

    async def _pair(self, bot: Bot, user: str, message: Mapping[str, Any]) -> None:
        if bot.pair_expires_at and self._clock() > bot.pair_expires_at:
            await self._say(user, messages.PAIR_EXPIRED)
            raise BotGone("pair-expired")
        text = normalize_text(extract_text(message))
        if _PAIR_CODE_RE.fullmatch(text) is None:
            await self._say(user, messages.PAIR_PROMPT)
            return
        if bot.pair_code and hmac.compare_digest(text.encode(), bot.pair_code.encode()):
            activated = await asyncio.to_thread(store.activate_bot, bot.id)
            if activated is None:
                raise BotGone("removed")
            self._bot = activated
            await asyncio.to_thread(
                audit.log_system_event, "wechat_activated", bot.student_id, {"role": bot.role}
            )
            await self._say(user, messages.WELCOME)
            return
        updated = await asyncio.to_thread(store.record_pair_failure, bot.id)
        if updated is None:
            await asyncio.to_thread(
                audit.log_system_event, "wechat_pair_locked", bot.student_id, {"role": bot.role}
            )
            await self._say(user, messages.PAIR_LOCKED)
            raise BotGone("pair-locked")
        await self._say(user, messages.pair_wrong(store.MAX_PAIR_ATTEMPTS - updated.pair_attempts))

    # -- 学习 --------------------------------------------------------------

    async def _on_active(self, bot: Bot, user: str, message: Mapping[str, Any]) -> None:
        # 提问的原文一个字都不改（NFKC 会把 x² 变成 x2）；只有认命令时才做全角转半角
        text = extract_text(message).strip()[:MAX_INPUT_CHARS]
        image_items = extract_image_items(message)
        if not image_items:
            command = parse_command(text)
            if command is not None:
                await self._command(bot, user, command)
                return
        await self._ask(bot, user, message, text, image_items)

    async def _command(self, bot: Bot, user: str, command: str) -> None:
        if command == "new":
            self._extra.pop("session", None)
            await self._say(user, messages.NEW_CHAT)
        elif command == "quota":
            summary = await asyncio.to_thread(quota.current_summary, bot.student_id)
            await self._say(user, messages.quota_text(summary))
        elif command == "help":
            await self._say(user, messages.HELP)
        else:
            await self._say(user, messages.UNKNOWN_COMMAND)

    async def _ask(
        self,
        bot: Bot,
        user: str,
        message: Mapping[str, Any],
        text: str,
        image_items: list[dict[str, Any]],
    ) -> None:
        notes: list[str] = []
        images: list = []
        if image_items:
            images, skipped, failed = await collect_images(
                self._client, image_items, limit=messages.MAX_IMAGES
            )
            if skipped:
                notes.append(messages.IMAGE_LIMIT_NOTE)
            if failed and images:
                notes.append(messages.images_partly_failed(failed))
            if failed and not images and not text:
                await self._say(user, messages.IMAGE_FAILED)
                return
        if not text and not images:
            kinds = {
                item.get("type")
                for item in message.get("item_list") or []
                if isinstance(item, Mapping)
            }
            if 3 in kinds:
                await self._say(user, messages.VOICE_EMPTY)
            elif kinds & {4, 5}:
                await self._say(user, messages.UNSUPPORTED)
            return  # 空消息、微信自己的系统通知：不用回

        job = TurnJob(
            student_id=bot.student_id,
            text=text or messages.DEFAULT_IMAGE_PROMPT,
            images=tuple(images),
            submission_id=submission_id(bot.id, message_id(message)),
            session_id=self._fresh_session(),
        )
        typing = _Typing(self._client, bot, user, self._outbound.context_token(user))
        typing.start()
        try:
            outcome = await self._run_turn(job)
        finally:
            await typing.stop(clear=False)
        try:
            await self._deliver(bot, user, outcome, notes)
        finally:
            await typing.stop(clear=True)
        if outcome.status == "gone":
            raise BotGone("account")

    async def _run_turn(self, job: TurnJob) -> TurnOutcome:
        try:
            return await self._runner.run(job)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("wechat turn crashed (bot %s)", self._bot.id)
            return TurnOutcome(status="failed")

    async def _deliver(self, bot: Bot, user: str, outcome: TurnOutcome, notes: list[str]) -> None:
        self._remember_session(outcome.session_id)
        answer = outcome.text.strip()
        if outcome.status == "ok" and answer:
            reminder = await self._quota_reminder(bot)
            body = "\n\n".join(part for part in (*notes, answer, reminder) if part)
            await self._say(user, body, plain=False)
            return
        if outcome.status == "failed" and answer:
            # 回答写到一半出了错：把已经有的给学生，并说明是半截的
            body = "\n\n".join(part for part in (*notes, answer) if part)
            await self._say(user, f"{body}\n\n{messages.INTERRUPTED_NOTE}", plain=False)
            return
        await self._say(user, self._failure_text(outcome))

    @staticmethod
    def _failure_text(outcome: TurnOutcome) -> str:
        if outcome.status == "plan":
            return messages.plan_refusal(outcome.code, outcome.detail)
        if outcome.status == "refused":
            return messages.REFUSED
        if outcome.status == "timeout":
            return messages.TIMED_OUT
        if outcome.status == "gone":
            return messages.ACCOUNT_OFF
        if outcome.code == "history_budget_exceeded":
            return messages.HISTORY_FULL
        return messages.FAILED_RETRY if outcome.retryable else messages.FAILED_GENERIC

    async def _quota_reminder(self, bot: Bot) -> str:
        now = self._clock()
        if now - float(self._extra.get("quota_note_at") or 0) < QUOTA_NOTE_GAP_S:
            return ""
        summary = await asyncio.to_thread(quota.current_summary, bot.student_id)
        reminder = messages.quota_reminder(summary)
        if reminder:
            self._extra["quota_note_at"] = now
        return reminder


__all__ = [
    "MAX_INPUT_CHARS",
    "SESSION_IDLE_S",
    "StudentBotHandler",
    "parse_command",
    "submission_id",
]
