from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from deeptutor.api.routers.auth import require_admin, require_auth
from deeptutor.multi_user import audit, identity
from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.context import get_current_user
from deeptutor.multi_user.student_access import is_student_user_id
from deeptutor.services.wechat import binding
from deeptutor.services.wechat.ilink import ILinkError

router = APIRouter()

# 绑定被拒绝时的 HTTP 状态；界面按 detail.code 给出对应的说法，这里不写给人看的句子。
_REFUSAL_STATUS = {
    "disabled": 403,
    "not_student": 403,
    "bad_role": 422,
    "unknown_replace": 404,
    "slot_taken": 409,
    "guardian_required": 422,
    "too_many": 429,
    "bad_public_url": 422,
}


class BindRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["student", "parent"]
    label: str = Field(default="", max_length=40)
    replace_bot_id: str = Field(default="", max_length=64)
    guardian_confirmed: bool = False


class VerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(max_length=40)


class SwitchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool


class PublicUrlRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    #: 空串清掉；只认 ``http(s)://主机[:端口]``，写法由 ``store.normalize_public_url`` 把关。
    url: str = Field(default="", max_length=store.MAX_PUBLIC_URL_CHARS + 20)


async def require_student_account(_payload=Depends(require_auth)) -> str:
    # 只有学生账号能管理自己的微信机器人；管理员走 /admin，认证关闭时本地管理员也不是学生。
    user = get_current_user()
    if not is_student_user_id(user.id, is_admin=user.is_admin):
        raise HTTPException(403, detail={"code": "not_student"})
    return user.id


def _refuse(exc: binding.BindingRefused | store.BindingError) -> HTTPException:
    return HTTPException(_REFUSAL_STATUS.get(exc.code, 400), detail={"code": exc.code})


def _storage_failure(exc: store.BindingStorageError) -> HTTPException:
    return HTTPException(503, detail={"code": "storage"})


@router.get("/me")
def my_wechat(student_id: str = Depends(require_student_account)):
    try:
        return binding.overview(student_id)
    except store.BindingStorageError as exc:
        raise _storage_failure(exc) from exc


@router.post("/bind")
async def start_binding(body: BindRequest, student_id: str = Depends(require_student_account)):
    try:
        began = await binding.begin(
            student_id,
            body.role,
            label=body.label,
            replace_bot_id=body.replace_bot_id,
            guardian_confirmed=body.guardian_confirmed,
        )
    except (binding.BindingRefused, store.BindingError) as exc:
        raise _refuse(exc) from exc
    except store.BindingStorageError as exc:
        raise _storage_failure(exc) from exc
    except ILinkError as exc:
        raise HTTPException(502, detail={"code": "wechat_unreachable", "error": exc.code}) from exc
    return {
        "session_id": began.session_id,
        "role": began.role,
        "qr_url": began.qr_url,
        "qr_svg": began.qr_svg,
        "expires_at": began.expires_at,
        "pair_code": began.pair_code,
    }


@router.get("/bind/{session_id}")
async def poll_binding(session_id: str, student_id: str = Depends(require_student_account)):
    try:
        return binding.public_status(await binding.poll(student_id, session_id))
    except store.BindingStorageError as exc:
        raise _storage_failure(exc) from exc


@router.post("/bind/{session_id}/verify")
def verify_binding(
    session_id: str, body: VerifyRequest, student_id: str = Depends(require_student_account)
):
    return {"ok": binding.submit_verify_code(student_id, session_id, body.code)}


@router.delete("/bind/{session_id}")
def cancel_binding(session_id: str, student_id: str = Depends(require_student_account)):
    return {"ok": binding.cancel(student_id, session_id)}


@router.delete("/bots/{bot_id}")
async def unbind_my_bot(bot_id: str, student_id: str = Depends(require_student_account)):
    if not await binding.unbind(bot_id, student_id=student_id, reason="student"):
        raise HTTPException(404, detail={"code": "unknown_bot"})
    return {"ok": True}


@router.get("/admin", dependencies=[Depends(require_admin)])
def administration():
    try:
        bots = store.list_bots()
        enabled = store.is_enabled()
    except store.BindingStorageError as exc:
        raise _storage_failure(exc) from exc
    names: dict[str, str] = {}
    rows = []
    for bot in bots:
        if bot.student_id not in names:
            found = identity.get_user_by_id(bot.student_id)
            names[bot.student_id] = found[0] if found else ""
        rows.append(
            {**bot.public(), "student_id": bot.student_id, "username": names[bot.student_id]}
        )
    address, source = store.effective_public_url()
    return {
        "enabled": enabled,
        "bots": rows,
        "gateway": store.read_gateway_beat(),
        "public_url": store.get_public_url(),
        "effective_public_url": address,
        "public_url_source": source,
    }


@router.put("/admin/enabled", dependencies=[Depends(require_admin)])
def set_switch(body: SwitchRequest):
    try:
        store.set_enabled(body.enabled)
    except store.BindingStorageError as exc:
        raise _storage_failure(exc) from exc
    audit.log_admin_action("wechat_switch", None, {"enabled": body.enabled})
    return {"enabled": store.is_enabled()}


@router.put("/admin/public-url", dependencies=[Depends(require_admin)])
def set_public_url(body: PublicUrlRequest):
    """管理员填站点地址：家长机器人发给家长的网页链接用它拼完整地址。"""
    try:
        saved = store.set_public_url(body.url)
    except store.BindingError as exc:
        raise _refuse(exc) from exc
    except store.BindingStorageError as exc:
        raise _storage_failure(exc) from exc
    audit.log_admin_action("wechat_public_url", None, {"set": bool(saved)})
    address, source = store.effective_public_url()
    return {"public_url": saved, "effective_public_url": address, "public_url_source": source}


@router.delete("/admin/bots/{bot_id}", dependencies=[Depends(require_admin)])
async def unbind_any_bot(bot_id: str):
    if not await binding.unbind(bot_id, reason="admin"):
        raise HTTPException(404, detail={"code": "unknown_bot"})
    return {"ok": True}
