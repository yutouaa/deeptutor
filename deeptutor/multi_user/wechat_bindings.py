"""微信机器人的绑定记录：谁的机器人、绑在谁的微信上、现在是什么状态。

放在 ``data/system/wechat/``（沙箱从不挂载 ``data/system``，备份会带上它，所以文件权限是 0600）：

- ``bots.json``：总开关和所有机器人的记录，含 iLink 令牌；
- ``sessions.json``：还没扫完的二维码登录；
- ``state/<bot_id>.json``：网关自己维护的运行状态（轮询游标、回复用的 context_token、去重表）。

一个学生账号最多 1 个学生机器人和 2 个家长机器人；一个微信最多绑一个机器人（谁扫的码，谁就是
这个机器人的主人，只有主人说的话机器人才会理）。记录读不出来时抛 ``BindingStorageError``，
不会悄悄当成「没有记录」。

这里只管记录，不碰网络：扫码、轮询和发消息在 ``deeptutor.services.wechat``。
"""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import secrets
import sys
import threading
import time
from typing import Any, Literal
from urllib.parse import urlsplit

from deeptutor.services.file_io import atomic_write_text

from . import paths

ROLE_STUDENT = "student"
ROLE_PARENT = "parent"
ROLES = (ROLE_STUDENT, ROLE_PARENT)

#: 已扫码但还没完成确认：学生机器人等绑定码，家长机器人等家长回复「同意」。
STATE_PENDING = "pending"
STATE_ACTIVE = "active"
#: 微信那边的登录态失效（-14），需要本人重新扫码。
STATE_NEEDS_RESCAN = "needs_rescan"
STATES = (STATE_PENDING, STATE_ACTIVE, STATE_NEEDS_RESCAN)

MAX_PARENT_BOTS = 2
#: 扫码后多久之内必须完成确认，过了就当没绑（秒）。
PENDING_TTL_S = {ROLE_STUDENT: 10 * 60, ROLE_PARENT: 3 * 24 * 3600}
#: 一次二维码登录最多留多久（秒）；微信自己的二维码也有有效期，以先到者为准。
SESSION_TTL_S = 5 * 60
#: 绑定码最多输错几次，超了这个机器人作废。
MAX_PAIR_ATTEMPTS = 5
MAX_LABEL_CHARS = 12
#: ``last_inbound_at`` / ``last_outbound_at`` 至少隔多久才写一次盘（秒）。
ACTIVITY_WRITE_INTERVAL_S = 60
SEEN_LIMIT = 500

_BOT_ID_RE = re.compile(r"wb_[0-9a-f]{32}")
_SESSION_ID_RE = re.compile(r"ws_[0-9a-f]{32}")
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")

BindingErrorCode = Literal[
    "disabled",
    "slot_taken",
    "owner_in_use",
    "unknown_replace",
    "unknown_session",
    "bad_role",
    "bad_public_url",
]


class BindingStorageError(RuntimeError):
    """已有的记录读不出来（文件坏了），不能当成没有。"""


