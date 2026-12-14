"""个人订阅绑定不能通过学生冻结套餐共享；使用真实隔离 PlanStore。

管理员仍从目录直接使用自己的登录；学生只能读取有效套餐允许的共享模型。
"""

from types import SimpleNamespace

import pytest

from deeptutor.multi_user import model_access
from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.models import CurrentUser, UserScope

CODEX_PROFILE = "llm-profile-openai-codex-managed"


def make_user(tmp_path):
    return CurrentUser(
        id="u_alice",
        username="alice",
        role="user",
        scope=UserScope(kind="user", user_id="u_alice", root=tmp_path / "u_alice"),
    )


@pytest.fixture
def plan_catalog(tmp_path, monkeypatch):
    from deeptutor.services.llm.config import LLMConfig
    from deeptutor.services.plans import store as store_module
    from tests.services.plans.conftest import install_price_catalog, make_priced_payload

    config = LLMConfig(
        model="gpt-4o-2024-08-06",
        api_key="offline-key",
        base_url="https://api.openai.com/v1",
        binding="openai",
        provider_name="openai",
        profile_id=CODEX_PROFILE,
        model_id="m-sol",
    )
    _, catalog = install_price_catalog(monkeypatch, {"shared": config})
    catalog["services"]["llm"].update(active_profile_id=CODEX_PROFILE, active_model_id="m-sol")
    store = store_module.PlanStore(tmp_path / "plans.sqlite3", clock=lambda: 2000000)
    monkeypatch.setattr(store_module, "get_plan_store", lambda: store)
    template = store.save_template(
        "admin",
        make_priced_payload(
            store,
            "admin",
            {
                "operation_id": "owner-bound-template",
                "kind": "plan",
                "enabled": True,
                "name": "隔离套餐",
                "level": 1,
                "duration_days": 14,
                "total_points": "10",
                "weekly_points": "10",
                "models": [
                    {
                        "profile_id": CODEX_PROFILE,
                        "model_id": "m-sol",
                        "meter_id": "openai_text_v1",
                        "rates": {"input": "1", "output": "2", "cache_read": "1"},
                    }
                ],
            },
        ),
    )
    store.apply_action(
        "admin",
        {
            "operation_id": "activate-owner-bound-test",
            "action": "activate",
            "account_id": "u_alice",
            "template_id": template["template_id"],
            "version": template["version"],
            "period_id": None,
            "expected_revision": None,
            "source_note": "离线隔离测试",
        },
    )
    return catalog


def test_owner_bound_profile_is_withheld_from_plan_users(tmp_path, plan_catalog):
    plan_catalog["services"]["llm"]["profiles"][0]["owner_bound"] = True
    token = set_current_user(make_user(tmp_path))
    try:
        assert model_access.redacted_model_access()["llm"] == []
        allowed = model_access.allowed_llm_options()
        assert allowed["options"] == []
        assert allowed["active"] is None
        assert model_access.has_capability_access("llm") is False
        with pytest.raises(PermissionError):
            model_access.apply_allowed_llm_selection(
                {"profile_id": CODEX_PROFILE, "model_id": "m-sol"}
            )
    finally:
        reset_current_user(token)


def test_owner_bound_profile_is_not_offered_as_assignable(tmp_path, monkeypatch, plan_catalog):
    """Admins must not be shown a grant the server would silently discard."""
    from deeptutor.api.routers import multi_user as multi_user_router

    plan_catalog["services"]["llm"]["profiles"][0]["owner_bound"] = True
    monkeypatch.setattr(
        multi_user_router,
        "ModelCatalogService",
        lambda path=None: SimpleNamespace(load=lambda: plan_catalog),
    )
    monkeypatch.setattr(
        multi_user_router,
        "get_admin_path_service",
        lambda: SimpleNamespace(get_settings_file=lambda _name: tmp_path / "catalog.json"),
    )

    assert multi_user_router._admin_catalog_summary() == {"llm": []}


