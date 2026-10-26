"""Offline permission checks before configuration reads, writes and external calls."""

from __future__ import annotations

import asyncio
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.api.routers import (
    auth,
    capabilities_settings,
    knowledge,
    settings,
    space_cli_apps,
    space_mcp,
    subagents,
    system,
)
from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.models import CurrentUser, UserScope


@pytest.fixture
def actor(tmp_path, monkeypatch):
    from deeptutor.multi_user import paths

    monkeypatch.setattr(paths, "ADMIN_WORKSPACE_ROOT", tmp_path / "data")
    monkeypatch.setattr(paths, "SYSTEM_ROOT", tmp_path / "data/system")
    monkeypatch.setattr(paths, "USERS_ROOT", tmp_path / "data/users")
    monkeypatch.setattr(paths, "_path_services", {})
    monkeypatch.setattr(auth, "AUTH_ENABLED", True)
    return CurrentUser(
        id="student",
        username="student",
        role="user",
        scope=UserScope(kind="user", user_id="student", root=tmp_path / "student"),
    )


@pytest.fixture
def client(actor):
    async def authenticate():
        token = set_current_user(actor)
        try:
            yield SimpleNamespace(role=actor.role)
        finally:
            reset_current_user(token)

    app = FastAPI()
    app.dependency_overrides[auth.require_auth] = authenticate
    for router, prefix in [
        (settings.router, "/settings"),
        (capabilities_settings.router, "/capabilities"),
        (system.router, "/system"),
        (knowledge.router, ""),
        (space_mcp.router, "/space/mcp"),
        (space_cli_apps.router, "/space/cli-apps"),
        (subagents.router, "/subagents"),
    ]:
        app.include_router(router, prefix=prefix, dependencies=[Depends(auth.require_auth)])
    return TestClient(app)


CONFIG_ROUTES = [
    ("GET", "/settings/catalog", None),
    ("GET", "/settings/network", None),
    ("PUT", "/settings/draft", {"catalog": {}}),
    ("PUT", "/settings/draft", {"extensions": {"mineru": {"api_token": "secret"}}}),
    ("POST", "/settings/providers/openai-codex/oauth/start", None),
    ("GET", "/settings/providers/openai-codex/oauth/status", None),
    ("GET", "/capabilities/settings", None),
    ("PUT", "/capabilities/settings", {}),
    ("POST", "/system/test/llm", {}),
    ("POST", "/system/test/embeddings", {}),
    ("POST", "/system/test/search", {}),
    ("GET", "/knowledge-bases/rag-providers", None),
    ("GET", "/knowledge-bases/rag-pipelines/model-options", None),
    ("GET", "/knowledge-bases/rag-pipelines/lightrag/model-options", None),
    ("PUT", "/knowledge-bases/rag-pipelines/active-model", {}),
    ("POST", "/knowledge-bases/probe-lightrag-server", {}),
    ("POST", "/knowledge-bases/connect-lightrag-server", {}),
    ("POST", "/knowledge-bases/probe-ima", {}),
    ("POST", "/knowledge-bases/connect-ima", {}),
    ("GET", "/knowledge-bases/test/reindex-config", None),
    ("PUT", "/knowledge-bases/test/indexing-policy", {}),
    ("GET", "/space/mcp/servers", None),
    ("GET", "/space/mcp/catalog", None),
    ("PUT", "/space/mcp/servers/test", {}),
    ("POST", "/space/mcp/servers/test/authorize", None),
    ("POST", "/space/mcp/servers/test/test", {}),
    ("GET", "/space/cli-apps/catalog", None),
    ("PUT", "/space/cli-apps/apps/test/enabled", {"enabled": True}),
    ("GET", "/subagents/settings", None),
    ("GET", "/subagents/detect", None),
    ("POST", "/subagents/connections", {}),
    ("POST", "/subagents/backends/codex/sync", None),
] + [
    (method, f"/knowledge-bases/rag-pipelines/{engine}/config", {} if method == "PUT" else None)
    for engine in ["pageindex", "ima", "llamaindex", "graphrag", "lightrag", "lightrag-server"]
    for method in ["GET", "PUT"]
]


