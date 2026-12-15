"""微信机器人的绑定流程：申请二维码、轮询扫码结果、建记录、解绑。

接口层只管把请求交给这里；谁能绑、绑几个、监护人确认、绑定码，规则都在这一个文件里，
这样网页和以后别的入口走的是同一套。函数抛 ``BindingRefused``（带稳定的短码）表示
不成立，抛 ``ILinkError`` 表示微信那边出了问题。
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import io
import logging
import time

from deeptutor.multi_user import audit, identity
from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.student_access import STUDENT_PRESET

from .ilink import ILINK_BASE_URL, ILinkClient, ILinkError
from .runtime import get_ilink_client

logger = logging.getLogger(__name__)

#: 一个学生一小时内最多申请几次二维码，防止反复刷微信的接口。
BEGIN_LIMIT = 12
BEGIN_WINDOW_S = 3600
#: 网页每次轮询最多挂多久（秒），比微信自己的长轮询短，免得被反向代理掐断。
POLL_TIMEOUT_S = 20.0
#: 这些错误是网络上的小毛病，二维码还有效，让网页继续轮询。
TRANSIENT_CODES = frozenset({"network-error", "timeout", "http-error", "invalid-response"})

_begin_times: dict[str, deque[float]] = {}


class BindingRefused(Exception):
    """绑定不成立。``code`` 稳定，界面按它给出说法。"""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True, slots=True)
class BeginResult:
    session_id: str
    role: str
    qr_url: str
    #: 服务器画好的二维码（内联 SVG）；没装 qrcode 库时是空串，页面改显示链接。
    qr_svg: str
    expires_at: str
    #: 学生机器人的绑定码，只在这里给一次（之后在 ``me`` 里还能看到，直到绑定完成）。
    pair_code: str


@dataclass(frozen=True, slots=True)
class PollResult:
    #: waiting | scanned | need_verifycode | connected | expired | blocked | already_bound | gone | failed
    status: str
    error: str = ""
    bot: dict | None = None


def render_qr_svg(payload: str) -> str:
    """二维码画成内联 SVG；画不出来（没装 qrcode）就返回空串，页面显示链接。"""
    if not payload:
        return ""
    try:
        import qrcode
        import qrcode.image.svg

        image = qrcode.make(
            payload, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2
        )
        buffer = io.BytesIO()
        image.save(buffer)
        return buffer.getvalue().decode("utf-8")
    except Exception:
        logger.debug("qrcode unavailable; the page will show the link instead", exc_info=True)
        return ""


def _student_record(student_id: str) -> dict:
    found = identity.get_user_by_id(student_id)
    if (
        found is None
        or found[1].get("disabled")
        or str(found[1].get("preset") or "") != STUDENT_PRESET
    ):
        raise BindingRefused("not_student")
    return found[1]


def _throttle(student_id: str, now: float) -> None:
    window = _begin_times.setdefault(student_id, deque())
    while window and now - window[0] > BEGIN_WINDOW_S:
        window.popleft()
    if len(window) >= BEGIN_LIMIT:
        raise BindingRefused("too_many")
    window.append(now)


def reset_throttle() -> None:
    """测试用。"""
    _begin_times.clear()


def parent_has_agreed(bots: list[store.Bot]) -> bool:
    """这个学生名下有没有已经回复过「同意」的家长机器人。"""
    return any(
        b.role == store.ROLE_PARENT and b.state == store.STATE_ACTIVE and b.consent_at for b in bots
    )


def overview(student_id: str) -> dict:
    """给学生账号页：总开关、各机器人的状态、绑学生机器人要不要监护人确认。"""
    enabled = store.is_enabled()
    bots = store.list_bots(student_id=student_id)
    return {
        "enabled": enabled,
        "bots": [b.public(include_pair_code=True) for b in bots],
        "max_parent_bots": store.MAX_PARENT_BOTS,
        "guardian_confirmation_needed": not parent_has_agreed(bots),
    }


async def begin(
    student_id: str,
    role: str,
    *,
    label: str = "",
    replace_bot_id: str = "",
    guardian_confirmed: bool = False,
    client: ILinkClient | None = None,
    now: float | None = None,
) -> BeginResult:
    """申请一个二维码。检查都在向微信要码之前做完，免得学生看到一个注定失败的码。"""
    moment = time.time() if now is None else now
    if not store.is_enabled():
        raise BindingRefused("disabled")
    if role not in store.ROLES:
        raise BindingRefused("bad_role")
    _student_record(student_id)

    bots = store.list_bots(student_id=student_id, now=moment)
    replaced = next((b for b in bots if b.id == replace_bot_id and b.role == role), None)
    if replace_bot_id:
        if replaced is None:
            raise BindingRefused("unknown_replace")
    else:
        taken = [b for b in bots if b.role == role]
        if (role == store.ROLE_STUDENT and taken) or (
            role == store.ROLE_PARENT and len(taken) >= store.MAX_PARENT_BOTS
        ):
            raise BindingRefused("slot_taken")

    guardian_via = ""
    if role == store.ROLE_STUDENT:
        if guardian_confirmed:
            guardian_via = "web"
        elif replaced is not None and replaced.guardian_via:
            guardian_via = replaced.guardian_via  # 重新扫自己的机器人：第一次已经确认过
        elif parent_has_agreed(bots):
            guardian_via = "parent"
        else:
            raise BindingRefused("guardian_required")

    _throttle(student_id, moment)
    ilink = client or get_ilink_client()
    # 被换掉的机器人和已失效的令牌不随请求发出：否则微信会把同一个微信号认作「已连接」。
    live_tokens = [
        b.token
        for b in bots
        if b.token and b.id != replace_bot_id and b.state != store.STATE_NEEDS_RESCAN
    ]
    qr = await ilink.begin_login(local_tokens=live_tokens)
    session = store.create_session(
        student_id=student_id,
        role=role,
        qrcode=qr.qrcode,
        qr_url=qr.qr_url,
        base_url=ILINK_BASE_URL,
        label=label,
        replace_bot_id=replace_bot_id,
        guardian_via=guardian_via,
        now=moment,
    )
    audit.log_admin_action("wechat_bind_started", student_id, {"role": role})
    return BeginResult(
        session_id=session.id,
        role=role,
        qr_url=session.qr_url,
        qr_svg=render_qr_svg(session.qr_url),
        expires_at=store.iso(session.expires_at) or "",
        pair_code=session.pair_code,
    )


async def poll(
    student_id: str,
    session_id: str,
    *,
    client: ILinkClient | None = None,
    now: float | None = None,
) -> PollResult:
    """问微信一次扫码走到哪了；扫成功就建机器人记录。"""
    moment = time.time() if now is None else now
    session = store.get_session(session_id, student_id)
    if session is None:
        return PollResult("gone")
    if moment > session.expires_at:
        store.delete_session(session.id)
        return PollResult("expired")
    if not store.is_enabled():
        store.delete_session(session.id)
        return PollResult("failed", "disabled")

    ilink = client or get_ilink_client()
    try:
        result = await ilink.poll_login(
            session.qrcode,
            base_url=session.base_url,
            verify_code=session.verify_code,
            timeout_s=POLL_TIMEOUT_S,
        )
    except ILinkError as exc:
        if exc.code in TRANSIENT_CODES:
            return PollResult(session.status)
        store.delete_session(session.id)
        return PollResult("failed", exc.code)
    if session.verify_code:
        store.update_session(session.id, verify_code="")  # 验证码只用一次

    if result.status in {"waiting", "scanned", "need_verifycode"}:
        store.update_session(
            session.id,
            status=result.status,
            base_url=result.poll_base_url or session.base_url,
        )
        return PollResult(result.status)
    if result.status == "expired":
        store.delete_session(session.id)
        return PollResult("expired")
    if result.status == "verify_code_blocked":
        store.delete_session(session.id)
        return PollResult("blocked")
    if result.status == "already_bound":
        store.delete_session(session.id)
        return PollResult("already_bound")

    # confirmed
    try:
        bot = store.create_bot(
            student_id=student_id,
            role=session.role,
            token=result.bot_token,
            ilink_bot_id=result.bot_id,
            owner_id=result.owner_id,
            base_url=result.base_url or session.base_url,
            label=session.label,
            guardian_via=session.guardian_via,
            pair_code=session.pair_code,
            replace_bot_id=session.replace_bot_id,
            now=moment,
        )
    except store.BindingError as exc:
        store.delete_session(session.id)
        return PollResult("failed", exc.code)
    store.delete_session(session.id)
    audit.log_admin_action("wechat_bound", student_id, {"role": bot.role, "bot_id": bot.id})
    return PollResult("connected", bot=bot.public(include_pair_code=True))


def submit_verify_code(student_id: str, session_id: str, code: str) -> bool:
    """网页上填了微信里显示的验证码：存起来，下一次轮询带上。"""
    cleaned = "".join(ch for ch in str(code) if ch.isalnum())[:12]
    session = store.get_session(session_id, student_id)
    if session is None or not cleaned:
        return False
    return store.update_session(session.id, verify_code=cleaned) is not None


def cancel(student_id: str, session_id: str) -> bool:
    session = store.get_session(session_id, student_id)
    return session is not None and store.delete_session(session.id)


async def unbind(
    bot_id: str,
    *,
    student_id: str | None = None,
    reason: str = "student",
    client: ILinkClient | None = None,
) -> bool:
    """解绑一个机器人。``student_id`` 给了就只能解自己名下的（学生自己操作）；管理员不传。"""
    bot = store.get_bot(bot_id)
    if bot is None or (student_id is not None and bot.student_id != student_id):
        return False
    if bot.token and bot.state != store.STATE_NEEDS_RESCAN:
        try:  # 尽力告诉微信这个机器人下线了；失败不影响解绑
            await (client or get_ilink_client()).notify_stop(base_url=bot.base_url, token=bot.token)
        except Exception:
            logger.debug("notify_stop failed while unbinding", exc_info=True)
    removed = store.remove_bot(bot_id)
    if removed:
        audit.log_admin_action(
            "wechat_unbound", bot.student_id, {"role": bot.role, "bot_id": bot.id, "by": reason}
        )
    return removed


def public_status(poll_result: PollResult) -> dict:
    """接口返回给网页的样子。"""
    body: dict = {"status": poll_result.status}
    if poll_result.error:
        body["error"] = poll_result.error
    if poll_result.bot is not None:
        body["bot"] = poll_result.bot
    return body
