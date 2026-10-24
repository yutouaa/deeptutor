"""Shared plan gate for auxiliary WebSocket LLM calls."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from deeptutor.multi_user.model_access import (
    allowed_llm_options,
    apply_allowed_llm_selection,
)
from deeptutor.services.model_selection.runtime import (
    activate_llm_selection,
    reset_llm_selection,
)
from deeptutor.services.plans.access import (
    BillingIdentity,
    billing_scope,
    capture_billing_identity,
)


@contextmanager
def llm_ws_billing_scope(
    *,
    operation_id: str,
    source: str,
    selection: dict[str, Any] | None = None,
) -> Iterator[BillingIdentity]:
    """Bind a trusted payer and selected plan model before auxiliary work.

    Admins retain the deployment-wide configuration. Ordinary users must use
    an active-plan model; an absent or unauthorized selection fails before the
    router creates output/task state or reaches the provider.
    """

    identity = capture_billing_identity(operation_id, source)
    with billing_scope(identity):
        selected = None
        if not identity.is_admin:
            selected = (
                selection
                if selection is not None
                else allowed_llm_options().get("active")
            )
            selected = apply_allowed_llm_selection(selected)
        _, token = activate_llm_selection(selected)
        try:
            yield identity
        finally:
            reset_llm_selection(token)


__all__ = ["llm_ws_billing_scope"]
