"""学生自助注册的后台开关和邀请码。

三档开关（``mode``）：

* ``closed``：关闭，只有管理员能建账号。这是默认值，部署后什么都不会变。
* ``invite``：凭邀请码注册。每个码可以限使用次数、设有效期，并可带一个套餐：
  注册成功后自动开通，省掉管理员逐个开套餐这一步。
* ``open``：任何人都能注册。新账号默认没有套餐（和管理员手建的账号一样，
  页面提示「请联系管理员」），除非管理员指定了一个试用套餐，那样每个新号都会
  产生用量，所以另有每日新号上限（``open_daily_limit``）。

只存在一个小 JSON 文件里，放在 ``data/system/signup/``，和账号库同一个保护级别。
后端是单个进程，读改写靠一把线程锁；开了多个 worker 时邀请码的「用掉一次」可能
多算或少算，和 ``users.json`` 的写入一样，受支持的部署是单 worker。

这里只管状态，不碰账号和套餐：创建账号、开通套餐在 ``api/routers/auth.py`` 里做，
这样本模块不依赖 ``api`` 层，也好单独测试。
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timezone
import json
import logging
from pathlib import Path
import re
import secrets
import threading
import time
from typing import Any

from deeptutor.services.file_io import atomic_write_text
from deeptutor.utils.secret_files import ensure_private_file

from . import paths

logger = logging.getLogger(__name__)

SIGNUP_MODES = ("closed", "invite", "open")
DEFAULT_MODE = "closed"

DEFAULT_OPEN_DAILY_LIMIT = 50
MAX_OPEN_DAILY_LIMIT = 10_000
MAX_INVITE_USES = 10_000
MAX_INVITE_DAYS = 365
MAX_LABEL_LENGTH = 60
#: 同时保留多少个邀请码。撤销或用完的码也留着（管理员要看谁用了），所以设个上限。
MAX_INVITES = 500

# 去掉容易看错的 0/O、1/I/L；12 位约 59 比特，随手乱猜不可能撞上。
_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
_CODE_LENGTH = 12
_DAY = 86400.0

_LOCK = threading.RLock()


class SignupError(Exception):
    """一次注册或一项后台操作被拒绝；``code`` 给前端和测试用，``message`` 是英文说明。"""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _state_file() -> Path:
    # 每次调用才解析，测试改了 SYSTEM_ROOT 就跟着走。
    return Path(paths.SYSTEM_ROOT) / "signup" / "signup.json"


def _now() -> float:
    return time.time()


def _iso(value: float) -> str:
    return datetime.fromtimestamp(value, timezone.utc).isoformat()


def _empty_state() -> dict[str, Any]:
    return {
        "mode": DEFAULT_MODE,
        "open_plan": None,
        "open_daily_limit": DEFAULT_OPEN_DAILY_LIMIT,
        "invites": {},
        "open_signups": [],
    }


def _load() -> dict[str, Any]:
    path = _state_file()
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return _empty_state()
    except (OSError, ValueError) as exc:
        # 读不出来就当关闭：注册入口宁可关着，也不能因为文件坏了变成人人能注册。
        logger.warning("Signup settings %s are unreadable (%s); signup stays closed", path, exc)
        raise SignupError("settings_unreadable", "Signup settings could not be read") from exc
    if not isinstance(loaded, dict):
        raise SignupError("settings_unreadable", "Signup settings could not be read")
    state = _empty_state()
    mode = loaded.get("mode")
    state["mode"] = mode if mode in SIGNUP_MODES else DEFAULT_MODE
    state["open_plan"] = _clean_plan(loaded.get("open_plan"))
    limit = loaded.get("open_daily_limit")
    if (
        isinstance(limit, int)
        and not isinstance(limit, bool)
        and 1 <= limit <= MAX_OPEN_DAILY_LIMIT
    ):
        state["open_daily_limit"] = limit
    invites = loaded.get("invites")
    if isinstance(invites, dict):
        state["invites"] = {
            code: record
            for code, record in invites.items()
            if isinstance(code, str) and isinstance(record, dict)
        }
    stamps = loaded.get("open_signups")
    if isinstance(stamps, list):
        state["open_signups"] = [s for s in stamps if isinstance(s, (int, float))]
    return state


def _save(state: dict[str, Any]) -> None:
    path = _state_file()
    atomic_write_text(path, json.dumps(state, indent=2, ensure_ascii=False))
    ensure_private_file(path)


def _clean_plan(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    template_id = value.get("template_id")
    version = value.get("version")
    if (
        not isinstance(template_id, str)
        or not template_id
        or isinstance(version, bool)
        or not isinstance(version, int)
        or version < 1
    ):
        return None
    return {
        "template_id": template_id,
        "version": version,
        "name": str(value.get("name") or "")[:200],
    }


def normalize_code(raw: str | None) -> str:
    """用户可能带空格、横线、小写：统一成连续的大写字母数字。"""
    return re.sub(r"[^A-Za-z0-9]", "", raw or "").upper()


def display_code(code: str) -> str:
    """每四位一组，方便念和抄：``ABCD-EFGH-JKMN``。"""
    return "-".join(code[i : i + 4] for i in range(0, len(code), 4))


def _new_code(existing: set[str]) -> str:
    while True:
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(_CODE_LENGTH))
        if code not in existing:
            return code


# ---------------------------------------------------------------------------
# 开关
# ---------------------------------------------------------------------------


def current_mode() -> str:
    """当前档位；状态文件读不出来时按关闭处理。"""
    try:
        with _LOCK:
            return _load()["mode"]
    except SignupError:
        return DEFAULT_MODE


def get_settings() -> dict[str, Any]:
    with _LOCK:
        state = _load()
    return {
        "mode": state["mode"],
        "open_plan": state["open_plan"],
        "open_daily_limit": state["open_daily_limit"],
    }


def update_settings(
    *,
    mode: str | None = None,
    open_plan: dict[str, Any] | None = None,
    clear_open_plan: bool = False,
    open_daily_limit: int | None = None,
) -> dict[str, Any]:
    with _LOCK:
        state = _load()
        if mode is not None:
            if mode not in SIGNUP_MODES:
                raise SignupError("invalid_mode", f"Mode must be one of {list(SIGNUP_MODES)}")
            state["mode"] = mode
        if clear_open_plan:
            state["open_plan"] = None
        elif open_plan is not None:
            cleaned = _clean_plan(open_plan)
            if cleaned is None:
                raise SignupError("invalid_plan", "The trial plan needs a template id and version")
            state["open_plan"] = cleaned
        if open_daily_limit is not None:
            if (
                isinstance(open_daily_limit, bool)
                or not isinstance(open_daily_limit, int)
                or not 1 <= open_daily_limit <= MAX_OPEN_DAILY_LIMIT
            ):
                raise SignupError(
                    "invalid_limit", f"The daily limit must be 1 to {MAX_OPEN_DAILY_LIMIT}"
                )
            state["open_daily_limit"] = open_daily_limit
        _save(state)
    return {
        "mode": state["mode"],
        "open_plan": state["open_plan"],
        "open_daily_limit": state["open_daily_limit"],
    }


# ---------------------------------------------------------------------------
# 邀请码
# ---------------------------------------------------------------------------


def _invite_status(record: dict[str, Any], now: float) -> str:
    if record.get("revoked"):
        return "revoked"
    expires = record.get("expires_at_ts")
    if isinstance(expires, (int, float)) and expires <= now:
        return "expired"
    if int(record.get("used", 0)) >= int(record.get("max_uses", 1)):
        return "used_up"
    return "active"


def _public_invite(code: str, record: dict[str, Any], now: float) -> dict[str, Any]:
    expires = record.get("expires_at_ts")
    return {
        "code": display_code(code),
        "label": str(record.get("label") or ""),
        "created_at": str(record.get("created_at") or ""),
        "expires_at": _iso(expires) if isinstance(expires, (int, float)) else None,
        "max_uses": int(record.get("max_uses", 1)),
        "used": int(record.get("used", 0)),
        "plan": _clean_plan(record.get("plan")),
        "status": _invite_status(record, now),
        "redeemed": [
            {"username": str(item.get("username") or ""), "at": str(item.get("at") or "")}
            for item in record.get("redeemed", [])
            if isinstance(item, dict)
        ],
    }


def create_invite(
    *,
    label: str = "",
    max_uses: int = 1,
    expires_in_days: int | None = None,
    plan: dict[str, Any] | None = None,
    clock: Callable[[], float] | None = None,
) -> dict[str, Any]:
    if (
        isinstance(max_uses, bool)
        or not isinstance(max_uses, int)
        or not 1 <= max_uses <= MAX_INVITE_USES
    ):
        raise SignupError("invalid_uses", f"Uses must be 1 to {MAX_INVITE_USES}")
    if expires_in_days is not None and (
        isinstance(expires_in_days, bool)
        or not isinstance(expires_in_days, int)
        or not 1 <= expires_in_days <= MAX_INVITE_DAYS
    ):
        raise SignupError("invalid_expiry", f"Validity must be 1 to {MAX_INVITE_DAYS} days")
    cleaned_plan = None
    if plan is not None:
        cleaned_plan = _clean_plan(plan)
        if cleaned_plan is None:
            raise SignupError("invalid_plan", "The plan needs a template id and version")
    now = (clock or _now)()
    with _LOCK:
        state = _load()
        if len(state["invites"]) >= MAX_INVITES:
            raise SignupError(
                "too_many_invites", "Too many invite codes; delete some revoked or used-up ones"
            )
        code = _new_code(set(state["invites"]))
        record = {
            "label": (label or "").strip()[:MAX_LABEL_LENGTH],
            "created_at": _iso(now),
            "expires_at_ts": now + expires_in_days * _DAY if expires_in_days else None,
            "max_uses": max_uses,
            "used": 0,
            "plan": cleaned_plan,
            "revoked": False,
            "redeemed": [],
        }
        state["invites"][code] = record
        _save(state)
    return _public_invite(code, record, now)


def list_invites() -> list[dict[str, Any]]:
    now = _now()
    with _LOCK:
        state = _load()
    rows = [_public_invite(code, record, now) for code, record in state["invites"].items()]
    rows.sort(key=lambda row: row["created_at"], reverse=True)
    return rows


def revoke_invite(raw_code: str) -> bool:
    """撤销后再也不能用来注册；已经用它注册的账号不受影响。"""
    code = normalize_code(raw_code)
    with _LOCK:
        state = _load()
        record = state["invites"].get(code)
        if record is None:
            return False
        record["revoked"] = True
        _save(state)
    return True


def delete_invite(raw_code: str) -> bool:
    """从列表里彻底删掉（清理已撤销、已用完的旧码）；有效的码要先撤销。"""
    code = normalize_code(raw_code)
    with _LOCK:
        state = _load()
        record = state["invites"].get(code)
        if record is None:
            return False
        if _invite_status(record, _now()) == "active":
            raise SignupError("invite_active", "Revoke an active invite code before deleting it")
        del state["invites"][code]
        _save(state)
    return True


# ---------------------------------------------------------------------------
# 注册时占用名额
# ---------------------------------------------------------------------------


def reserve_invite(
    raw_code: str | None, *, clock: Callable[[], float] | None = None
) -> dict[str, Any]:
    """校验邀请码并先占一次使用次数；账号建失败时要 :func:`release_invite`。

    返回码上带的套餐（可能是 ``None``）。码不存在和被撤销给同一个答案。
    """
    code = normalize_code(raw_code)
    if not code:
        raise SignupError("invite_required", "An invite code is required")
    now = (clock or _now)()
    with _LOCK:
        state = _load()
        record = state["invites"].get(code)
        if record is None or record.get("revoked"):
            raise SignupError("invite_invalid", "This invite code is not valid")
        status = _invite_status(record, now)
        if status == "expired":
            raise SignupError("invite_expired", "This invite code has expired")
        if status == "used_up":
            raise SignupError("invite_used_up", "This invite code has been used up")
        record["used"] = int(record.get("used", 0)) + 1
        _save(state)
        return {"code": code, "plan": _clean_plan(record.get("plan"))}


def is_issued_code(raw_code: str | None) -> bool:
    """这个码是不是真的发过（用完、过期、撤销的也算）。真码不是猜出来的，不该算进猜码次数。"""
    with _LOCK:
        return normalize_code(raw_code) in _load()["invites"]


def release_invite(raw_code: str) -> None:
    """账号没建成：把占的次数还回去。"""
    code = normalize_code(raw_code)
    with _LOCK:
        state = _load()
        record = state["invites"].get(code)
        if record is None:
            return
        record["used"] = max(0, int(record.get("used", 0)) - 1)
        _save(state)


def commit_invite(
    raw_code: str, username: str, *, clock: Callable[[], float] | None = None
) -> None:
    """账号建成了：记下谁用的，管理员在列表里能看到。"""
    code = normalize_code(raw_code)
    now = (clock or _now)()
    with _LOCK:
        state = _load()
        record = state["invites"].get(code)
        if record is None:
            return
        redeemed = record.setdefault("redeemed", [])
        redeemed.append({"username": username, "at": _iso(now)})
        _save(state)


def reserve_open_slot(*, clock: Callable[[], float] | None = None) -> None:
    """完全开放时的每日新号上限：滚动 24 小时，超了就拒绝。"""
    now = (clock or _now)()
    with _LOCK:
        state = _load()
        recent = [stamp for stamp in state["open_signups"] if now - stamp < _DAY]
        if len(recent) >= state["open_daily_limit"]:
            raise SignupError(
                "daily_limit", "Today's signup limit has been reached; try again tomorrow"
            )
        recent.append(now)
        state["open_signups"] = recent
        _save(state)


def release_open_slot() -> None:
    with _LOCK:
        state = _load()
        if state["open_signups"]:
            state["open_signups"].pop()
            _save(state)


__all__ = [
    "DEFAULT_MODE",
    "SIGNUP_MODES",
    "SignupError",
    "commit_invite",
    "create_invite",
    "current_mode",
    "delete_invite",
    "display_code",
    "get_settings",
    "is_issued_code",
    "list_invites",
    "normalize_code",
    "release_invite",
    "release_open_slot",
    "reserve_invite",
    "reserve_open_slot",
    "revoke_invite",
    "update_settings",
]
