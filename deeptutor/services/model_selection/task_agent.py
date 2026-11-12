"""Build an agent bound to the Settings task model (the fast model for small, targeted calls)."""

from __future__ import annotations

from contextlib import aclosing, contextmanager
from typing import Any, Callable, TypeVar

A = TypeVar("A")


def task_model_agent(factory: Callable[..., A]) -> A | None:
    """``factory(api_key=, base_url=, api_version=)`` on the task model, at its reasoning level.

    Unconfigured tasks inherit the main model. Only administrators may inherit after
    a broken task configuration; account or plan refusals always propagate.
    """
    from deeptutor.multi_user.model_access import apply_allowed_llm_selection
    from deeptutor.services.llm import config as llm_config_module
    from deeptutor.services.plans.access import (
        PlanAccessError,
        current_billing_identity,
        require_billing_account_active,
    )

    identity = current_billing_identity()
    if identity is None:
        raise PlanAccessError("billing_identity_missing", "A trusted task-model payer is required")
    require_billing_account_active(identity)
    try:
        from deeptutor.services.config.model_catalog import get_model_catalog_service
        from deeptutor.services.config.provider_runtime import resolve_llm_runtime_config
        from deeptutor.services.model_selection.runtime import llm_config_from_resolved
        from deeptutor.services.model_selection.tasks import (
            TASK_SERVICE,
            catalog_for_task,
            task_service_configured,
        )

        catalog = catalog_for_task(get_model_catalog_service().load(), None)
        if not task_service_configured(catalog):
            service = catalog.get("services", {}).get(TASK_SERVICE, {})
            if not identity.is_admin and (
                service.get("mode") not in (None, "inherit") or service.get("active_profile_id")
            ):
                raise PlanAccessError(
                    "task_model_unavailable", "The configured task model is invalid"
                )
            return None
        config = llm_config_from_resolved(
            resolve_llm_runtime_config(catalog, service_name=TASK_SERVICE)
        )
    except PermissionError:
        raise
    except Exception as exc:
        if not identity.is_admin:
            raise PlanAccessError(
                "task_model_unavailable", "The configured task model cannot be resolved"
            ) from exc
        return None

    @contextmanager
    def task_scope():
        payer = current_billing_identity()
        if payer is None or (payer.account_id, payer.is_admin) != (
            identity.account_id,
            identity.is_admin,
        ):
            raise PlanAccessError("billing_identity_changed", "The task-model account changed")
        require_billing_account_active(payer)
        if not payer.is_admin:
            apply_allowed_llm_selection(
                {"profile_id": config.profile_id, "model_id": config.model_id}
            )
        token = llm_config_module.set_scoped_llm_config(config)
        try:
            yield
        finally:
            llm_config_module.reset_scoped_llm_config(token)

    with task_scope():
        agent: Any = factory(
            api_key=config.api_key,
            base_url=config.base_url,
            api_version=getattr(config, "api_version", None),
        )
    agent.model = config.model
    agent.binding = getattr(config, "binding", None) or agent.binding
    effort = getattr(config, "reasoning_effort", None)
    stream = agent.stream_llm

    async def _stream_llm(*args: Any, reasoning_effort: str | None = None, **kwargs: Any):
        with task_scope():
            async with aclosing(
                stream(*args, reasoning_effort=reasoning_effort or effort, **kwargs)
            ) as chunks:
                async for chunk in chunks:
                    yield chunk

    agent.stream_llm = _stream_llm
    return agent


__all__ = ["task_model_agent"]
