"""Compatibility exports for historical personal model catalogs.

Historical files remain intact, but personal profiles no longer add model
entitlements. Runtime options come from the deployment catalog and plans.
"""

from __future__ import annotations

from typing import Any

from deeptutor.services.config.model_catalog import ModelCatalogService
from deeptutor.services.model_selection.llm import declared_reasoning_levels

from .paths import get_owner_path_service

_CODEX_MANAGED_BY = "openai_codex_oauth"


def _codex_profile_is_current(profile: dict[str, Any]) -> bool:
    try:
        from deeptutor.services.codex_auth import get_codex_oauth_service

        return get_codex_oauth_service().profile_matches_current_account(profile)
    except Exception:
        return False


def owner_catalog_service() -> ModelCatalogService:
    """Model catalog of the account that owns the current scope.

    For an administrator — and for any scope with no request context, i.e.
    CLI runs and background jobs — this is the shared deployment catalog, so
    administrator behaviour is exactly what it was. For an ordinary user it
    is their own file; for a partner, its owner's.
    """
    return ModelCatalogService.get_instance(
        get_owner_path_service().get_settings_file("model_catalog")
    )


def _personal_catalog_profiles() -> list[dict[str, Any]]:
    """Historical personal catalogs are preserved, but cannot expand a plan.

    Administrator profiles already belong to the deployment catalog. Student
    model choices come exclusively from their active plan, so this compatibility
    overlay never reads a student's old catalog or credentials.
    """
    return []


def personal_llm_rows() -> list[dict[str, Any]]:
    """Personal models in the row shape ``redacted_model_access`` returns.

    ``source="personal"`` is what tells the frontend these came from the
    user's own sign-in rather than an administrator's grant, so it can offer
    them a connect/disconnect card instead of a read-only assignment.
    """
    rows: list[dict[str, Any]] = []
    for profile in _personal_catalog_profiles():
        profile_id = str(profile.get("id") or "")
        for model in profile.get("models", []) or []:
            if not isinstance(model, dict):
                continue
            model_id = str(model.get("id") or "")
            if not model_id:
                continue
            row = {
                "profile_id": profile_id,
                "model_id": model_id,
                "name": model.get("name") or model_id,
                "model": model.get("model") or "",
                "provider": profile.get("binding") or "",
                "reasoning_effort": model.get("reasoning_effort"),
                **{
                    f"declared_{key}": value
                    for key, value in (model.get("capabilities") or {}).items()
                    if key in {"reasoning", "vision"} and type(value) is bool
                },
                "source": "personal",
                "available": True,
            }
            levels = declared_reasoning_levels(model.get("codex_supported_reasoning_levels"))
            if levels is not None:
                row["supported_reasoning_efforts"] = levels
            rows.append(row)
    return rows


def merge_personal_llm_profiles(catalog: dict[str, Any]) -> dict[str, Any]:
    """``catalog`` plus the current owner's personal LLM profiles.

    Used on the resolution path so a personal selection resolves to a real
    profile: the runtime otherwise looks the selection up in the shared
    catalog, where a per-user profile deliberately does not exist. Returns
    the input untouched when there is nothing to add, and never mutates it.

    A personal profile *replaces* a shared one of the same id rather than
    being skipped. Managed profile ids are per-provider constants, so an
    administrator who also signed in to Codex holds a profile under the same
    id — and that one lists the administrator's models, which the user's plan
    may not include. The owner's own profile is the authority inside their
    own scope; the token is resolved per owner regardless.
    """
    personal = _personal_catalog_profiles()
    if not personal:
        return catalog
    personal_ids = {str(profile.get("id") or "") for profile in personal}
    merged = dict(catalog)
    services = dict(merged.get("services") or {})
    llm = dict(services.get("llm") or {})
    shared = [
        profile
        for profile in llm.get("profiles") or []
        if not (isinstance(profile, dict) and str(profile.get("id") or "") in personal_ids)
    ]
    llm["profiles"] = shared + personal
    services["llm"] = llm
    merged["services"] = services
    return merged


__all__ = [
    "merge_personal_llm_profiles",
    "owner_catalog_service",
    "personal_llm_rows",
]
