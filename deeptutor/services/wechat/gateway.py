"""网关：把绑好的微信机器人一个个接起来，收消息、交给处理器、发回答。

跑在后台领导进程里（``BackgroundLeaderSupervisor`` 的启动/停止回调），多个 worker 时只有领导的那个
收微信消息，别的 worker 不碰。网关每隔几秒「对账」一次：

* 总开关关了，或者学生账号被停用、删除：对应的机器人全部停下；
* 有新绑好的机器人：给它开一个工作协程；
* 机器人被解绑、令牌换了（重新扫码）：停掉旧的；
* 工作协程自己退出了（微信连不上、登录态失效）：隔一阵再试，间隔越来越长，最长 10 分钟。

每个机器人一个工作协程，一次只处理一条消息：模型回答要几十秒，这期间用户又发来的消息先留在微信
那边的队列里（按游标取），回答完再取。这样一个学生同时最多只有一个回合在跑。家长机器人不问模型，
只读使用情况；它多一个 ``tick``（每收完一轮消息调用一次），用来在周日晚上推周报。

日志里只有机器人 id、学生 id 和结果，没有令牌，也没有消息正文。
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Mapping
import contextlib
from dataclasses import dataclass
import logging
import time
from typing import Any, Protocol

from deeptutor.multi_user import audit
from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.student_access import STUDENT_PRESET
from deeptutor.multi_user.wechat_bindings import Bot

from . import messages
from .common import BotGone
from .ilink import (
    LONG_POLL_TIMEOUT_S,
    ILinkClient,
    ILinkError,
    ILinkSessionExpired,
    message_id,
)
from .outbound import Outbound
from .parent_bot import ParentBotHandler, ReportBuilder
from .reports import build_report
from .runtime import get_ilink_client
from .student_bot import StudentBotHandler
from .turns import TurnRunner

logger = logging.getLogger(__name__)

#: 对账的间隔。
RECONCILE_INTERVAL_S = 5.0
#: 清理超时没确认的机器人、没人认领的状态文件，最多这么久做一次。
HOUSEKEEPING_INTERVAL_S = 60.0
#: 连续几次收消息失败就先放弃，过一阵再来。
POLL_FAIL_LIMIT = 4
BACKOFF_BASE_S = 2.0
BACKOFF_MAX_S = 10.0
#: 放弃之后的冷却：30 秒起，每次翻倍，最长 10 分钟。
COOLDOWN_BASE_S = 30.0
COOLDOWN_MAX_S = 600.0
#: 一个工作协程连续跑了这么久才退出，就不算「一直在失败」，冷却从头算。
STABLE_AFTER_S = 120.0
#: 任何原因退出之后至少隔这么久才重开，免得对账循环里空转。
MIN_RESTART_GAP_S = 3.0
#: 管理员页看的「网关还在跑」记号，最多隔这么久写一次（连着的机器人数变了会马上写）。
BEAT_INTERVAL_S = 10.0
#: 退出时告诉微信「下线了」最多等多久。
FAREWELL_TIMEOUT_S = 3.0
#: 一次收消息没有消息又很快就回来（服务端没有按长轮询挂住），至少隔这么久再问，免得空转。
MIN_POLL_GAP_S = 1.0

ERROR_UNREACHABLE = "unreachable"


class Handler(Protocol):
    async def handle(self, message: Mapping[str, Any]) -> None: ...


class Ticking(Protocol):
    """有定时的事要做的处理器（家长机器人的周报）。返回状态有没有变，变了网关就落盘。"""

    async def tick(self) -> bool: ...


HandlerFactory = Callable[[ILinkClient, Bot, dict[str, Any], Outbound], Handler]


def student_is_usable(student_id: str) -> bool:
    """学生账号还在、没停用、确实是学生账号。机器人只替这样的账号说话。"""
    from deeptutor.multi_user.identity import get_user_by_id

    found = get_user_by_id(student_id)
    if found is None:
        return False
    record = found[1]
    if record.get("disabled") or str(record.get("role") or "user") == "admin":
        return False
    return str(record.get("preset") or "standard") == STUDENT_PRESET


class BotWorker:
    """一个机器人的收发循环。``run()`` 一直跑到不用再跑了，返回原因（稳定的短码）。"""

    def __init__(
        self,
        bot: Bot,
        *,
        client: ILinkClient,
        factory: HandlerFactory,
        clock: Callable[[], float] = time.time,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._bot = bot
        self._client = client
        self._factory = factory
        self._clock = clock
        self._sleep = sleep

    async def run(self) -> str:
        bot = self._bot
        state = await asyncio.to_thread(store.load_runtime_state, bot.id)
        outbound = Outbound(self._client, bot, state, clock=self._clock)
        handler = self._factory(self._client, bot, state, outbound)
        reason = "cancelled"
        await self._announce()
        try:
            reason = await self._poll_forever(state, outbound, handler)
            return reason
        finally:
            if reason != "session-expired":
                await self._farewell()

    # -- 上线下线 ----------------------------------------------------------

    async def _announce(self) -> None:
        try:
            await self._client.notify_start(base_url=self._bot.base_url, token=self._bot.token)
        except ILinkError as exc:  # 通知失败不影响收消息；登录态失效会在第一次收消息时发现
            logger.info("wechat notify_start failed for %s: %s", self._bot.id, exc.code)

    async def _farewell(self) -> None:
        with contextlib.suppress(Exception):
            await asyncio.wait_for(
                self._client.notify_stop(base_url=self._bot.base_url, token=self._bot.token),
                FAREWELL_TIMEOUT_S,
            )

    # -- 主循环 ------------------------------------------------------------

    async def _poll_forever(
        self, state: dict[str, Any], outbound: Outbound, handler: Handler
    ) -> str:
        bot = self._bot
        cursor = str(state.get("cursor") or "")
        seen: list[str] = state.setdefault("seen", [])
        seen_ids = set(seen)
        failures = 0
        poll_timeout = LONG_POLL_TIMEOUT_S
        error_flagged = bot.error == ERROR_UNREACHABLE
        tick = getattr(handler, "tick", None)
        while True:
            asked_at = time.monotonic()
            try:
                batch = await self._client.get_updates(
                    base_url=bot.base_url, token=bot.token, cursor=cursor, timeout_s=poll_timeout
                )
            except ILinkSessionExpired:
                await self._mark_expired()
                return "session-expired"
            except ILinkError as exc:
                failures += 1
                logger.info("wechat poll failed for %s: %s (%d)", bot.id, exc.code, failures)
                if failures >= POLL_FAIL_LIMIT:
                    await asyncio.to_thread(store.update_bot, bot.id, error=ERROR_UNREACHABLE)
                    return ERROR_UNREACHABLE
                await self._sleep(min(BACKOFF_MAX_S, BACKOFF_BASE_S * 2 ** (failures - 1)))
                continue
            failures = 0
            if not batch.messages and time.monotonic() - asked_at < MIN_POLL_GAP_S:
                await self._sleep(MIN_POLL_GAP_S - (time.monotonic() - asked_at))
            if error_flagged:
                error_flagged = False
                await asyncio.to_thread(store.update_bot, bot.id, error="")
            if batch.poll_timeout_s:
                poll_timeout = max(LONG_POLL_TIMEOUT_S, batch.poll_timeout_s + 5.0)
            fresh = self._accepted(batch.messages, seen_ids)
            if fresh:
                # 一批里有几条就只认最新那条的 context_token：微信可能只收最新的，
                # 回答第一条时用旧的会被拒绝；这一批的回复条数也合在一起算
                outbound.note_inbound(bot.owner_id, str(fresh[-1].get("context_token") or ""))
            try:
                for message in fresh:
                    await self._handle_one(message, state, outbound, handler, seen, seen_ids)
            except BotGone as gone:
                await self._save(state)
                return gone.reason
            except ILinkSessionExpired:
                await self._mark_expired()
                return "session-expired"
            if batch.cursor != cursor:
                cursor = batch.cursor
                state["cursor"] = cursor
                await self._save(state)
            if tick is not None:
                try:
                    if await tick():
                        await self._save(state)
                except BotGone as gone:
                    await self._save(state)
                    return gone.reason
                except ILinkSessionExpired:
                    await self._mark_expired()
                    return "session-expired"
                except asyncio.CancelledError:
                    raise
                except Exception:
                    logger.exception("wechat tick failed (bot %s)", bot.id)

    def _accepted(
        self, incoming: tuple[dict[str, Any], ...], seen_ids: set[str]
    ) -> list[dict[str, Any]]:
        """这一批里该处理的：主人发来的、不是回显、还没处理过的。"""
        fresh: list[dict[str, Any]] = []
        for message in incoming:
            if message.get("message_type") == 2:  # 机器人自己发的消息回显
                continue
            sender = str(message.get("from_user_id") or "")
            if not sender or sender != self._bot.owner_id:
                # 只有扫码绑定的那个人能和这个机器人说话；别人的消息不理，也不回
                logger.info("wechat message from someone else ignored (bot %s)", self._bot.id)
                continue
            mid = message_id(message)
            if mid and mid in seen_ids:
                continue
            fresh.append(message)
        return fresh

    async def _handle_one(
        self,
        message: Mapping[str, Any],
        state: dict[str, Any],
        outbound: Outbound,
        handler: Handler,
        seen: list[str],
        seen_ids: set[str],
    ) -> None:
        mid = message_id(message)
        if mid and mid in seen_ids:  # 同一批里 id 重复
            return
        try:
            await handler.handle(message)
        except (BotGone, ILinkSessionExpired, asyncio.CancelledError):
            raise
        except Exception:
            logger.exception("wechat message handling failed (bot %s)", self._bot.id)
            with contextlib.suppress(Exception):
                await outbound.say(self._bot.owner_id, messages.FAILED_GENERIC, plain=True)
        if mid:
            seen.append(mid)
            seen_ids.add(mid)
            overflow = len(seen) - store.SEEN_LIMIT
            if overflow > 0:
                seen_ids.difference_update(seen[:overflow])
                del seen[:overflow]
        await self._save(state)

    async def _save(self, state: dict[str, Any]) -> None:
        try:
            await asyncio.to_thread(store.save_runtime_state, self._bot.id, state)
        except Exception:
            logger.warning("wechat state not saved for %s", self._bot.id, exc_info=True)

    async def _mark_expired(self) -> None:
        bot = self._bot
        await asyncio.to_thread(store.mark_needs_rescan, bot.id, "session-expired")
        await asyncio.to_thread(
            audit.log_system_event,
            "wechat_session_expired",
            bot.student_id,
            {"role": bot.role, "bot_id": bot.id},
        )


@dataclass(slots=True)
class _Running:
    bot: Bot
    task: asyncio.Task[str]
    started_at: float


class WechatGateway:
    def __init__(
        self,
        runner: TurnRunner,
        *,
        client_getter: Callable[[], ILinkClient] = get_ilink_client,
        interval_s: float = RECONCILE_INTERVAL_S,
        clock: Callable[[], float] = time.time,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        worker_sleep: Callable[[float], Awaitable[None]] | None = None,
        factories: Mapping[str, HandlerFactory] | None = None,
        report_builder: ReportBuilder = build_report,
    ) -> None:
        self._runner = runner
        self._report_builder = report_builder
        self._client_getter = client_getter
        self._interval_s = interval_s
        self._clock = clock
        self._sleep = sleep
        self._worker_sleep = worker_sleep or sleep
        self._factories: dict[str, HandlerFactory] = dict(
            factories if factories is not None else self._default_factories()
        )
        self._workers: dict[str, _Running] = {}
        self._gave_up: dict[str, int] = {}
        self._not_before: dict[str, float] = {}
        self._task: asyncio.Task[None] | None = None
        self._last_housekeeping = 0.0
        self._last_beat = (0.0, -1)
        self._pass_failures = 0

    def _default_factories(self) -> dict[str, HandlerFactory]:
        def student(
            client: ILinkClient, bot: Bot, state: dict[str, Any], outbound: Outbound
        ) -> Handler:
            return StudentBotHandler(
                client=client,
                bot=bot,
                state=state,
                outbound=outbound,
                runner=self._runner,
                clock=self._clock,
            )

        def parent(
            client: ILinkClient, bot: Bot, state: dict[str, Any], outbound: Outbound
        ) -> Handler:
            return ParentBotHandler(
                bot=bot,
                state=state,
                outbound=outbound,
                clock=self._clock,
                report_builder=self._report_builder,
            )

        return {store.ROLE_STUDENT: student, store.ROLE_PARENT: parent}

    # -- 启停（给 BackgroundLeaderSupervisor 的回调用，不抛错、马上返回）--------

    async def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        self._task = asyncio.create_task(self._run(), name="wechat-gateway")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        running = list(self._workers.values())
        self._workers.clear()
        for item in running:
            await self._cancel(item)

    @property
    def running_bot_ids(self) -> frozenset[str]:
        return frozenset(bot_id for bot_id, item in self._workers.items() if not item.task.done())

    async def _run(self) -> None:
        while True:
            try:
                await self.reconcile_once()
                self._pass_failures = 0
            except asyncio.CancelledError:
                raise
            except Exception:
                self._pass_failures += 1
                # 持续出错（比如记录文件坏了）时不要每 5 秒刷一屏
                if self._pass_failures == 1 or self._pass_failures % 60 == 0:
                    logger.exception("wechat gateway pass failed (%d)", self._pass_failures)
            await self._sleep(self._interval_s)

    # -- 对账 --------------------------------------------------------------

    async def reconcile_once(self) -> None:
        enabled = await asyncio.to_thread(store.is_enabled)
        wanted = await self._wanted_bots() if enabled else {}
        now = self._clock()

        for bot_id, item in list(self._workers.items()):
            if item.task.done():
                self._harvest(bot_id, item, now)
                del self._workers[bot_id]
                continue
            want = wanted.get(bot_id)
            if want is None or want.token != item.bot.token:
                del self._workers[bot_id]
                await self._cancel(item)

        for bot_id, bot in wanted.items():
            if bot_id in self._workers or self._not_before.get(bot_id, 0.0) > now:
                continue
            self._workers[bot_id] = self._spawn(bot, now)

        for bot_id in [b for b in self._not_before if b not in wanted]:
            self._not_before.pop(bot_id, None)
            self._gave_up.pop(bot_id, None)

        if enabled and now - self._last_housekeeping >= HOUSEKEEPING_INTERVAL_S:
            self._last_housekeeping = now
            await asyncio.to_thread(store.prune_expired)
            await asyncio.to_thread(store.prune_orphan_state)

        if enabled:
            running = len(self.running_bot_ids)
            beat_at, beat_running = self._last_beat
            if now - beat_at >= BEAT_INTERVAL_S or running != beat_running:
                self._last_beat = (now, running)
                await asyncio.to_thread(store.record_gateway_beat, running, now=now)

    async def _wanted_bots(self) -> dict[str, Bot]:
        bots = await asyncio.to_thread(store.list_bots)
        live = [
            bot
            for bot in bots
            if bot.role in self._factories
            and bot.state in (store.STATE_PENDING, store.STATE_ACTIVE)
        ]
        usable = {
            student_id: await asyncio.to_thread(student_is_usable, student_id)
            for student_id in {bot.student_id for bot in live}
        }
        return {bot.id: bot for bot in live if usable.get(bot.student_id)}

    def _spawn(self, bot: Bot, now: float) -> _Running:
        worker = BotWorker(
            bot,
            client=self._client_getter(),
            factory=self._factories[bot.role],
            clock=self._clock,
            sleep=self._worker_sleep,
        )
        task = asyncio.create_task(worker.run(), name=f"wechat-bot-{bot.id[-8:]}")
        return _Running(bot=bot, task=task, started_at=now)

    def _harvest(self, bot_id: str, item: _Running, now: float) -> None:
        """一个工作协程自己结束了：记下原因，决定多久以后再开。"""
        try:
            reason = item.task.result()
        except asyncio.CancelledError:
            reason = "cancelled"
        except Exception:
            logger.exception("wechat worker %s crashed", bot_id)
            reason = "crashed"
        logger.info("wechat worker %s ended: %s", bot_id, reason)
        gap = MIN_RESTART_GAP_S
        if reason in (ERROR_UNREACHABLE, "crashed"):
            streak = self._gave_up.get(bot_id, 0) if now - item.started_at < STABLE_AFTER_S else 0
            self._gave_up[bot_id] = streak + 1
            gap = min(COOLDOWN_MAX_S, COOLDOWN_BASE_S * 2**streak)
        else:
            self._gave_up.pop(bot_id, None)
        self._not_before[bot_id] = now + gap

    @staticmethod
    async def _cancel(item: _Running) -> None:
        item.task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await item.task


__all__ = [
    "BotWorker",
    "Handler",
    "HandlerFactory",
    "Ticking",
    "WechatGateway",
    "student_is_usable",
]