def test_ordinary_shared_profiles_stay_available_in_active_plan(tmp_path, plan_catalog):
    """共享API模型仍可用，学生只看到冻结套餐的公开元数据。"""
    token = set_current_user(make_user(tmp_path))
    try:
        granted = model_access.redacted_model_access()["llm"]
        assert [item["model_id"] for item in granted] == ["m-sol"]
        option = model_access.allowed_llm_options()["options"][0]
        assert option["provider"] == ""
        assert option.get("reasoning_effort") is None  # 官方 v1.7.5 起未设置的键直接省略
        assert option["source"] == "plan"
        assert option["is_active_default"] is True
        assert model_access.allowed_llm_options()["active"] == {
            "profile_id": CODEX_PROFILE,
            "model_id": "m-sol",
        }
        assert model_access.has_capability_access("llm") is True
        assert model_access.apply_allowed_llm_selection(
            {"profile_id": CODEX_PROFILE, "model_id": "m-sol"}
        ) == {"profile_id": CODEX_PROFILE, "model_id": "m-sol"}
    finally:
        reset_current_user(token)


def test_a_codebuddy_profile_is_owner_bound_by_its_binding() -> None:
    """CodeBuddy reads the operator's own IDE-plugin login on this host.

    Codex stamps ``owner_bound`` onto the managed profile it publishes, but a
    CodeBuddy profile is created by hand in the settings editor and has nowhere
    to acquire the flag — so without this the administrator's own subscription
    would be grantable to every account on the deployment.
    """
    assert model_access.is_owner_bound({"binding": "codebuddy"}) is True
    assert model_access.is_owner_bound({"binding": "CodeBuddy"}) is True
    # An ordinary team key stays grantable.
    assert model_access.is_owner_bound({"binding": "openai"}) is False
    # The explicit flag still wins for anything else that sets it.
    assert model_access.is_owner_bound({"binding": "openai", "owner_bound": True}) is True


def test_individual_provider_references_keep_subscription_models_private(tmp_path, plan_catalog):
    catalog = plan_catalog
    profile = catalog["services"]["llm"]["profiles"][0]
    profile["models"][0]["provider_ref"] = {"connection_id": "private", "binding": "codebuddy"}
    private = {"id": "private", "name": "My IDE login", "provider": "codebuddy"}
    catalog["connections"].append(private)
    token = set_current_user(make_user(tmp_path))
    try:
        assert model_access.is_owner_bound(
            model_access.resolve_profile_provider(catalog, "llm", profile, profile["models"][0])
        )
        assert model_access.redacted_model_access()["llm"] == []
        private["provider"] = "openai"
        profile["models"][0]["provider_ref"]["binding"] = "openai"
        assert not model_access.is_owner_bound(
            model_access.resolve_profile_provider(catalog, "llm", profile, profile["models"][0])
        )
        # A new connection still differs from the approved frozen price binding.
        assert model_access.redacted_model_access()["llm"] == []
        profile["models"][0].pop("provider_ref")
        rows = model_access.redacted_model_access()["llm"]
        assert rows[0]["provider"] == ""
        assert rows[0]["profile_name"] == CODEX_PROFILE
        assert rows[0]["model_id"] == "m-sol"
    finally:
        reset_current_user(token)


@pytest.mark.parametrize("binding", ["github_copilot", "claude_code"])
def test_subscription_binding_blocks_existing_plans_and_assignment(
    tmp_path, monkeypatch, plan_catalog, binding
):
    from deeptutor.api.routers import multi_user as router

    catalog = plan_catalog
    catalog["services"]["llm"]["profiles"][0]["binding"] = binding
    # Provider references own the effective binding even when a profile has an old value.
    catalog["connections"][0]["binding"] = binding
    assert model_access.is_owner_bound({"binding": "GitHub_Copilot"})
    assert model_access.is_owner_bound({"binding": "github-copilot"})
    assert model_access.is_owner_bound({"binding": "Claude-Code"})
    monkeypatch.setattr(
        router, "ModelCatalogService", lambda path=None: SimpleNamespace(load=lambda: catalog)
    )
    monkeypatch.setattr(
        router,
        "get_admin_path_service",
        lambda: SimpleNamespace(get_settings_file=lambda _: tmp_path / "catalog.json"),
    )
    token = set_current_user(make_user(tmp_path))
    try:
        assert model_access.redacted_model_access()["llm"] == []
        assert model_access.allowed_llm_options()["options"] == []
        assert not model_access.has_capability_access("llm")
        with pytest.raises(PermissionError):
            model_access.apply_allowed_llm_selection(
                {"profile_id": CODEX_PROFILE, "model_id": "m-sol"}
            )
        assert router._admin_catalog_summary() == {"llm": []}
    finally:
        reset_current_user(token)
