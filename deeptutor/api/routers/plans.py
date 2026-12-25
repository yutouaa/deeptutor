"""Template-based offline administration and a student's own exact snapshot."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict

from deeptutor.api.routers.auth import require_admin, require_auth
from deeptutor.multi_user.context import get_current_user
from deeptutor.multi_user.identity import get_user_by_id, list_user_info
from deeptutor.multi_user.model_access import admin_catalog
from deeptutor.services.admin_data import (
    DataOverview,
    StudentData,
    build_data_overview,
    build_student_data,
    group_labels,
    with_names,
)
from deeptutor.services.model_selection import list_llm_options
from deeptutor.services.plans.access import PlanAccessError
from deeptutor.services.plans.contracts import (
    ActionPreview,
    ConversionSave,
    MeterRestore,
    OperationResult,
    PendingResolve,
    PlanAction,
    PlanSnapshot,
    PricePreview,
    PriceSave,
    RatesPreview,
    TemplateSave,
)
from deeptutor.services.plans.store import get_plan_store
from deeptutor.services.student_experience import ExperienceReport, build_experience_report

router = APIRouter()


class ReconcileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _store():
    return _call(get_plan_store)


def _call(function, *args, **kwargs):
    try:
        return function(*args, **kwargs)
    except PlanAccessError as exc:
        status = (
            409
            if "conflict" in exc.code or exc.code in {"plan_overlap", "admission_changed"}
            else 403
        )
        if exc.code in {"ledger_unavailable", "ledger_inconsistent"}:
            status = 503
        elif exc.code in {
            "template_invalid",
            "pricing_invalid",
            "reason_required",
            "resolution_invalid",
            "usage_query_invalid",
        }:
            status = 422
        elif exc.code in {"operation_missing", "attempt_missing"}:
            status = 404
        elif exc.code == "attempt_not_pending":
            status = 409
        raise HTTPException(
            status_code=status, detail={**exc.detail, "error_code": exc.code}
        ) from exc


def _account(account_id: str):
    found = get_user_by_id(account_id)
    if not found or found[1].get("disabled") or found[1].get("role") == "admin":
        raise HTTPException(
            422,
            detail={
                "code": "account_unavailable",
                "error_code": "account_unavailable",
                "message": "Select an enabled ordinary account",
            },
        )


@router.get("/me", response_model=PlanSnapshot, dependencies=[Depends(require_auth)])
def my_plan():
    return _call(_store().snapshot, get_current_user().id)


def _refusal_text(exc: Exception) -> str:
    detail = getattr(exc, "detail", None)
    if isinstance(detail, dict) and detail.get("message"):
        return str(detail["message"])
    return str(exc)


@router.get("/admin", dependencies=[Depends(require_admin)])
def administration():
    from deeptutor.services.llm.metrics import public_plan_meters, validate_plan_meter

    store = _store()
    models = []
    unavailable = []
    for model in list_llm_options(admin_catalog()).get("options", []):
        meters = []
        reason = ""
        for meter in public_plan_meters():
            try:
                validate_plan_meter(
                    str(model["profile_id"]), str(model["model_id"]), meter["meter_id"]
                )
                meters.append(meter["meter_id"])
            except (PlanAccessError, ValueError) as exc:
                # 通用的中转站计量器（任意 https 的 OpenAI 兼容对话接口）的拒绝理由最能说明
                # 这个模型哪里不合格；写死型号的固定计量器只会说「不在合同内」，对管理员没有帮助。
                if meter["provider"] == "openai_compatible":
                    reason = _refusal_text(exc)
        if meters:
            models.append({**model, "available_meter_ids": meters})
        else:
            # 没有可信计量器的模型不能卖给学生。以前直接丢掉，管理员只看到「选不到这个模型」，
            # 不知道是缺 context_window、地址不是 https 还是推理没关；现在连同原因一起返回。
            unavailable.append({**model, "reason": reason})
    return {
        "templates": store.templates(),
        "models": models,
        "unavailable_models": unavailable,
        "accounts": [
            {
                "account_id": user["id"],
                "username": user["username"],
                "snapshot": _call(store.snapshot, user["id"]),
            }
            for user in list_user_info()
            if user["role"] != "admin" and not user["disabled"]
        ],
    }


@router.post("/templates", dependencies=[Depends(require_admin)])
def save_template(payload: TemplateSave):
    return _call(_store().save_template, get_current_user().id, payload.model_dump())


@router.get("/pricing", dependencies=[Depends(require_admin)])
def pricing_versions():
    return _call(_store().pricing_state)


@router.get("/pricing/models", dependencies=[Depends(require_admin)])
def pricing_models():
    # 价格表单的行：目录里每个模型，连同价格文档必须原样写进去的「供应商名」和「实际型号」。
    # 这两个字段要和目录的真实绑定一致，保存时服务端会逐行核对；让管理员手抄既容易错也没意义，
    # 所以由服务端按同一套绑定算出来交给表单。绑不出来的模型（个人订阅配置、地址不合格等）
    # 带原因返回，表单里显示为不能定价。（用注释而不是文档字符串：文档字符串会进 OpenAPI。）
    from deeptutor.services.plans import pricing

    rows = []
    for option in list_llm_options(admin_catalog()).get("options", []):
        row = {
            "profile_id": str(option["profile_id"]),
            "model_id": str(option["model_id"]),
            "model_name": str(option.get("model_name") or option.get("model") or ""),
            "profile_name": str(option.get("profile_name") or ""),
            "provider_name": "",
            "supplier_model": "",
            "reason": "",
        }
        try:
            proof = pricing.binding_for_model(row["profile_id"], row["model_id"])
            row["provider_name"] = str(proof["provider_name"])
            row["supplier_model"] = str(proof["supplier_model"])
        except (PlanAccessError, ValueError, RuntimeError, KeyError) as exc:
            row["reason"] = _refusal_text(exc) or "The catalog model is unavailable"
        rows.append(row)
    return {"models": rows}


@router.post("/pricing/preview", dependencies=[Depends(require_admin)])
def preview_prices(payload: PricePreview):
    return _call(_store().pricing_preview, payload.model_dump())


@router.post("/pricing/versions", dependencies=[Depends(require_admin)])
def save_prices(payload: PriceSave):
    return _call(_store().save_price_version, get_current_user().id, payload.model_dump())


@router.post("/pricing/conversions", dependencies=[Depends(require_admin)])
def save_conversion(payload: ConversionSave):
    return _call(_store().save_conversion, get_current_user().id, payload.model_dump())


@router.post("/pricing/rates-preview", dependencies=[Depends(require_admin)])
def preview_rates(payload: RatesPreview):
    return _call(_store().rates_preview, payload.model_dump())


@router.post("/preview", dependencies=[Depends(require_admin)])
def preview_action(payload: ActionPreview):
    _account(payload.account_id)
    return _call(_store().preview, payload.model_dump())


@router.post("/actions", dependencies=[Depends(require_admin)])
def apply_action(payload: PlanAction):
    store = _store()
    original = store.operation(payload.operation_id, get_current_user().id, is_admin=True)
    if original["status"] != "complete":
        _account(payload.account_id)
    return _call(store.apply_action, get_current_user().id, payload.model_dump())


@router.get(
    "/operations/{operation_id}",
    response_model=OperationResult,
    dependencies=[Depends(require_auth)],
)
def operation_result(operation_id: str):
    user = get_current_user()
    return _call(_store().operation, operation_id, user.id, is_admin=user.is_admin)


@router.get("/operations/{operation_id}/settlement", dependencies=[Depends(require_auth)])
def execution_settlement(operation_id: str):
    user = get_current_user()
    return _call(_store().settlement, operation_id, user.id, is_admin=user.is_admin)


@router.post("/operations/{operation_id}/reconcile", dependencies=[Depends(require_admin)])
def reconcile_execution(operation_id: str, payload: ReconcileRequest | None = None):
    return _call(_store().reconcile_operation, operation_id, get_current_user().id)


# ---- 运营后台：待核对、停用计量器、用量与费用、中转站状态 ----


def _usernames() -> dict[str, str]:
    return {user["id"]: user["username"] for user in list_user_info()}


@router.get("/admin/pending", dependencies=[Depends(require_admin)])
def pending_attempts():
    names = _usernames()
    return [
        {**item, "username": names.get(item["account_id"])}
        for item in _call(_store().pending_attempts)
    ]


@router.post("/admin/pending/{attempt_id}/resolve", dependencies=[Depends(require_admin)])
def resolve_pending(attempt_id: str, payload: PendingResolve):
    return _call(
        _store().resolve_pending,
        attempt_id,
        get_current_user().id,
        payload.action,
        payload.reason,
    )


@router.get("/admin/meters", dependencies=[Depends(require_admin)])
def disabled_meters():
    return _call(_store().disabled_meter_list)


@router.post("/admin/meters/restore", dependencies=[Depends(require_admin)])
def restore_meter(payload: MeterRestore):
    return _call(_store().restore_meter, payload.meter_id, get_current_user().id, payload.reason)


@router.get("/admin/usage", dependencies=[Depends(require_admin)])
def usage_summary(
    since: str | None = None,
    until: str | None = None,
    group_by: Literal["account", "model", "relay"] = "account",
):
    result = _call(_store().usage_summary, since, until, group_by)
    names = _usernames() if group_by == "account" else group_labels(result["groups"])
    for group in result["groups"]:
        group["label"] = names.get(group["key"])
    return result


@router.get("/admin/usage/attempts", dependencies=[Depends(require_admin)])
def usage_attempts(
    since: str | None = None,
    until: str | None = None,
    account_id: str | None = None,
    model_id: str | None = None,
    status: Literal["reserved", "dispatching", "pending_reconciliation", "settled", "released"]
    | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    result = _call(
        _store().usage_attempts,
        since,
        until,
        account_id=account_id,
        model_id=model_id,
        status=status,
        offset=offset,
        limit=limit,
    )
    names = _usernames()
    items = with_names(result["items"])
    return {**result, "items": [{**i, "username": names.get(i["account_id"])} for i in items]}


@router.get("/admin/relays", dependencies=[Depends(require_admin)])
def relay_status():
    from deeptutor.services.llm.routing import status_snapshot

    return with_names(status_snapshot())


@router.get(
    "/admin/experience", response_model=ExperienceReport, dependencies=[Depends(require_admin)]
)
def student_experience(days: int = Query(7, ge=1, le=90)):
    # 每个学生等了多久、有没有没答成的；只有次数和时间，没有提问内容。
    return _call(build_experience_report, days)


@router.get("/admin/data", response_model=DataOverview, dependencies=[Depends(require_admin)])
def data_overview(days: int = Query(7, ge=1, le=90)):
    # 每天新增、活跃、提问、Token 和费用，以及每个学生、模型、中转站各用了多少；没有提问内容。
    return _call(build_data_overview, days)


@router.get("/admin/data/export", response_class=Response, dependencies=[Depends(require_admin)])
def export_data(days: int = Query(7, ge=1, le=90)):
    # 同一份数做成 Excel，外加每一次调用的明细。
    from deeptutor.services.admin_data_export import build_data_workbook

    filename, content = _call(build_data_workbook, days)
    return Response(
        content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.get(
    "/admin/data/students/{account_id}",
    response_model=StudentData,
    dependencies=[Depends(require_admin)],
)
def student_data(account_id: str, days: int = Query(7, ge=1, le=90)):
    # 一个学生的全部情况：用量、套餐、等待、做题、家长链接和微信；没有提问内容。
    found = _call(build_student_data, account_id, days)
    if found is None:
        raise HTTPException(
            404,
            detail={
                "code": "account_missing",
                "error_code": "account_missing",
                "message": "There is no such student account",
            },
        )
    return found
