"""家长机器人：家长自己的微信，每收到一条消息怎么办。

家长没有学习账号，机器人也从不调用模型（不花学生的额度）：它只回答一件事，「孩子最近用得怎么样」，
而且只给次数、天数、时间和套餐百分比（见 ``reports``），看不到孩子问了什么，也看不到照片。

两个阶段：

* ``pending``（刚扫码）：家长第一次说话时，机器人先自我介绍、说明能看到什么，并请家长回复
  「同意」确认三件事（是家长、同意孩子在微信里用学习机器人、同意按这样的方式收到学习情况）。
  回复「同意」之前不给任何学习情况；回复「取消」就删掉这个机器人。三天没回复自动取消。
* ``active``：发任意一句话就给一份使用情况；``帮助``、``链接``、``取消连接``、``关闭周报``
  ``开启周报`` 这几个词有专门的意思。每周日晚上 8 点（北京时间）尽力推一份周报：微信只让机器人在收到消息之后
  回话，推送靠家长上一条消息留下的凭证，发不出去就算了（不补发、不重试）。

家长同意之后，机器人把这个学生现成的家长网页链接发给家长一次（站点地址在管理员的微信页填，见
``parent_link``）；家长之后发「链接」可以再要。链接里有口令，所以这条消息不进「没发出去就留着下次发」
的暂存（暂存会写盘，而口令本来就不落盘），没送到就等家长自己要。

「同意」同时是学生自己绑定机器人时要的监护人确认（见 ``binding.parent_has_agreed``），所以确认
的句子里写明了「同意孩子在微信里使用学习机器人」。

处理器一次只处理一条消息（网关保证）。不记录消息正文：日志和审计里只有机器人 id、学生 id 和结果。
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Mapping
import contextlib
from datetime import datetime, timedelta
import logging
import re
import time
from typing import Any

from deeptutor.multi_user import audit, identity
from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.wechat_bindings import Bot

from . import messages, reports
from . import parent_messages as texts
from .common import BotGone, normalize_text
from .ilink import ILinkSessionExpired, extract_text
from .messages import LOCAL_TZ
from .outbound import DeliveryReport, Outbound
from .parent_link import parent_link_url

logger = logging.getLogger(__name__)

#: 每周汇报的时刻：周日 20:00（北京时间）。话里写的「每周日晚上 8 点」在 ``parent_messages.WEEKLY_WHEN``。
WEEKLY_WEEKDAY = 6
WEEKLY_HOUR = 20
#: 过了汇报时刻这么久才赶上（网关重启、停机），这一周就不补了。
WEEKLY_GRACE_S = 24 * 3600
#: 刚连接上不到这么久：刚给过一份报告，这周的汇报不再自动发。
WEEKLY_QUIET_S = 24 * 3600

ReportBuilder = Callable[[str, float], "reports.UsageReport | None"]

# 手机上常带的标点；匹配词之前先从两头去掉。
_EDGE_PUNCTUATION = " \t\r\n。.,，!！?？~～…、:：;；\"'“”‘’「」『』()（）[]【】"

_AGREE = frozenset(
    {"同意", "我同意", "同意绑定", "同意连接", "确认", "确认同意", "我确认", "yes", "agree"}
)
_DECLINE = frozenset({"取消", "不同意", "拒绝", "不是家长", "no"})
_HELP = frozenset({"帮助", "help", "说明", "菜单", "怎么用"})
_LINK = frozenset(
    {"链接", "家长链接", "网页", "网页版", "要链接", "发链接", "发我链接", "给我链接", "link"}
)
_UNBIND = frozenset(
    {"取消连接", "取消绑定", "解除绑定", "解除连接", "解除", "解绑", "断开", "断开连接"}
)
_WEEKLY_OFF = frozenset(
    {"关闭周报", "关周报", "取消周报", "停止周报", "不要周报", "退订", "取消订阅"}
)
_WEEKLY_ON = frozenset({"开启周报", "开周报", "打开周报", "恢复周报", "订阅"})
#: 已连接之后，单独一个这样的词有两种意思（解除连接还是关周报），问清楚再动。
_BARE_CANCEL = frozenset({"不要", "停止", "停", "退出"})


def classify(text: str) -> str:
    """一句话的意思：agree | decline | help | link | unbind | weekly_off | weekly_on | cancel | other。

    只认整句话就是这个词（去掉两头的标点、空格和斜杠之后）：「我同意你说的，但是……」不算同意。
    """
    spoken = normalize_text(text).casefold()
    if spoken == "?":  # 就一个问号（全角的也一样，NFKC 之后是半角）：要帮助
        return "help"
    word = re.sub(r"\s+", "", spoken.lstrip("/").strip(_EDGE_PUNCTUATION))
    if word in _AGREE:
        return "agree"
    if word in _DECLINE:
        return "decline"
    if word in _HELP:
        return "help"
    if word in _LINK:
        return "link"
    if word in _UNBIND:
        return "unbind"
    if word in _WEEKLY_OFF:
        return "weekly_off"
    if word in _WEEKLY_ON:
        return "weekly_on"
    if word in _BARE_CANCEL:
        return "cancel"
    return "other"


def latest_weekly_moment(now: float) -> int:
    """不晚于 ``now`` 的最近一个「周日 20:00（北京时间）」，Unix 秒（整数）。"""
    local = datetime.fromtimestamp(now, LOCAL_TZ)
    since_sunday = (local.weekday() - WEEKLY_WEEKDAY) % 7
    moment = (local - timedelta(days=since_sunday)).replace(
        hour=WEEKLY_HOUR, minute=0, second=0, microsecond=0
    )
    if moment > local:
        moment -= timedelta(days=7)
    return int(moment.timestamp())


class ParentBotHandler:
    def __init__(
        self,
        *,
        bot: Bot,
        state: dict[str, Any],
        outbound: Outbound,
        clock: Callable[[], float] = time.time,
        report_builder: ReportBuilder = reports.build_report,
    ) -> None:
        self._bot = bot
        self._state = state
        self._outbound = outbound
        self._clock = clock
        self._report_builder = report_builder
        self._sent = 0

    # -- 小工具 ------------------------------------------------------------

    @property
    def _extra(self) -> dict[str, Any]:
        extra = self._state.get("extra")
        if not isinstance(extra, dict):
            extra = self._state["extra"] = {}
        return extra

    async def _say(self, user: str, text: str, *, stash: bool = True) -> DeliveryReport:
        report = await self._outbound.say(user, text, plain=True, stash=stash)
        self._sent += report.sent
        return report

    async def _audit(self, action: str, bot: Bot) -> None:
        await asyncio.to_thread(
            audit.log_system_event,
            action,
            bot.student_id,
            {"role": bot.role, "bot_id": bot.id, "by": "parent"},
        )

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
            await self._on_pending(current, user, message)
        elif current.state == store.STATE_ACTIVE:
            await self._outbound.flush(user)
            await self._on_active(current, user, message)
        else:
            raise BotGone(current.state)
        if self._sent:
            await asyncio.to_thread(store.touch, current.id, outbound=True)

    # -- 等家长同意 ----------------------------------------------------------

    async def _on_pending(self, bot: Bot, user: str, message: Mapping[str, Any]) -> None:
        if not self._extra.get("intro_at"):
            await self._introduce(bot, user)
            return
        word = classify(extract_text(message))
        if word == "agree":
            await self._agree(bot, user)
        elif word in ("decline", "unbind", "cancel"):
            await self._leave(bot, user, declined=True)
        else:
            await self._say(user, texts.REMIND_CONSENT, stash=False)

    async def _introduce(self, bot: Bot, user: str) -> None:
        """家长第一次说话（说什么都一样，包括直接发「同意」：他还没看到说明）：自我介绍并请他确认。"""
        found = await asyncio.to_thread(identity.get_user_by_id, bot.student_id)
        if found is None:
            await self._say(user, texts.STUDENT_GONE, stash=False)
            raise BotGone("account")
        has_link = await asyncio.to_thread(parent_link_url, bot.student_id) is not None
        report = await self._say(user, texts.intro(found[0], with_link=has_link), stash=False)
        if report.complete and report.sent:
            # 说明真的送到了才算数；没送到就下次再说一遍，不让「同意」落在一段没人看过的话后面
            self._extra["intro_at"] = self._clock()

    async def _agree(self, bot: Bot, user: str) -> None:
        now = self._clock()
        await asyncio.to_thread(store.update_bot, bot.id, consent_at=now)
        activated = await asyncio.to_thread(store.activate_bot, bot.id, now=now)
        if activated is None:
            raise BotGone("removed")
        self._bot = activated
        await self._audit("wechat_parent_agreed", activated)
        await self._say(user, texts.AGREED)
        await self._send_report(activated, user)
        await self._send_link(activated, user)

    async def _leave(self, bot: Bot, user: str, *, declined: bool) -> None:
        """家长不同意或要解除：先删机器人（令牌作废），再说一声。"""
        removed = await asyncio.to_thread(store.remove_bot, bot.id)
        if removed:
            await self._audit("wechat_parent_declined" if declined else "wechat_unbound", bot)
        with contextlib.suppress(
            ILinkSessionExpired
        ):  # 微信那边已经断了：不用再说，机器人本来就删了
            await self._say(user, texts.DECLINED if declined else texts.UNBOUND, stash=False)
        raise BotGone("declined" if declined else "unbound")

    # -- 已连接 ------------------------------------------------------------

    async def _on_active(self, bot: Bot, user: str, message: Mapping[str, Any]) -> None:
        text = extract_text(message)
        if not text.strip():
            kinds = {
                item.get("type")
                for item in message.get("item_list") or []
                if isinstance(item, Mapping)
            }
            if 3 in kinds:
                await self._say(user, messages.VOICE_EMPTY, stash=False)
            elif kinds & {2, 4, 5}:
                await self._say(user, texts.TEXT_ONLY, stash=False)
            return  # 空消息、微信自己的系统通知：不用回
        word = classify(text)
        if word == "help":
            await self._say(user, texts.HELP)
        elif word == "link":
            await self._send_link(bot, user, asked=True)
        elif word == "unbind":
            await self._leave(bot, user, declined=False)
        elif word == "cancel":
            await self._say(user, texts.AMBIGUOUS_CANCEL)
        elif word == "weekly_off":
            self._extra["weekly"] = False
            await self._say(user, texts.WEEKLY_OFF)
        elif word == "weekly_on":
            self._extra.pop("weekly", None)
            await self._say(user, texts.WEEKLY_ON)
        else:
            await self._send_report(bot, user)

    async def _send_report(self, bot: Bot, user: str, *, weekly: bool = False) -> DeliveryReport:
        """把孩子的使用情况发给家长。不问模型，不收费。

        家长问的时候查不到要说一声；周报是机器自己推的，查不到就不推，不用「暂时查不到」去打扰家长。
        """
        try:
            report = await asyncio.to_thread(self._report_builder, bot.student_id, self._clock())
        except Exception:
            logger.exception("wechat usage report failed (bot %s)", bot.id)
            return DeliveryReport() if weekly else await self._say(user, texts.REPORT_FAILED)
        if report is None:
            return DeliveryReport() if weekly else await self._say(user, texts.STUDENT_GONE)
        return await self._say(user, reports.render(report, weekly=weekly), stash=not weekly)

    async def _send_link(self, bot: Bot, user: str, *, asked: bool = False) -> DeliveryReport:
        """把这个学生现成的家长网页链接发给家长。

        同意之后自动发一次（没有可发的就不出声：没填站点地址、管理员关了链接都是管理员的决定，
        不拿它去打扰家长）；家长自己要的时候没有就明说。不替学生新建链接。
        口令在地址里：不进暂存、不进日志。
        """
        try:
            url = await asyncio.to_thread(parent_link_url, bot.student_id)
        except Exception:
            logger.exception("wechat parent link lookup failed (bot %s)", bot.id)
            url = None
        if url is None:
            logger.info("wechat parent link not sent, none available (bot %s)", bot.id)
            return await self._say(user, texts.LINK_UNAVAILABLE) if asked else DeliveryReport()
        found = await asyncio.to_thread(identity.get_user_by_id, bot.student_id)
        if found is None:
            return await self._say(user, texts.STUDENT_GONE) if asked else DeliveryReport()
        return await self._say(user, texts.link_message(found[0], url), stash=False)

    # -- 每周汇报 ----------------------------------------------------------

    async def tick(self) -> bool:
        """网关每收完一轮消息调用一次：到了周日 20:00 就尽力推一份周报。返回状态有没有变（要落盘）。

        每个周日 20:00 只试一次：不管发没发成都记下来，不重试、不补发。
        """
        now = self._clock()
        due = latest_weekly_moment(now)
        if self._extra.get("weekly_for") == due:
            return False
        current = await asyncio.to_thread(store.get_bot, self._bot.id)
        if current is None or current.token != self._bot.token:
            raise BotGone("removed")
        self._bot = current
        if current.state != store.STATE_ACTIVE:
            return False
        self._extra["weekly_for"] = due
        if self._extra.get("weekly") is False:
            return True
        if now - due > WEEKLY_GRACE_S or current.activated_at > due - WEEKLY_QUIET_S:
            return True
        user = current.owner_id
        if not self._outbound.has_context(user):
            logger.info("wechat weekly report skipped, no way to reach the parent (%s)", current.id)
            return True
        self._sent = 0
        delivered = await self._send_report(current, user, weekly=True)
        logger.info(
            "wechat weekly report for bot %s: sent=%d dropped=%d",
            current.id,
            delivered.sent,
            delivered.dropped,
        )
        if self._sent:
            await asyncio.to_thread(store.touch, current.id, outbound=True)
        return True


__all__ = [
    "WEEKLY_GRACE_S",
    "WEEKLY_HOUR",
    "WEEKLY_QUIET_S",
    "WEEKLY_WEEKDAY",
    "ParentBotHandler",
    "ReportBuilder",
    "classify",
    "latest_weekly_moment",
]
