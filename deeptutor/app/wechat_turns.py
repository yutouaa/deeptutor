"""微信机器人用的回合执行器：以学生的身份起一个正常的聊天回合，等它结束，把回答取回来。

网关（``deeptutor/services/wechat``）属于 ``services`` 层，不能导入 ``app``，所以只认
``TurnRunner`` 这个接口；这里是应用层的实现，由 ``api/main.py`` 在启动网关时接进去。

走的就是网页聊天的那条路（``TurnApplicationService.start_turn``）：学生规则（不给工具、只许图片
附件）、套餐计量、会话存储都在回合里，这里一条都不重复。和网页的区别只有三点：

* 身份是从账号记录重建出来的（微信消息没有登录态），而且只认「学生」账号：别的账号即使名下有
  机器人也不会被替说话，因为非学生账号没有学生规则；
* ``client_submission_id`` 由微信消息 id 决定：重复投递、重启后重放不会重复起回合、重复扣额度；
* 等回合结束就取回答，最多等 ``TURN_TIMEOUT_S`` 秒，超时把回合停掉；
* 学生没有模型选择器（套餐指定模型，网页悄悄用它），而服务端要求非管理员的回合必须带一个明确的
  ``llm_selection``；微信这边没有页面替学生选，所以由 ``choose_student_model`` 选，规则和网页一致。
"""

from __future__ import annotations

import asyncio
import base64
from collections.abc import Callable
import contextlib
from dataclasses import dataclass
import logging
from typing import TYPE_CHECKING, Any

from deeptutor.core.stream import StreamEvent, StreamEventType
from deeptutor.multi_user.models import CurrentUser
from deeptutor.multi_user.paths import user_context
from deeptutor.services.session._turn_runtime_shared import (
    _assemble_persisted_answer,
    _should_capture_assistant_content,
)
from deeptutor.services.session.protocol import ActiveTurnConflict, NoLlmAccess
from deeptutor.services.wechat.turns import TurnJob, TurnOutcome
from deeptutor.services.workspace.context import workspace_context

if TYPE_CHECKING:
    from .container import ApplicationContainer

logger = logging.getLogger(__name__)

#: 一个问题最多等多久（秒）；超过就把回合停掉，告诉学生换个问法。
TURN_TIMEOUT_S = 300.0
#: 回复语言：微信入口只给国内学生用。
REPLY_LANGUAGE = "zh"
#: 回答（DONE）之后，回合还要收尾、释放这段对话的租约；最多等这么久（秒）。
RELEASE_WAIT_S = 3.0
RELEASE_POLL_S = 0.02
#: 把停在提问卡片上的回合收掉，最多等多久（秒）。
CANCEL_WAIT_S = 5.0
#: 模型提了问题却没有带出问题文字时，对学生说的话（不能让学生干等）。
ASK_FALLBACK = "我还需要你说得更具体一点。请把题目或想问的内容再发一次。"


def student_actor(student_id: str) -> CurrentUser | None:
    """从账号记录重建学生身份；账号不在、停用了、不是学生就是 None。"""
    from deeptutor.multi_user.identity import get_user_by_id
    from deeptutor.multi_user.paths import scope_for_user
    from deeptutor.multi_user.student_access import STUDENT_PRESET

    found = get_user_by_id(student_id)
    if found is None:
        return None
    username, record = found
    if record.get("disabled") or str(record.get("role") or "user") == "admin":
        return None
    if str(record.get("preset") or "standard") != STUDENT_PRESET:
        return None
    return CurrentUser(
        id=student_id,
        username=username,
        role="user",
        scope=scope_for_user(student_id, is_admin=False),
    )


def _ask_text(event: dict[str, Any]) -> str:
    """模型的提问整理成微信里读得顺的文字：每个问题带上它的选项（网页上是可以点的选项）。"""
    payload = (event.get("metadata") or {}).get("ask_user")
    questions = [
        q
        for q in (payload.get("questions") if isinstance(payload, dict) else None) or []
        if isinstance(q, dict) and str(q.get("prompt") or "").strip()
    ]
    if not questions:
        return str(event.get("content") or "").strip()
    lines: list[str] = []
    intro = str(payload.get("intro") or "").strip()
    if intro:
        lines += [intro, ""]
    for index, question in enumerate(questions, 1):
        number = f"{index}. " if len(questions) > 1 else ""
        multi = "（可以多选）" if question.get("multi_select") else ""
        lines.append(f"{number}{str(question['prompt']).strip()}{multi}")
        for option in question.get("options") or []:
            label = str(option.get("label") or "").strip() if isinstance(option, dict) else ""
            if label:
                lines.append(f"· {label}")
    return "\n".join(lines)


@dataclass(frozen=True, slots=True)
class ModelChoice:
    """这一轮用哪个模型。选不出来时 ``selection`` 是 None，``code`` 说明为什么。

    管理员的回合不需要明确的选择（服务端用管理员默认配置）：两者都空。
    """

    selection: dict[str, str] | None = None
    code: str = ""