@pytest.mark.parametrize("preset", ["standard", "learner", "custom", "missing_policy"])
@pytest.mark.parametrize("method,path,payload", CONFIG_ROUTES)
def test_all_student_presets_refuse_configuration_before_side_effects(
    client, actor, monkeypatch, preset, method, path, payload
):
    # Presets are policy data, not a role exemption. No fixture models or live servers.
    touched = Mock(side_effect=AssertionError("configuration side effect"))
    monkeypatch.setattr(settings, "get_codex_oauth_service", touched)
    monkeypatch.setattr(settings, "get_settings_draft_service", touched)
    monkeypatch.setattr(space_mcp, "load_user_mcp_config", touched)
    monkeypatch.setattr(subagents, "account_kb_manager", touched)
    before = set(actor.scope.root.parent.rglob("*"))
    response = (
        client.request(method, path, json=payload)
        if payload is not None
        else client.request(method, path)
    )
    assert response.status_code == 403, response.text
    assert touched.call_count == 0
    assert set(actor.scope.root.parent.rglob("*")) == before


@pytest.mark.parametrize(
    "config",
    [
        {"api_key": "secret-value"},
        {"rag_provider": "llamaindex"},
        {"embedding_selection": {}},
        {"llm_profile_id": "p"},
        {"search_mode": "hybrid"},
        {"server_url": "https://external"},
    ],
)
def test_student_kb_service_fields_refused_before_manager(client, monkeypatch, config):
    from deeptutor import services

    touched = Mock(side_effect=AssertionError("KB config read"))
    monkeypatch.setattr(services.config, "get_kb_config_service", touched)
    response = client.put("/knowledge-bases/test/config", json=config)
    assert response.status_code == 403
    assert "secret-value" not in response.text
    touched.assert_not_called()


@pytest.mark.parametrize(
    "field", ["rag_provider", "pageindex_mode", "search_mode", "indexing_llm", "embedding_model"]
)
def test_student_create_cannot_select_service_binding(client, monkeypatch, field):
    touched = Mock(side_effect=AssertionError("KB manager read"))
    monkeypatch.setattr(knowledge, "get_kb_manager", touched)
    response = client.post("/knowledge-bases", data={"name": "study", field: "override"})
    assert response.status_code == 403
    touched.assert_not_called()


def test_authenticated_ui_projection_keeps_codeblock_preferences(actor, monkeypatch):
    monkeypatch.setattr(
        settings,
        "load_ui_settings",
        lambda: {
            "theme": "snow",
            "language": "zh",
            "response_language": "zh",
            "code_block_theme": "github",
            "code_block_show_line_numbers": True,
            "code_block_wrap_long_lines": False,
            "api_key": "secret",
            "services": {"llm": {}},
        },
    )

    async def authenticate(**_kwargs):
        set_current_user(actor)

    monkeypatch.setattr(auth, "require_auth", authenticate)
    app = FastAPI()
    app.include_router(settings.public_router, prefix="/settings")
    with TestClient(app) as c:
        response = c.get("/settings/ui", headers={"Authorization": "Bearer test"})
    assert response.status_code == 200
    assert set(response.json()) == set(settings.PERSONAL_UI_FIELDS)
    assert response.json()["code_block_show_line_numbers"] is True
    assert "secret" not in response.text


@pytest.mark.parametrize(
    "tool_name", ["BrainstormTool", "ReasonTool", "RAGTool", "KnowledgeFrontierTool"]
)
@pytest.mark.parametrize(
    "key", ["api_key", "base_url", "model", "max_tokens", "llm_config", "rag_provider"]
)
def test_student_tool_kwargs_cannot_override_platform(actor, tool_name, key):
    from deeptutor.tools import builtin

    token = set_current_user(actor)
    try:
        with pytest.raises(PermissionError, match="administrator") as failure:
            asyncio.run(getattr(builtin, tool_name)().execute(**{key: "secret-value"}))
        assert "secret-value" not in str(failure.value)
    finally:
        reset_current_user(token)


