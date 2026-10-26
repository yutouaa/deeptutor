"""Trusted payer context, deliberately independent of credential/workspace owners."""

from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import asdict, dataclass
from uuid import uuid4


class PlanAccessError(PermissionError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.detail = {"code": code, "message": message}


@dataclass(frozen=True)
class BillingIdentity:
    account_id: str
    operation_id: str
    execution_id: str
    source: str
    is_admin: bool = False
    parent_operation_id: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


_billing: ContextVar[BillingIdentity | None] = ContextVar("plan_billing", default=None)


def current_billing_identity() -> BillingIdentity | None:
    return _billing.get()


@contextmanager
def billing_scope(identity: BillingIdentity):
    if not identity.account_id or not identity.operation_id or not identity.execution_id:
        raise PlanAccessError("billing_identity_missing", "A trusted billing identity is required")
    token = _billing.set(identity)
    try:
        yield identity
    finally:
        _billing.reset(token)


def capture_billing_identity(
    operation_id: str, source: str, execution_id: str | None = None
) -> BillingIdentity:
    from deeptutor.multi_user.context import get_current_user_or_none

    user = get_current_user_or_none()
    existing = current_billing_identity()
    if existing is not None:
        return BillingIdentity(
            existing.account_id,
            operation_id,
            execution_id or uuid4().hex,
            source,
            existing.is_admin,
            existing.operation_id,
        )
    if user is None:
        raise PlanAccessError("billing_identity_missing", "The authenticated payer is missing")
    return BillingIdentity(
        user.id, operation_id, execution_id or uuid4().hex, source, user.is_admin
    )


def restore_billing_identity(payload: dict) -> BillingIdentity:
    """Only server-written persisted job fields may call this function."""
    identity = BillingIdentity(**payload)
    require_billing_account_active(identity)
    return identity


def require_billing_account_active(identity: BillingIdentity) -> None:
    """Recheck the real payer before each physical attempt, including background work."""
    from deeptutor.multi_user.identity import get_user_by_id
    from deeptutor.multi_user.models import LOCAL_ADMIN_ID
    from deeptutor.services.config import load_auth_settings

    if (
        identity.account_id == LOCAL_ADMIN_ID
        and identity.is_admin
        and not load_auth_settings()["enabled"]
    ):
        return
    found = get_user_by_id(identity.account_id)
    user = found[1] if found else None
    if not user or user.get("disabled"):
        raise PlanAccessError("billing_identity_missing", "The saved job account is unavailable")
    if identity.is_admin != (user.get("role") == "admin"):
        raise PlanAccessError("billing_identity_changed", "The saved billing role changed")


def require_student_llm_path(path: str) -> None:
    from deeptutor.multi_user.context import get_current_user_or_none

    identity = current_billing_identity()
    user = get_current_user_or_none()
    if identity.is_admin if identity is not None else user is not None and user.is_admin:
        return
    raise PlanAccessError(
        "unmetered_path", f"This LLM execution path has no reliable meter: {path}"
    )
