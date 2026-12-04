"""Frozen plan model access; legacy grants and personal OAuth remain stored."""

from __future__ import annotations

from typing import Any

from deeptutor.services.config.model_catalog import ModelCatalogService
from deeptutor.services.config.provider_links import resolve_profile_provider
from deeptutor.services.llm.capabilities import supports_vision_declared
from deeptutor.services.model_selection import list_llm_options

from .context import get_current_user
from .paths import get_admin_path_service


def admin_catalog_service() -> ModelCatalogService:
    return ModelCatalogService(path=get_admin_path_service().get_settings_file("model_catalog"))


def admin_catalog() -> dict[str, Any]:
    return admin_catalog_service().load()


def _profile_by_id(catalog: dict[str, Any], service: str, profile_id: str) -> dict[str, Any] | None:
    for profile in catalog.get("services", {}).get(service, {}).get("profiles", []) or []:
        if str(profile.get("id") or "") == profile_id:
            return profile
    return None


def _model_by_id(profile: dict[str, Any], model_id: str) -> dict[str, Any] | None:
    for model in profile.get("models", []) or []:
        if str(model.get("id") or "") == model_id:
            return model
    return None


#: Bindings whose credential is one person's own subscription login rather than
#: a billable team key. Codex stamps ``owner_bound`` onto the managed profile it
#: publishes, but a profile can also be created by hand in the settings editor —
#: a CodeBuddy profile is, and it reads the operator's own IDE-plugin session —
#: and there is nowhere for such a profile to acquire the flag. Binding is the
#: durable fact, so it decides too.
OWNER_BOUND_BINDINGS = frozenset({"openai_codex", "codebuddy", "github_copilot", "claude_code"})


def is_owner_bound(profile: dict[str, Any]) -> bool:
    """Whether a profile is tied to the identity of the operator who set it up.

    OAuth providers such as Codex authenticate one individual's plan rather than
    a billable team key, so those profiles are never lent to other accounts
    through grants — each user signs in for themselves or goes without.
    """
    binding = str(profile.get("binding") or "").strip().lower().replace("-", "_")
    if binding in OWNER_BOUND_BINDINGS:
        return True
    return bool(profile.get("owner_bound"))


def redacted_model_access(user_id: str | None = None) -> dict[str, list[dict[str, Any]]]:
    from deeptutor.services.llm.metrics import validate_plan_meter
    from deeptutor.services.plans.access import PlanAccessError, current_billing_identity
    from deeptutor.services.plans.store import get_plan_store

    user = get_current_user()
    billing = current_billing_identity()
    account_id = user_id or (billing.account_id if billing else user.id)
    store = get_plan_store()
    snapshot = store.snapshot(account_id)
    result: dict[str, list[dict[str, Any]]] = {"llm": []}
    if snapshot["status"] != "active":
        return result
    catalog = admin_catalog()
    for item in snapshot["plan"]["models"]:
        profile_id, model_id = item["profile_id"], item["model_id"]
        profile = _profile_by_id(catalog, "llm", profile_id)
        model = _model_by_id(profile, model_id) if profile else None
        try:
            rate = store.model_rate(account_id, profile_id, model_id)
            validate_plan_meter(profile_id, model_id, rate["meter_id"])
            effective = resolve_profile_provider(catalog, "llm", profile, model)
        except (PlanAccessError, ValueError):
            continue
        if not profile or not model or is_owner_bound(effective):
            continue
        # Whether the model takes photos. Only the boolean leaves the server:
        # the provider and model names stay redacted. The student composer
        # offers camera and image upload on this alone.
        declared_vision = (model.get("capabilities") or {}).get("vision")
        result["llm"].append(
            {
                "profile_id": profile_id,
                "model_id": model_id,
                "label": item["label"],
                "name": item["label"],
                "model": model_id,
                "provider": "",
                "profile_name": profile_id,
                "rates_units": item["rates_units"],
                "source": "plan",
                "available": True,
                "supports_vision": supports_vision_declared(
                    declared_vision,
                    str(effective.get("binding") or profile.get("binding") or ""),
                    str(model.get("model") or ""),
                ),
            }
        )
    return result