def _pair(value: Any) -> tuple[str, str] | None:
    """``{"profile_id", "model_id"}`` → 一对字符串；不是这个形状就是 None。"""
    if not isinstance(value, dict):
        return None
    profile_id = str(value.get("profile_id") or "").strip()
    model_id = str(value.get("model_id") or "").strip()
    return (profile_id, model_id) if profile_id and model_id else None


def _why_no_model(student_id: str) -> str:
    """学生套餐里一个能用的模型都没有：是没开套餐、到期了，还是套餐里没模型。"""
    from deeptutor.services.plans.store import get_plan_store

    try:
        status = str(get_plan_store().snapshot(student_id).get("status") or "")
    except Exception:
        status = ""
    return {"none": "plan_missing", "expired": "plan_expired"}.get(status, "no_model")


def choose_student_model(student_id: str, stored: Any, *, needs_vision: bool) -> ModelChoice:
    """替学生选这一轮用的模型，规则和网页学生外壳的 ``pickStudentModel`` 一致。

    顺序：这段对话上次用的（还在套餐里就继续用）→ 管理员设的默认 → 套餐里的第一个。
    带了图片就只在能看图的模型里选；套餐里没有能看图的，就直接告诉学生（``no_vision``），
    不拿一张看不懂的图去白花额度。套餐里一个模型都没有，``code`` 说明原因。

    读套餐和模型目录要用学生的身份，所以必须在 ``user_context`` 里调用。
    """
    from deeptutor.multi_user.context import get_current_user
    from deeptutor.multi_user.model_access import allowed_llm_options

    if get_current_user().is_admin:
        return ModelChoice()
    shown = allowed_llm_options()
    options = [item for item in shown.get("options") or [] if _pair(item)]
    if not options:
        return ModelChoice(code=_why_no_model(student_id))
    if needs_vision:
        options = [item for item in options if item.get("supports_vision")]
        if not options:
            return ModelChoice(code="no_vision")
    by_pair = {_pair(item): item for item in options}
    chosen = (
        by_pair.get(_pair(stored))
        or by_pair.get(_pair(shown.get("active")))
        or next((item for item in options if item.get("is_active_default")), None)
        or options[0]
    )
    return ModelChoice(
        selection={"profile_id": str(chosen["profile_id"]), "model_id": str(chosen["model_id"])}
    )