class BindingError(Exception):
    """绑定不成立。``code`` 是稳定的短码，接口按它给出对应的说法。"""

    def __init__(self, code: BindingErrorCode, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


def _now() -> float:
    return time.time()


def iso(timestamp: float | None) -> str | None:
    """秒数 → ISO 8601（UTC）；没有就是 None。"""
    if not timestamp:
        return None
    return datetime.fromtimestamp(float(timestamp), tz=timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# 文件和锁
# ---------------------------------------------------------------------------

_THREAD_LOCKS: dict[Path, threading.Lock] = {}
_THREAD_LOCKS_GUARD = threading.Lock()


def wechat_root() -> Path:
    """每次现算，测试里改了 ``paths.SYSTEM_ROOT`` 也能跟上。"""
    return Path(paths.SYSTEM_ROOT) / "wechat"


def _bots_file() -> Path:
    return wechat_root() / "bots.json"


def _sessions_file() -> Path:
    return wechat_root() / "sessions.json"


def _state_dir() -> Path:
    return wechat_root() / "state"


def _ensure_root() -> None:
    root = wechat_root()
    root.mkdir(parents=True, exist_ok=True)
    try:
        root.chmod(0o700)
    except OSError:  # Windows 或只读挂载：文件本身仍是 0600
        pass


@contextmanager
def _write_lock():
    """串行化同一台机器上所有进程对这几份记录的修改。"""
    _ensure_root()
    lock_path = wechat_root() / ".bindings.lock"
    with _THREAD_LOCKS_GUARD:
        thread_lock = _THREAD_LOCKS.setdefault(lock_path, threading.Lock())
    with thread_lock, lock_path.open("a+b") as handle:
        handle.seek(0, 2)
        if handle.tell() == 0:
            handle.write(b"\0")
            handle.flush()
        handle.seek(0)
        if sys.platform == "win32":  # pragma: no cover - 只在 Windows 上走
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            handle.seek(0)
            if sys.platform == "win32":  # pragma: no cover
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def _read_json(path: Path, default: dict[str, Any]) -> dict[str, Any]:
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return default
    except (OSError, UnicodeDecodeError) as exc:
        raise BindingStorageError(f"cannot read {path.name}") from exc
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise BindingStorageError(f"{path.name} is not valid JSON") from exc
    if not isinstance(data, dict):
        raise BindingStorageError(f"{path.name} has an unexpected shape")
    return data


def _write_json(path: Path, data: dict[str, Any]) -> None:
    _ensure_root()
    atomic_write_text(path, json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True))
    try:
        path.chmod(0o600)
    except OSError:
        pass


def _load_bots() -> dict[str, Any]:
    data = _read_json(_bots_file(), {})
    bots = data.get("bots")
    return {
        "version": 1,
        "enabled": bool(data.get("enabled", False)),
        "public_url": data["public_url"] if isinstance(data.get("public_url"), str) else "",
        "bots": bots if isinstance(bots, dict) else {},
    }


def _load_sessions() -> dict[str, Any]:
    data = _read_json(_sessions_file(), {})
    sessions = data.get("sessions")
    return {"version": 1, "sessions": sessions if isinstance(sessions, dict) else {}}


# ---------------------------------------------------------------------------
# 机器人记录
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Bot:
    """一个机器人。令牌在 ``token`` 里，``public()`` 从不带它。"""

    id: str
    student_id: str
    role: str
    state: str
    label: str = ""
    token: str = field(default="", repr=False)
    ilink_bot_id: str = field(default="", repr=False)
    owner_id: str = field(default="", repr=False)
    base_url: str = ""
    created_at: float = 0.0
    activated_at: float = 0.0
    consent_at: float = 0.0
    guardian_at: float = 0.0
    guardian_via: str = ""
    last_inbound_at: float = 0.0
    last_outbound_at: float = 0.0
    error: str = ""
    tier: int = 1
    pair_code: str = field(default="", repr=False)
    pair_expires_at: float = 0.0
    pair_attempts: int = 0

    @classmethod
    def from_record(cls, record: dict[str, Any]) -> Bot:
        def num(key: str) -> float:
            value = record.get(key)
            return (
                float(value)
                if isinstance(value, int | float) and not isinstance(value, bool)
                else 0.0
            )

        def text(key: str) -> str:
            value = record.get(key)
            return value if isinstance(value, str) else ""

        return cls(
            id=text("id"),
            student_id=text("student_id"),
            role=text("role"),
            state=text("state"),
            label=text("label"),
            token=text("token"),
            ilink_bot_id=text("ilink_bot_id"),
            owner_id=text("owner_id"),
            base_url=text("base_url"),
            created_at=num("created_at"),
            activated_at=num("activated_at"),
            consent_at=num("consent_at"),
            guardian_at=num("guardian_at"),
            guardian_via=text("guardian_via"),
            last_inbound_at=num("last_inbound_at"),
            last_outbound_at=num("last_outbound_at"),
            error=text("error"),
            tier=int(num("tier")) or 1,
            pair_code=text("pair_code"),
            pair_expires_at=num("pair_expires_at"),
            pair_attempts=int(num("pair_attempts")),
        )

    def public(self, *, include_pair_code: bool = False) -> dict[str, Any]:
        """给网页的视图：没有令牌，也没有微信号。"""
        view: dict[str, Any] = {
            "id": self.id,
            "role": self.role,
            "label": self.label,
            "state": self.state,
            "bound_at": iso(self.created_at),
            "activated_at": iso(self.activated_at),
            "last_active_at": iso(max(self.last_inbound_at, self.last_outbound_at)),
            "consent_at": iso(self.consent_at),
            "error": self.error,
            "tier": self.tier,
        }
        if include_pair_code and self.state == STATE_PENDING and self.pair_code:
            view["pair_code"] = self.pair_code
            view["pair_expires_at"] = iso(self.pair_expires_at)
        return view


def clean_label(value: Any) -> str:
    """家长称呼（如「妈妈」）：去掉控制字符和首尾空白，最多 12 个字。"""
    text = _CONTROL_CHARS.sub("", str(value or "")).strip()
    return text[:MAX_LABEL_CHARS]


def pending_expired(bot: Bot, now: float | None = None) -> bool:
    if bot.state != STATE_PENDING:
        return False
    moment = _now() if now is None else now
    return moment - bot.created_at > PENDING_TTL_S.get(bot.role, PENDING_TTL_S[ROLE_STUDENT])


def is_enabled() -> bool:
    """管理员的总开关，默认关。"""
    return bool(_load_bots()["enabled"])


def set_enabled(enabled: bool) -> None:
    with _write_lock():
        data = _load_bots()
        data["enabled"] = bool(enabled)
        _write_json(_bots_file(), data)


#: 站点地址也能由部署环境给（和视频学习的回调用同一个名字）；管理员页里填的优先。
PUBLIC_URL_ENV = "DEEPTUTOR_PUBLIC_URL"
MAX_PUBLIC_URL_CHARS = 200


def normalize_public_url(value: str) -> str:
    """站点地址只认 ``http(s)://主机[:端口]``：不带路径、参数和账号密码，末尾的斜杠去掉。

    空串表示「不填」。不合格抛 ``BindingError("bad_public_url")``：这个地址会被拼进发给家长的
    链接里，所以写错了宁可拒绝，也不要悄悄发出一个打不开（或者指向别处）的链接。
    """
    text = str(value or "").strip().rstrip("/")
    if not text:
        return ""
    if len(text) > MAX_PUBLIC_URL_CHARS or _CONTROL_CHARS.search(text) or " " in text:
        raise BindingError("bad_public_url")
    try:
        parts = urlsplit(text)
        port = parts.port
    except ValueError:
        raise BindingError("bad_public_url") from None
    if (
        parts.scheme not in ("http", "https")
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or parts.path
        or parts.query
        or parts.fragment
    ):
        raise BindingError("bad_public_url")
    host = parts.hostname.lower()
    if ":" in host:
        host = f"[{host}]"
    return f"{parts.scheme}://{host}" + (f":{port}" if port else "")


def get_public_url() -> str:
    """管理员在微信页填的站点地址（没填就是空串）。"""
    try:
        return normalize_public_url(_load_bots()["public_url"])
    except BindingError:
        return ""


def set_public_url(value: str) -> str:
    """保存站点地址（空串清掉）；返回存下的规范写法。"""
    normalized = normalize_public_url(value)
    with _write_lock():
        data = _load_bots()
        data["public_url"] = normalized
        _write_json(_bots_file(), data)
    return normalized


def effective_public_url() -> tuple[str, str]:
    """（地址，来源）：来源是 ``setting``（管理员填的）、``env``（部署环境给的）或空串（都没有）。"""
    stored = get_public_url()
    if stored:
        return stored, "setting"
    try:
        configured = normalize_public_url(os.environ.get(PUBLIC_URL_ENV, ""))
    except BindingError:
        configured = ""
    return (configured, "env") if configured else ("", "")


def list_bots(*, student_id: str | None = None, now: float | None = None) -> list[Bot]:
    """所有机器人（或某个学生的），按创建时间排；已经超时没确认的不算。"""
    moment = _now() if now is None else now
    found: list[Bot] = []
    for record in _load_bots()["bots"].values():
        if not isinstance(record, dict):
            continue
        bot = Bot.from_record(record)
        if not _BOT_ID_RE.fullmatch(bot.id) or bot.role not in ROLES:
            continue
        if student_id is not None and bot.student_id != student_id:
            continue
        if pending_expired(bot, moment):
            continue
        found.append(bot)
    return sorted(found, key=lambda b: (b.created_at, b.id))


def get_bot(bot_id: str) -> Bot | None:
    if not _BOT_ID_RE.fullmatch(str(bot_id or "")):
        return None
    record = _load_bots()["bots"].get(bot_id)
    if not isinstance(record, dict):
        return None
    bot = Bot.from_record(record)
    return None if pending_expired(bot) else bot


def _new_bot_id() -> str:
    return f"wb_{secrets.token_hex(16)}"


def _new_session_id() -> str:
    return f"ws_{secrets.token_hex(16)}"


def new_pair_code() -> str:
    """学生机器人的绑定码：4 位数字，十分钟内有效，最多输错 5 次。"""
    return f"{secrets.randbelow(10_000):04d}"


def create_bot(
    *,
    student_id: str,
    role: str,
    token: str,
    ilink_bot_id: str,
    owner_id: str,
    base_url: str,
    label: str = "",
    guardian_via: str = "",
    pair_code: str = "",
    replace_bot_id: str = "",
    now: float | None = None,
) -> Bot:
    """扫码成功后建一条记录，状态是 ``pending``。

    不成立时抛 ``BindingError``：总开关没开、这个学生的名额满了、这个微信已经绑过别的机器人。
    ``replace_bot_id`` 是同一个学生同一角色下要换掉的旧机器人（比如登录态失效后重新扫码）。
    """
    if role not in ROLES:
        raise BindingError("bad_role")
    moment = _now() if now is None else now
    with _write_lock():
        data = _load_bots()
        if not data["enabled"]:
            raise BindingError("disabled")
        bots = {
            bid: Bot.from_record(rec) for bid, rec in data["bots"].items() if isinstance(rec, dict)
        }
        if replace_bot_id:
            old = bots.get(replace_bot_id)
            if old is None or old.student_id != student_id or old.role != role:
                raise BindingError("unknown_replace")
        mine = [
            b
            for b in bots.values()
            if b.student_id == student_id
            and b.role == role
            and b.id != replace_bot_id
            and not pending_expired(b, moment)
        ]
        if (role == ROLE_STUDENT and mine) or (
            role == ROLE_PARENT and len(mine) >= MAX_PARENT_BOTS
        ):
            raise BindingError("slot_taken")
        if any(
            b.owner_id == owner_id and b.id != replace_bot_id and not pending_expired(b, moment)
            for b in bots.values()
        ):
            raise BindingError("owner_in_use")

        bot_id = _new_bot_id()
        record: dict[str, Any] = {
            "id": bot_id,
            "student_id": student_id,
            "role": role,
            "state": STATE_PENDING,
            "label": clean_label(label) if role == ROLE_PARENT else "",
            "token": token,
            "ilink_bot_id": ilink_bot_id,
            "owner_id": owner_id,
            "base_url": base_url,
            "created_at": moment,
            "tier": 1,
        }
        if guardian_via:
            record["guardian_via"] = guardian_via
            record["guardian_at"] = moment
        if role == ROLE_STUDENT:
            record["pair_code"] = pair_code or new_pair_code()
            record["pair_expires_at"] = moment + PENDING_TTL_S[ROLE_STUDENT]
            record["pair_attempts"] = 0
        if replace_bot_id:
            data["bots"].pop(replace_bot_id, None)
        data["bots"][bot_id] = record
        _write_json(_bots_file(), data)
    if replace_bot_id:
        delete_runtime_state(replace_bot_id)
    return Bot.from_record(record)


def update_bot(bot_id: str, **changes: Any) -> Bot | None:
    """改一条记录里的几个字段；记录已经不在了就返回 None。只收已知字段。"""
    allowed = {
        "state",
        "label",
        "activated_at",
        "consent_at",
        "guardian_at",
        "guardian_via",
        "last_inbound_at",
        "last_outbound_at",
        "error",
        "tier",
        "pair_code",
        "pair_expires_at",
        "pair_attempts",
        "base_url",
    }
    unknown = set(changes) - allowed
    if unknown:
        raise ValueError(f"unknown bot fields: {sorted(unknown)}")
    with _write_lock():
        data = _load_bots()
        record = data["bots"].get(bot_id)
        if not isinstance(record, dict):
            return None
        record.update(changes)
        if "state" in changes and record["state"] not in STATES:
            raise ValueError(f"unknown state: {record['state']}")
        _write_json(_bots_file(), data)
        return Bot.from_record(record)


def activate_bot(bot_id: str, *, now: float | None = None) -> Bot | None:
    """确认完成（学生输对绑定码，或家长回复同意）：转为 ``active``。"""
    moment = _now() if now is None else now
    return update_bot(
        bot_id,
        state=STATE_ACTIVE,
        activated_at=moment,
        error="",
        pair_code="",
        pair_expires_at=0,
        pair_attempts=0,
    )


def mark_needs_rescan(bot_id: str, error: str = "session-expired") -> Bot | None:
    return update_bot(bot_id, state=STATE_NEEDS_RESCAN, error=error)


def record_pair_failure(bot_id: str) -> Bot | None:
    """绑定码输错一次；超过上限就把这个机器人删掉（令牌作废），返回 None。"""
    result: Bot | None = None
    removed = False
    with _write_lock():
        data = _load_bots()
        record = data["bots"].get(bot_id)
        if not isinstance(record, dict):
            return None
        attempts = int(record.get("pair_attempts") or 0) + 1
        if attempts >= MAX_PAIR_ATTEMPTS:
            data["bots"].pop(bot_id, None)
            removed = True
        else:
            record["pair_attempts"] = attempts
            result = Bot.from_record(record)
        _write_json(_bots_file(), data)
    if removed:
        delete_runtime_state(bot_id)
    return result


def touch(
    bot_id: str, *, inbound: bool = False, outbound: bool = False, now: float | None = None
) -> None:
    """记一笔最近一次收/发消息的时间，写盘最多一分钟一次。"""
    moment = _now() if now is None else now
    bot = get_bot(bot_id)
    if bot is None:
        return
    changes: dict[str, Any] = {}
    if inbound and moment - bot.last_inbound_at >= ACTIVITY_WRITE_INTERVAL_S:
        changes["last_inbound_at"] = moment
    if outbound and moment - bot.last_outbound_at >= ACTIVITY_WRITE_INTERVAL_S:
        changes["last_outbound_at"] = moment
    if changes:
        update_bot(bot_id, **changes)


def remove_bot(bot_id: str) -> bool:
    """删掉一个机器人（令牌随之删除）。返回是否真的删了东西。"""
    with _write_lock():
        data = _load_bots()
        existed = data["bots"].pop(bot_id, None) is not None
        if existed:
            _write_json(_bots_file(), data)
    delete_runtime_state(bot_id)
    return existed


def prune_expired(now: float | None = None) -> list[str]:
    """删掉扫了码却一直没确认的机器人，返回被删的 id（网关定期调用）。"""
    moment = _now() if now is None else now
    with _write_lock():
        data = _load_bots()
        doomed = [
            bid
            for bid, rec in data["bots"].items()
            if isinstance(rec, dict) and pending_expired(Bot.from_record(rec), moment)
        ]
        for bid in doomed:
            data["bots"].pop(bid, None)
        if doomed:
            _write_json(_bots_file(), data)
    for bid in doomed:
        delete_runtime_state(bid)
    return doomed


def remove_student(student_id: str) -> int:
    """删掉一个学生名下所有机器人和没扫完的登录，返回删了几个机器人。账号被删时用。"""
    with _write_lock():
        data = _load_bots()
        doomed = [
            bid
            for bid, rec in data["bots"].items()
            if isinstance(rec, dict) and rec.get("student_id") == student_id
        ]
        for bid in doomed:
            data["bots"].pop(bid, None)
        if doomed:
            _write_json(_bots_file(), data)
        sessions = _load_sessions()
        stale = [
            sid
            for sid, rec in sessions["sessions"].items()
            if isinstance(rec, dict) and rec.get("student_id") == student_id
        ]
        for sid in stale:
            sessions["sessions"].pop(sid, None)
        if stale:
            _write_json(_sessions_file(), sessions)
    for bid in doomed:
        delete_runtime_state(bid)
    return len(doomed)


#: 网关最近一次「我还在跑」的记号，管理员页据此显示网关有没有在工作。
GATEWAY_ALIVE_S = 30


def record_gateway_beat(running: int, *, now: float | None = None) -> None:
    """网关（只有领导进程里那一个）每隔几秒写一次：几点了、连着几个机器人。"""
    moment = _now() if now is None else now
    _write_json(wechat_root() / "gateway.json", {"at": moment, "running": max(0, int(running))})


def read_gateway_beat(*, now: float | None = None) -> dict[str, Any]:
    """给管理员页：``alive`` 网关最近 30 秒内有动静，``running`` 连着几个机器人，``seen_ago_s`` 多久前。"""
    moment = _now() if now is None else now
    try:
        data = _read_json(wechat_root() / "gateway.json", {})
    except BindingStorageError:
        data = {}
    at = data.get("at")
    running = data.get("running")
    if not isinstance(at, int | float) or isinstance(at, bool):
        return {"alive": False, "running": 0, "seen_ago_s": None}
    ago = max(0, int(moment - at))
    return {
        "alive": ago <= GATEWAY_ALIVE_S,
        "running": running if isinstance(running, int) and not isinstance(running, bool) else 0,
        "seen_ago_s": ago,
    }


def has_student(student_id: str) -> bool:
    """这个学生名下还有没有机器人记录或没扫完的二维码（包括已过期但还没清掉的）。"""
    bots = _load_bots()["bots"]
    if any(isinstance(rec, dict) and rec.get("student_id") == student_id for rec in bots.values()):
        return True
    sessions = _load_sessions()["sessions"]
    return any(
        isinstance(rec, dict) and rec.get("student_id") == student_id for rec in sessions.values()
    )


# ---------------------------------------------------------------------------
# 还没扫完的二维码登录
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class BindSession:
    id: str
    student_id: str
    role: str
    qrcode: str = field(repr=False)
    qr_url: str = field(repr=False)
    base_url: str
    created_at: float
    expires_at: float
    label: str = ""
    replace_bot_id: str = ""
    guardian_via: str = ""
    pair_code: str = field(default="", repr=False)
    #: 用户在网页上填的微信验证码，下一次轮询时带上，用过就清掉。
    verify_code: str = field(default="", repr=False)
    status: str = "waiting"

    @classmethod
    def from_record(cls, record: dict[str, Any]) -> BindSession:
        def text(key: str) -> str:
            value = record.get(key)
            return value if isinstance(value, str) else ""

        def num(key: str) -> float:
            value = record.get(key)
            return (
                float(value)
                if isinstance(value, int | float) and not isinstance(value, bool)
                else 0.0
            )

        return cls(
            id=text("id"),
            student_id=text("student_id"),
            role=text("role"),
            qrcode=text("qrcode"),
            qr_url=text("qr_url"),
            base_url=text("base_url"),
            created_at=num("created_at"),
            expires_at=num("expires_at"),
            label=text("label"),
            replace_bot_id=text("replace_bot_id"),
            guardian_via=text("guardian_via"),
            pair_code=text("pair_code"),
            verify_code=text("verify_code"),
            status=text("status") or "waiting",
        )


def create_session(
    *,
    student_id: str,
    role: str,
    qrcode: str,
    qr_url: str,
    base_url: str,
    label: str = "",
    replace_bot_id: str = "",
    guardian_via: str = "",
    now: float | None = None,
) -> BindSession:
    """记下一次二维码登录。同一个学生同一角色只留最新的一次。"""
    if role not in ROLES:
        raise BindingError("bad_role")
    moment = _now() if now is None else now
    session_id = _new_session_id()
    record: dict[str, Any] = {
        "id": session_id,
        "student_id": student_id,
        "role": role,
        "qrcode": qrcode,
        "qr_url": qr_url,
        "base_url": base_url,
        "created_at": moment,
        "expires_at": moment + SESSION_TTL_S,
        "label": clean_label(label) if role == ROLE_PARENT else "",
        "replace_bot_id": replace_bot_id,
        "guardian_via": guardian_via,
        "pair_code": new_pair_code() if role == ROLE_STUDENT else "",
        "status": "waiting",
    }
    with _write_lock():
        data = _load_sessions()
        for sid, rec in list(data["sessions"].items()):
            if not isinstance(rec, dict):
                data["sessions"].pop(sid, None)
            elif rec.get("expires_at", 0) < moment or (
                rec.get("student_id") == student_id and rec.get("role") == role
            ):
                data["sessions"].pop(sid, None)
        data["sessions"][session_id] = record
        _write_json(_sessions_file(), data)
    return BindSession.from_record(record)


def get_session(session_id: str, student_id: str) -> BindSession | None:
    """取一次登录；不是这个学生的就当没有。"""
    if not _SESSION_ID_RE.fullmatch(str(session_id or "")):
        return None
    record = _load_sessions()["sessions"].get(session_id)
    if not isinstance(record, dict) or record.get("student_id") != student_id:
        return None
    return BindSession.from_record(record)


def update_session(session_id: str, **changes: Any) -> BindSession | None:
    allowed = {"base_url", "status", "verify_code"}
    unknown = set(changes) - allowed
    if unknown:
        raise ValueError(f"unknown session fields: {sorted(unknown)}")
    with _write_lock():
        data = _load_sessions()
        record = data["sessions"].get(session_id)
        if not isinstance(record, dict):
            return None
        record.update(changes)
        _write_json(_sessions_file(), data)
        return BindSession.from_record(record)


def delete_session(session_id: str) -> bool:
    with _write_lock():
        data = _load_sessions()
        existed = data["sessions"].pop(session_id, None) is not None
        if existed:
            _write_json(_sessions_file(), data)
        return existed


# ---------------------------------------------------------------------------
# 网关自己的运行状态（每个机器人一份）
# ---------------------------------------------------------------------------


def _state_file(bot_id: str) -> Path | None:
    if not _BOT_ID_RE.fullmatch(str(bot_id or "")):
        return None
    return _state_dir() / f"{bot_id}.json"


def load_runtime_state(bot_id: str) -> dict[str, Any]:
    """轮询游标、每个对话的 context_token、已处理的消息 id，以及各角色自己记的小事（``extra``）。

    没有就是空的。``extra`` 是一个小字典（当前对话 id、发送队列、最近一次汇报时间之类），
    只收 JSON 能表示的东西。
    """
    path = _state_file(bot_id)
    empty: dict[str, Any] = {"cursor": "", "contexts": {}, "seen": [], "extra": {}}
    if path is None:
        return empty
    try:
        data = _read_json(path, empty)
    except BindingStorageError:
        return empty  # 游标丢了只会重新拉一遍，去重表挡得住重复处理
    contexts = data.get("contexts")
    seen = data.get("seen")
    extra = data.get("extra")
    return {
        "cursor": data.get("cursor") if isinstance(data.get("cursor"), str) else "",
        "contexts": contexts if isinstance(contexts, dict) else {},
        "seen": [s for s in seen if isinstance(s, str)] if isinstance(seen, list) else [],
        "extra": extra if isinstance(extra, dict) else {},
    }


def save_runtime_state(bot_id: str, state: dict[str, Any]) -> None:
    """存网关的运行状态。机器人已经被删了就不存（免得留下没人认领的文件）。"""
    path = _state_file(bot_id)
    if path is None or get_bot(bot_id) is None:
        return
    trimmed = {
        "cursor": state.get("cursor") or "",
        "contexts": state.get("contexts") or {},
        "seen": list(state.get("seen") or [])[-SEEN_LIMIT:],
        "extra": state.get("extra") or {},
    }
    _write_json(path, trimmed)


def delete_runtime_state(bot_id: str) -> None:
    path = _state_file(bot_id)
    if path is not None:
        path.unlink(missing_ok=True)


def prune_orphan_state() -> int:
    """删掉已经没有对应机器人的运行状态文件（网关定期调用），返回删了几个。"""
    directory = _state_dir()
    if not directory.is_dir():
        return 0
    with _write_lock():
        live = set(_load_bots()["bots"])
        removed = 0
        for path in directory.glob("*.json"):
            if path.stem not in live and _BOT_ID_RE.fullmatch(path.stem):
                path.unlink(missing_ok=True)
                removed += 1
    return removed


__all__ = [
    "ACTIVITY_WRITE_INTERVAL_S",
    "GATEWAY_ALIVE_S",
    "MAX_PAIR_ATTEMPTS",
    "MAX_PARENT_BOTS",
    "MAX_PUBLIC_URL_CHARS",
    "PENDING_TTL_S",
    "PUBLIC_URL_ENV",
    "ROLES",
    "ROLE_PARENT",
    "ROLE_STUDENT",
    "SESSION_TTL_S",
    "STATES",
    "STATE_ACTIVE",
    "STATE_NEEDS_RESCAN",
    "STATE_PENDING",
    "BindSession",
    "BindingError",
    "BindingStorageError",
    "Bot",
    "activate_bot",
    "clean_label",
    "create_bot",
    "create_session",
    "delete_runtime_state",
    "effective_public_url",
    "delete_session",
    "get_bot",
    "get_public_url",
    "get_session",
    "has_student",
    "is_enabled",
    "iso",
    "list_bots",
    "load_runtime_state",
    "mark_needs_rescan",
    "new_pair_code",
    "normalize_public_url",
    "pending_expired",
    "prune_expired",
    "prune_orphan_state",
    "read_gateway_beat",
    "record_gateway_beat",
    "record_pair_failure",
    "remove_bot",
    "remove_student",
    "save_runtime_state",
    "set_enabled",
    "set_public_url",
    "touch",
    "update_bot",
    "update_session",
    "wechat_root",
]
