"""Template-based offline administration and a student's own exact snapshot."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict

from deeptutor.api.routers.auth import require_admin, require_auth
from deeptutor.multi_user.context import get_current_user
from deeptutor.multi_user.identity import get_user_by_id, list_user_info
from deeptutor.multi_user.model_access import admin_catalog
from deeptutor.services.model_selection import list_llm_options
from deeptutor.services.plans.access import PlanAccessError
from deeptutor.services.plans.contracts import (
    ActionPreview,
    ConversionSave,
    OperationResult,
    PlanAction,
    PlanSnapshot,
    PricePreview,
    PriceSave,
    RatesPreview,
    TemplateSave,
)
from deeptutor.services.plans.store import get_plan_store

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
        elif exc.code in {"template_invalid", "pricing_invalid"}:
            status = 422
        elif exc.code == "operation_missing":
            status = 404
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


@router.get("/admin", dependencies=[Depends(require_admin)])
def administration():
    from deeptutor.services.llm.metrics import public_plan_meters, validate_plan_meter

    store = _store()
    models = []
    for model in list_llm_options(admin_catalog()).get("options", []):
        meters = []
        for meter in public_plan_meters():
            try:
                validate_plan_meter(
                    str(model["profile_id"]), str(model["model_id"]), meter["meter_id"]
                )
                meters.append(meter["meter_id"])
            except (PlanAccessError, ValueError):
                continue
        if meters:
            models.append({**model, "available_meter_ids": meters})
    return {
        "templates": store.templates(),
        "models": models,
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