class ApplicationTurnRunner:
    """``deeptutor.services.wechat.turns.TurnRunner`` 的应用层实现。"""

    def __init__(
        self,
        container: ApplicationContainer,
        *,
        timeout_s: float = TURN_TIMEOUT_S,
        resolve_actor: Callable[[str], CurrentUser | None] = student_actor,
    ) -> None:
        self._container = container
        self._timeout_s = timeout_s
        self._resolve_actor = resolve_actor

    async def run(self, job: TurnJob) -> TurnOutcome:
        actor = await asyncio.to_thread(self._resolve_actor, job.student_id)
        if actor is None:
            return TurnOutcome(status="gone")
        with user_context(actor), workspace_context(""):
            return await self._run_as_student(job)

    # -- 内部 --------------------------------------------------------------

    async def _run_as_student(self, job: TurnJob) -> TurnOutcome:
        from deeptutor.services.plans.access import PlanAccessError

        turns = self._container.turns
        store = self._container.store_provider.get()
        session_id = job.session_id or None
        stored_model: Any = None
        if session_id is not None:
            session = await store.get_session(session_id)
            if session is None:
                session_id = None  # 学生在网页上把那段对话删了：另开一段
            else:
                stored_model = (session.get("preferences") or {}).get("llm_selection")
        # 读套餐、读模型目录是同步的小查询；放进线程里跑，线程会带着学生的身份上下文
        choice = await asyncio.to_thread(
            choose_student_model, job.student_id, stored_model, needs_vision=bool(job.images)
        )
        if choice.code:
            return TurnOutcome(status="plan", code=choice.code, session_id=session_id or "")
        payload: dict[str, Any] = {
            "content": job.text,
            "client_submission_id": job.submission_id,
            "capability": "chat",
            "session_id": session_id,
            "language": REPLY_LANGUAGE,
            "attachments": [
                {
                    "type": "image",
                    "filename": image.filename,
                    "mime_type": image.mime,
                    "base64": base64.b64encode(image.data).decode("ascii"),
                }
                for image in job.images
            ],
        }
        if choice.selection:
            payload["llm_selection"] = choice.selection
        turn_id = ""
        known_session = session_id or ""
        try:
            async with asyncio.timeout(self._timeout_s):
                session, turn = await turns.start_turn(payload)
                turn_id = str(turn.get("id") or "")
                known_session = str(session.get("id") or known_session)
                return await self._follow(turns, turn_id, known_session)
        except TimeoutError:
            if turn_id:
                with contextlib.suppress(Exception):
                    await turns.cancel_turn(turn_id)
            return TurnOutcome(status="timeout", session_id=known_session)
        except PlanAccessError as exc:
            return TurnOutcome(
                status="plan", code=exc.code, detail=str(exc), session_id=known_session
            )
        except NoLlmAccess:
            return TurnOutcome(status="plan", code="no_model", session_id=known_session)
        except PermissionError:
            return TurnOutcome(status="refused", session_id=known_session)
        except ActiveTurnConflict:
            # 同一段对话在网页上还有回合没结束：稍后再发就好
            return TurnOutcome(status="failed", retryable=True, session_id=known_session)

    async def _follow(self, turns: Any, turn_id: str, session_id: str) -> TurnOutcome:
        """跟着一个回合的事件流走到 ``done``，取回答。"""
        segments: list[tuple[str | None, str]] = []
        error: dict[str, Any] | None = None
        done: dict[str, Any] | None = None
        asked = ""
        async for event in turns.subscribe_turn(turn_id):
            kind = str(event.get("type") or "")
            if kind == StreamEventType.WAIT_FOR_INPUT.value:
                # 模型用 ask_user 向学生提问：网页弹出卡片，回合停在那里等回答。微信没有卡片，
                # 不能让学生干等到超时：问题就是这一轮的回答，回合停掉，学生的下一条消息接着聊。
                asked = _ask_text(event) or ASK_FALLBACK
                break
            elif kind == StreamEventType.CONTENT.value:
                wire = StreamEvent(
                    type=StreamEventType.CONTENT,
                    content=str(event.get("content") or ""),
                    metadata=dict(event.get("metadata") or {}),
                )
                if _should_capture_assistant_content(wire):
                    segments.append((wire.metadata.get("call_id"), wire.content))
            elif kind == StreamEventType.ERROR.value:
                error = event
            elif kind == StreamEventType.DONE.value:
                done = event
                break

        if asked:
            return await self._question_as_answer(turns, turn_id, session_id, segments, asked)
        await self._wait_for_release(turns, turn_id)
        answer = _assemble_persisted_answer(segments).strip()
        done_meta = dict((done or {}).get("metadata") or {})
        error_meta = dict((error or {}).get("metadata") or {})
        status = str(done_meta.get("status") or "completed") if done is not None else "failed"
        if status == "completed" and answer:
            return TurnOutcome(status="ok", text=answer, session_id=session_id)

        plan_code = str(error_meta.get("plan_error_code") or "")
        if plan_code:
            return TurnOutcome(
                status="plan",
                code=plan_code,
                detail=str((error or {}).get("content") or ""),
                session_id=session_id,
            )
        code = str(error_meta.get("error_code") or done_meta.get("error_code") or "")
        retryable = bool(error_meta.get("retryable", done_meta.get("retryable", False)))
        if status == "cancelled":
            retryable = True
        return TurnOutcome(
            status="failed",
            text=answer if status != "completed" else "",
            session_id=session_id,
            code=code,
            retryable=retryable,
        )

    @staticmethod
    async def _question_as_answer(
        turns: Any,
        turn_id: str,
        session_id: str,
        segments: list[tuple[str | None, str]],
        asked: str,
    ) -> TurnOutcome:
        """模型提了问题、回合停着等回答：把停着的回合收掉，问题连同它之前写的话当作回答。"""
        with contextlib.suppress(Exception):
            await turns.cancel_turn_and_wait(turn_id, timeout_seconds=CANCEL_WAIT_S)
        lead = _assemble_persisted_answer(segments).strip()
        text = "\n\n".join(part for part in (lead, asked) if part)
        return TurnOutcome(status="ok", text=text, session_id=session_id)

    @staticmethod
    async def _wait_for_release(turns: Any, turn_id: str) -> None:
        """等回合真正收尾（释放这段对话的租约）再返回。

        回答的 DONE 先发出，回合随后才收尾。学生连发两条消息时，第二条会紧接着在同一段对话里起回合；
        租约还没放掉就会撞上「这段对话还有回合」，白白等上好几秒甚至失败。等放掉了再返回，
        同一段对话的下一个回合就一定进得去。等不到也只等 ``RELEASE_WAIT_S``，不拖住回答。
        """
        coordinator = getattr(turns, "coordinator", None)
        if coordinator is None or not turn_id:
            return
        loop = asyncio.get_running_loop()
        deadline = loop.time() + RELEASE_WAIT_S
        while loop.time() < deadline:
            try:
                if await coordinator.get_lease(turn_id) is None:
                    return
            except Exception:
                return
            await asyncio.sleep(RELEASE_POLL_S)


__all__ = [
    "ApplicationTurnRunner",
    "ModelChoice",
    "REPLY_LANGUAGE",
    "TURN_TIMEOUT_S",
    "choose_student_model",
    "student_actor",
]