def _first_per_route_group(
    catalog: dict[str, Any], items: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """同一路由组只给学生看第一家可用的；其余成员由自动路由在它出错时顶上。

    只在展示时合并：校验已保存的选择仍然看套餐里的全部成员。
    """
    from deeptutor.services.llm.routing import route_key

    shown: set[str] = set()
    kept = []
    for item in items:
        if not item.get("available"):
            continue
        group = route_key(catalog, item.get("profile_id") or "", item.get("model_id") or "")
        if group and group in shown:
            continue
        shown.add(group)
        kept.append(item)
    return kept


def allowed_llm_options() -> dict[str, Any]:
    user = get_current_user()
    if user.is_admin:
        return list_llm_options(admin_catalog())
    from deeptutor.services.llm.reasoning_params import resolve_reasoning_control

    catalog = admin_catalog()
    llm_service = catalog.get("services", {}).get("llm", {})
    active_profile_id = str(llm_service.get("active_profile_id") or "")
    active_model_id = str(llm_service.get("active_model_id") or "")
    options = []
    for item in _first_per_route_group(catalog, redacted_model_access(user.id).get("llm", [])):
        provider = item.get("provider") or ""
        model_name = item.get("model") or ""
        reasoning_effort = item.get("reasoning_effort")
        levels = item.get("supported_reasoning_efforts")
        supported_levels = (
            [str(level).strip().lower() for level in levels if str(level).strip()]
            if isinstance(levels, list)
            else None
        )
        option = {
            "profile_id": item.get("profile_id"),
            "model_id": item.get("model_id"),
            "profile_name": item.get("profile_name")
            or item.get("name")
            or item.get("profile_id")
            or "LLM",
            "model_name": item.get("name") or model_name or item.get("model_id"),
            "label": item.get("name") or model_name or item.get("model_id"),
            "model": model_name,
            "provider": provider,
            **{key: item[key] for key in ("declared_reasoning", "declared_vision") if key in item},
            "reasoning_control": resolve_reasoning_control(
                provider,
                model_name,
                supported_reasoning_efforts=supported_levels,
                declared_reasoning=item.get("declared_reasoning"),
                configured_effort=reasoning_effort,
            ),
            "source": item.get("source") or "admin",
            "supports_vision": bool(item.get("supports_vision", False)),
            "is_active_default": (
                item.get("profile_id") == active_profile_id
                and item.get("model_id") == active_model_id
            ),
        }
        # Omit rather than emit null when unset (#3053, #2845):
        # the admin serializer does the same and null crashed the composer.
        if reasoning_effort:
            option["reasoning_effort"] = reasoning_effort
        if isinstance(levels, list):
            option["supported_reasoning_efforts"] = levels
        options.append(option)
    # The administrator's active model is often not one of the models an
    # account was granted, which used to leave every option unflagged and the
    # composer showing "Select model" even though the turn path already pins
    # the first granted model (see request_preparer). Flag that same option so
    # the picker and the runtime agree on the default (#2438).
    if options and not any(option["is_active_default"] for option in options):
        options[0]["is_active_default"] = True
    active = next(
        (
            {"profile_id": option["profile_id"], "model_id": option["model_id"]}
            for option in options
            if option["is_active_default"]
        ),
        None,
    )
    return {"active": active, "options": options}


def has_capability_access(capability: str, user_id: str | None = None) -> bool:
    """Whether the user has at least one usable model for ``capability``.

    Admins are never gated — they manage the catalog directly. For ordinary
    users this mirrors exactly what ``redacted_model_access`` exposes to the
    frontend, so the server-side gate and the UI lock always agree.
    """
    user = get_current_user()
    from deeptutor.services.plans.access import current_billing_identity

    billing = current_billing_identity()
    if billing.is_admin if billing else user.is_admin:
        return True
    if user_id is None:
        user_id = billing.account_id if billing else user.id
    items = redacted_model_access(user_id).get(capability, []) or []
    return any(item.get("available") for item in items)


def apply_allowed_llm_selection(selection: dict[str, Any] | None) -> dict[str, Any] | None:
    """Allow only admin-granted LLM profile/model selections for ordinary users."""
    from deeptutor.services.plans.access import (
        PlanAccessError,
        current_billing_identity,
        require_billing_account_active,
    )

    billing = current_billing_identity()
    if billing is not None:
        require_billing_account_active(billing)
    user = get_current_user() if billing is None else None
    if billing.is_admin if billing else user.is_admin:
        return selection
    if not selection:
        raise PlanAccessError(
            "model_selection_missing", "Select a model included in the active plan"
        )
    profile_id = str(selection.get("profile_id") or "")
    model_id = str(selection.get("model_id") or "")
    for item in redacted_model_access(billing.account_id if billing else user.id).get("llm", []):
        if (
            item.get("available")
            and item.get("profile_id") == profile_id
            and item.get("model_id") == model_id
        ):
            return selection
    raise PlanAccessError("model_forbidden", "This model is not available in the active plan.")