def test_old_student_mcp_overlay_never_loads_or_calls(actor, monkeypatch):
    from deeptutor.services.mcp import manager, user_config

    touched = Mock(side_effect=AssertionError("personal overlay read"))
    monkeypatch.setattr(manager, "_admin_owner", lambda owner: False)
    monkeypatch.setattr(user_config, "load_user_mcp_config", touched)
    token = set_current_user(actor)
    try:
        m = manager.MCPConnectionManager()
        assert asyncio.run(m.ensure_scope(actor.id)) == []
        with pytest.raises(PermissionError):
            asyncio.run(m.reload_scope(actor.id))
        assert "no tool was invoked" in asyncio.run(
            m.call_tool(actor.id, "old", "run", {}, timeout=1)
        )
        touched.assert_not_called()
    finally:
        reset_current_user(token)


def test_personal_llm_history_does_not_read_or_expand(actor, monkeypatch):
    from deeptutor.multi_user import personal_models

    touched = Mock(side_effect=AssertionError("personal catalog read"))
    monkeypatch.setattr(personal_models, "owner_catalog_service", touched)
    token = set_current_user(actor)
    try:
        catalog = {"services": {"llm": {"profiles": []}}}
        assert personal_models.personal_llm_rows() == []
        assert personal_models.merge_personal_llm_profiles(catalog) is catalog
        touched.assert_not_called()
    finally:
        reset_current_user(token)


def test_unmetered_search_and_subagent_refuse_before_sdk(actor, monkeypatch):
    from deeptutor.capabilities.subagent.tools import ConsultSubagentTool
    from deeptutor.services.plans.access import PlanAccessError
    from deeptutor.services.search.providers.doubao import DoubaoProvider
    from deeptutor.services.search.providers.perplexity import PerplexityProvider

    token = set_current_user(actor)
    try:
        for call in [
            lambda: DoubaoProvider(api_key="secret").search("q"),
            lambda: PerplexityProvider(api_key="secret").search("q"),
            lambda: asyncio.run(ConsultSubagentTool().execute(question="q")),
        ]:
            with pytest.raises(PlanAccessError) as error:
                call()
            assert error.value.code == "unmetered_path"
            assert "secret" not in str(error.value)
    finally:
        reset_current_user(token)


def test_student_payer_cannot_use_admin_content_scope_to_override_tool_config(actor):
    from deeptutor.multi_user.paths import local_admin_user, user_context
    from deeptutor.services.mcp import manager
    from deeptutor.services.plans.access import BillingIdentity, PlanAccessError, billing_scope
    from deeptutor.services.search import web_search
    from deeptutor.tools.builtin import BrainstormTool

    identity = BillingIdentity(actor.id, "student-tool", "student-tool-fence", "partner")
    with user_context(local_admin_user()), billing_scope(identity):
        with pytest.raises(PermissionError):
            asyncio.run(BrainstormTool().execute(topic="question", max_tokens=1))
        with pytest.raises(PlanAccessError):
            web_search("q", provider="perplexity")
        assert not manager._admin_scope_allowed("local-admin")


@pytest.mark.parametrize("missing_actor", [False, True])
def test_oauth_start_requires_trusted_admin_before_credentials_or_network(
    actor, monkeypatch, missing_actor
):
    from deeptutor.multi_user.paths import local_admin_user, user_context
    from deeptutor.services.codex_auth.contracts import CodexAuthError
    from deeptutor.services.codex_auth.service import _require_admin_actor
    from deeptutor.services.mcp import oauth
    from deeptutor.services.plans.access import BillingIdentity, billing_scope

    monkeypatch.setattr(oauth, "forget", lambda *_: pytest.fail("credentials changed"))
    if missing_actor:
        monkeypatch.setattr("deeptutor.multi_user.context.get_current_user_or_none", lambda: None)
    identity = BillingIdentity(actor.id, "oauth-student", "oauth-student-fence", "partner")
    billing = nullcontext() if missing_actor else billing_scope(identity)
    with user_context(local_admin_user()), billing:
        with pytest.raises(CodexAuthError) as error:
            _require_admin_actor()
        assert error.value.code == "admin_required"
        with pytest.raises(PermissionError):
            asyncio.run(
                oauth.begin_authorization(
                    server_url="https://invalid",
                    server_name="test",
                    owner_id="local-admin",
                    redirect_uri="https://invalid/cb",
                )
            )
