"""``supported_reasoning_efforts`` must be absent, not ``null``, when undeclared.

The admin serializer always omitted the field unless the model declared a
list. The two non-admin serializers emitted ``null`` instead, and the web
composer guarded with ``supported_reasoning_efforts !== undefined`` before
calling ``.map`` — so any ordinary account whose granted model declared no
levels crashed on ``/chat`` (#2732, #2833).

The grant-driven non-admin serializer these cases once drove is gone: a student's
rows now come from the active plan and never carry a provider, a real model name or
reasoning levels (see ``test_allowed_llm_default.py`` for what a student's options
hold today). What is left here are the two serializers that still read the catalog.
"""

from __future__ import annotations

import pytest

from deeptutor.multi_user import personal_models
from deeptutor.services.model_selection.llm import list_llm_options

PROFILE = "llm-profile-shared"


def _catalog(models: list[dict]) -> dict:
    return {
        "services": {
            "llm": {
                "active_profile_id": PROFILE,
                "active_model_id": models[0]["id"],
                "profiles": [
                    {"id": PROFILE, "name": PROFILE, "binding": "openai", "models": models}
                ],
            }
        }
    }


def test_admin_serializer_keeps_the_same_contract():
    options = list_llm_options(_catalog([{"id": "m-plain", "name": "Plain", "model": "gpt-plain"}]))
    assert "supported_reasoning_efforts" not in options["options"][0]


@pytest.mark.parametrize(
    "levels, expected",
    [(None, None), (["HIGH"], ["high"]), ([], [])],
)
def test_personal_rows_use_the_same_rule(monkeypatch, levels, expected):
    model = {"id": "m-personal", "name": "Personal", "model": "gpt-personal"}
    if levels is not None:
        model["codex_supported_reasoning_levels"] = levels
    monkeypatch.setattr(
        personal_models,
        "_personal_catalog_profiles",
        lambda: [{"id": "p-personal", "binding": "openai", "models": [model]}],
    )
    row = personal_models.personal_llm_rows()[0]
    if expected is None:
        assert "supported_reasoning_efforts" not in row
    else:
        assert row["supported_reasoning_efforts"] == expected
