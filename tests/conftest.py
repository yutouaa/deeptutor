"""
Root conftest — shared fixtures for the entire test suite.
"""

from __future__ import annotations

import os
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from deeptutor.core.capability_protocol import CapabilityManifest, TurnCapability
from deeptutor.core.context import Attachment, UnifiedContext
from deeptutor.runtime.stream_bus import StreamBus


@pytest.fixture(autouse=True)
def _isolate_plan_authority(tmp_path, monkeypatch):
    from deeptutor.multi_user import paths

    monkeypatch.setattr(paths, "SYSTEM_ROOT", tmp_path / "system")
    # 起整个应用的测试不需要记录服务器的 CPU 和内存；测它自己的那几个用例会直接起。
    monkeypatch.setenv("DEEPTUTOR_LOAD_RECORDER", "off")


@pytest.fixture(autouse=True)
def _explicit_maintenance_payer_for_legacy_llm_fixtures(request):
    from contextlib import nullcontext
    from uuid import uuid4

    from deeptutor.multi_user.context import reset_current_user, set_current_user
    from deeptutor.multi_user.paths import local_admin_user
    from deeptutor.services.plans.access import BillingIdentity, billing_scope

    filename = str(request.node.path).replace("\\", "/")
    maintenance = any(
        part in filename
        for part in (
            "/tests/services/llm/",
            "/tests/core/",
            "/tests/agents/chat/",
            "/tests/agents/math_animator/",
            "/tests/services/memory/",
            "/tests/api/routers/test_co_writer_contract.py",
            "/tests/api/test_co_writer.py",
            "/tests/api/test_memory_router_contract.py",
            "/tests/services/test_suggestions.py",
            "/tests/services/test_subagent_backends.py",
        )
    )
    token = set_current_user(local_admin_user()) if maintenance else None
    identity = BillingIdentity(
        "local-admin", uuid4().hex, uuid4().hex, "offline_maintenance_test", True
    )
    with billing_scope(identity) if maintenance else nullcontext():
        yield
    if token is not None:
        reset_current_user(token)


@pytest.fixture
def known_accounts(monkeypatch):
    """让一批账号编号在账号表里「存在」，供付费账号核对用。

    本 fork 在每次发给模型之前都会核对付费账号确实存在、没被停用
    （``services.plans.access.require_billing_account_active``）。很多测试只在
    ``CurrentUser`` 里造一个 ``u_alice``，账号表是空的，于是回合被拦成「账号不可用」。
    用法：``known_accounts("u_alice", "u_bob")``；管理员传 ``role="admin"``，停用的传
    ``disabled=True``。核对本身照常执行，只是账号表多了这几行。
    """
    from deeptutor.multi_user import identity

    accounts: dict[str, dict] = {}
    real_get_user_by_id = identity.get_user_by_id

    def get_user_by_id(user_id):
        if user_id in accounts:
            return user_id, accounts[user_id]
        return real_get_user_by_id(user_id)

    monkeypatch.setattr(identity, "get_user_by_id", get_user_by_id)

    def register(*user_ids: str, role: str = "user", disabled: bool = False) -> None:
        for user_id in user_ids:
            accounts[user_id] = {
                "id": user_id,
                "username": user_id,
                "role": role,
                "disabled": disabled,
            }

    return register


#: 这些测试直接调服务或路由、没有登录依赖，而本 fork 在这些路径上要求调用者是管理员
#: （OAuth 配置、私有 MCP、知识库重建）。没有当前用户就一律被拒；给它们一个本地管理员。
_LOCAL_ADMIN_USER_FILES = (
    "/tests/services/codex_auth/test_catalog_refresh.py",
    "/tests/services/research/test_mcp_boundaries.py",
)


@pytest.fixture(autouse=True)
def _local_admin_user_for_admin_gated_services(request):
    from deeptutor.multi_user.paths import local_admin_user, user_context

    filename = str(request.node.path).replace("\\", "/")
    if not any(filename.endswith(part) for part in _LOCAL_ADMIN_USER_FILES):
        yield
        return
    with user_context(local_admin_user()):
        yield


#: 阅读扩展的动作路由对「不是 ReadAloud 的扩展」要求调用者是管理员（学生没有可信的计量器，
#: 见 ``require_student_llm_path``）。这些测试直接挂路由、没有登录依赖，调用者既不是管理员也不是
#: 学生，于是全部 403。这里只补一个管理员付费身份，不切换当前用户：切到本地管理员会把工作区
#: 换成真实的 ``data/user``，测试之间就会互相看到对方写的阅读材料。
_ADMIN_PAYER_ONLY_FILES = (
    "/tests/reading/test_extension_router.py",
    "/tests/reading/test_quiz.py",
    "/tests/reading/test_study_guidance.py",
    "/tests/reading/test_translation.py",
    "/tests/reading/test_vocabulary.py",
    "/tests/api/test_reading_quiz_help.py",
)


@pytest.fixture(autouse=True)
def _admin_payer_for_reading_extension_routes(request):
    from uuid import uuid4

    from deeptutor.services.plans.access import BillingIdentity, billing_scope

    filename = str(request.node.path).replace("\\", "/")
    if not any(filename.endswith(part) for part in _ADMIN_PAYER_ONLY_FILES):
        yield
        return
    identity = BillingIdentity(
        "local-admin", uuid4().hex, uuid4().hex, "offline_maintenance_test", True
    )
    with billing_scope(identity):
        yield


# ---------------------------------------------------------------------------
# Multi-user legacy migration guard
# ---------------------------------------------------------------------------


def _tree_snapshot(root: Path) -> frozenset[str]:
    if not root.is_dir():
        return frozenset()
    return frozenset(str(path) for path in root.rglob("*") if path.is_file())


#: Captured at import time — before any test can monkeypatch the roots — so the
#: guard below always watches the developer's real tree, whatever a test does.
_REAL_OWNER_SECRET_TREES: tuple[Path, ...] = ()
try:  # pragma: no cover - import-time wiring
    from deeptutor.multi_user.paths import ADMIN_WORKSPACE_ROOT as _REAL_ADMIN_ROOT
    from deeptutor.multi_user.paths import SYSTEM_ROOT as _REAL_SYSTEM_ROOT

    _REAL_OWNER_SECRET_TREES = (
        _REAL_SYSTEM_ROOT / "user-secrets",
        _REAL_SYSTEM_ROOT / "user-mcp",
        _REAL_SYSTEM_ROOT / "user-cli-apps",
        # Not per-owner, but the same failure: a test that forgets to redirect
        # the roots would record installs the developer's running instance then
        # offers to a chat turn, for apps that are not on disk.
        _REAL_ADMIN_ROOT / "cli-apps",
    )
except Exception:  # pragma: no cover
    pass


@pytest.fixture(autouse=True)
def _guard_real_owner_secrets():
    """A test must never write into the real per-account state trees.

    These hold OAuth refresh tokens, MCP credentials, and which CLI apps are
    installed. A test that redirects ``ADMIN_WORKSPACE_ROOT`` but forgets
    ``SYSTEM_ROOT`` — or that calls ``monkeypatch.undo()`` and so reverts a
    fixture's redirection — lands here, and without this guard the failure is
    silent: the test passes while the developer's tree quietly grows files named
    after fixture users.
    """
    before = {root: _tree_snapshot(root) for root in _REAL_OWNER_SECRET_TREES}
    yield
    for root, snapshot in before.items():
        added = _tree_snapshot(root) - snapshot
        if added:
            for path in added:
                Path(path).unlink(missing_ok=True)
            pytest.fail(
                "test wrote into the real per-account state tree "
                f"{root}: {sorted(added)}. Redirect paths.SYSTEM_ROOT and "
                "paths.ADMIN_WORKSPACE_ROOT (see "
                "tests/services/codex_auth/test_credential_location.py)."
            )


@pytest.fixture(autouse=True)
def _guard_legacy_multi_user_migration(monkeypatch):
    """Tests must never migrate the developer's real ``multi-user/`` tree.

    ``migrate_legacy_multi_user_tree`` runs on the auth/grants/workspace read
    paths, so any test that exercises those without full path isolation would
    otherwise move a real sibling ``multi-user/`` into ``data/``. Point the
    legacy root at a path that cannot exist and reset the once-flag;
    migration tests opt back in by patching the constants themselves.
    """
    from deeptutor.multi_user import paths

    monkeypatch.setattr(
        paths, "LEGACY_MULTI_USER_ROOT", Path("/nonexistent/deeptutor-legacy-multi-user")
    )
    monkeypatch.setattr(paths, "_legacy_migration_done", False)
    yield


@pytest.fixture(autouse=True)
def _isolate_codebuddy_login(monkeypatch):
    """Hide the developer's real CodeBuddy session from every test.

    The CodeBuddy provider reads the OAuth session the IDE plugin / CLI stores
    outside the repo, so without this a developer who is signed in gets
    different results than CI. Tests that exercise the signed-in path point the
    override at a fixture file.
    """
    from deeptutor.services import codebuddy_credentials

    monkeypatch.setenv(
        "DEEPTUTOR_CODEBUDDY_AUTH_FILE", str(Path("/nonexistent/codebuddy-auth.info"))
    )
    monkeypatch.setattr(
        codebuddy_credentials,
        "_local_storage_dir",
        lambda: Path("/nonexistent/codebuddy-local-storage"),
    )
    monkeypatch.delenv("CODEBUDDY_API_KEY", raising=False)
    monkeypatch.delenv("CODEBUDDY_BASE_URL", raising=False)
    monkeypatch.delenv("CODEBUDDY_INTERNET_ENVIRONMENT", raising=False)
    monkeypatch.delenv("DEEPTUTOR_CODEBUDDY_BACKEND", raising=False)
    yield


# ---------------------------------------------------------------------------
# StreamBus
# ---------------------------------------------------------------------------


@pytest.fixture
def stream_bus() -> StreamBus:
    """Fresh StreamBus for one test."""
    return StreamBus()


# ---------------------------------------------------------------------------
# UnifiedContext
# ---------------------------------------------------------------------------


@pytest.fixture
def minimal_context() -> UnifiedContext:
    """Context with just a user message."""
    return UnifiedContext(
        session_id="test-session",
        user_message="Hello",
        language="en",
    )


@pytest.fixture
def rich_context() -> UnifiedContext:
    """Context with attachments, tools, KB, and metadata."""
    return UnifiedContext(
        session_id="test-session",
        user_message="Explain RAG",
        conversation_history=[
            {"role": "user", "content": "What is AI?"},
            {"role": "assistant", "content": "AI is..."},
        ],
        enabled_tools=["rag", "web_search"],
        active_capability="deep_solve",
        knowledge_bases=["my-kb"],
        attachments=[Attachment(type="image", url="https://img.png")],
        config_overrides={"temperature": 0.7},
        language="en",
        metadata={"turn_id": "t-1"},
    )


# ---------------------------------------------------------------------------
# SQLiteSessionStore (in-memory / tmp)
# ---------------------------------------------------------------------------


@pytest.fixture
def tmp_db_path(tmp_path: Path) -> Path:
    """Temporary database file path."""
    return tmp_path / "test_chat.db"


@pytest.fixture
def sqlite_store(tmp_db_path: Path):
    """SQLiteSessionStore backed by a temp file."""
    from deeptutor.services.session.sqlite_store import SQLiteSessionStore

    return SQLiteSessionStore(db_path=tmp_db_path)


# ---------------------------------------------------------------------------
# Fake / stub capability
# ---------------------------------------------------------------------------


class _StubCapability(TurnCapability):
    """Capability that emits one content event and returns."""

    manifest = CapabilityManifest(
        name="stub",
        description="Stub for testing.",
        stages=["responding"],
    )

    async def run(self, context: UnifiedContext, stream: StreamBus) -> None:
        await stream.content("stub response", source=self.name)


@pytest.fixture
def stub_capability() -> _StubCapability:
    return _StubCapability()


# ---------------------------------------------------------------------------
# Fake LLM helpers
# ---------------------------------------------------------------------------


@pytest.fixture
def fake_llm_config() -> MagicMock:
    """MagicMock mimicking LLMConfig with common defaults."""
    cfg = MagicMock()
    cfg.model = "gpt-4o-mini"
    cfg.max_tokens = 4096
    cfg.temperature = 0.7
    cfg.api_key = "sk-test"
    cfg.api_base = "https://api.openai.com/v1"
    return cfg


@pytest.fixture(autouse=True)
def _isolate_llm_config(request, monkeypatch):
    """Give every test the same resolved LLM config, and no cache to inherit.

    ``get_llm_config`` memoises into a module-level ``_LLM_CONFIG_CACHE``, so
    whichever test resolved first decided what every later test saw. Anything
    constructed at import-or-init time off that config — ``QuestionPipeline``
    is one — therefore passed only when some earlier test had already filled
    the cache: run the suite in a different order and it raised
    ``LLMConfigError`` instead. It also meant a developer with a model
    configured and CI without one were running different tests.

    Resolve to a fixed fake and clear the cache on both sides. Tests that
    exercise resolution itself patch ``resolve_llm_runtime_config`` again,
    which wins over this one.
    """
    from deeptutor.services.config.provider_runtime import ResolvedLLMConfig
    from deeptutor.services.llm import config as llm_config_module

    if "real_llm_resolver" in request.keywords:
        # Resolution is what this test is checking. Still clear the cache on
        # both sides so it neither inherits nor leaves one.
        llm_config_module._LLM_CONFIG_CACHE = None
        yield
        llm_config_module._LLM_CONFIG_CACHE = None
        return

    def _resolve(*_args, **_kwargs) -> ResolvedLLMConfig:
        return ResolvedLLMConfig(
            model="gpt-4o-mini",
            provider_name="openai",
            provider_mode="direct",
            binding="openai",
            api_key="sk-test",
            base_url="https://api.openai.com/v1",
            effective_url="https://api.openai.com/v1",
            context_window=128000,
        )

    monkeypatch.setattr(llm_config_module, "resolve_llm_runtime_config", _resolve)
    monkeypatch.setattr(llm_config_module, "_LLM_CONFIG_CACHE", None)
    yield
    llm_config_module._LLM_CONFIG_CACHE = None


@pytest.fixture(autouse=True)
def _isolate_application_container():
    """No test inherits the process-wide container another test built.

    ``get_application_container`` lazily builds once and keeps the result in a
    module global, so the first test to reach it chose the coordinator backend
    for every test after it. A run where that first test had redis settings in
    scope left every later ``start()`` raising "Turn coordination backend is
    unavailable" — including tests asserting on an entirely different error.
    """
    from deeptutor.app import container as container_module

    container_module._default_container = None
    yield
    container_module._default_container = None


@pytest.fixture(autouse=True)
def _restore_process_env():
    """Undo environment a test left behind outside monkeypatch's reach.

    ``monkeypatch.setenv`` is restored for you; a production code path that
    assigns ``os.environ`` directly is not. ``runtime.launcher`` exports
    ``DEEPTUTOR_HOME`` that way to hand the runtime home to its children, so
    every launcher test left the variable pointing at its own ``tmp_path``.
    The directory is deleted at teardown but the variable is not, and each of
    the eight tests that shell out to ``sys.executable`` then ran against a
    home that no longer exists — creating default settings, and logging that
    it did onto the stdout the parent was trying to parse.
    """
    before = dict(os.environ)
    yield
    if os.environ != before:
        os.environ.clear()
        os.environ.update(before)


@pytest.fixture(autouse=True)
def _isolate_usage_ledger(monkeypatch, tmp_path):
    """Mocked model calls must never enter the developer's real usage totals."""
    from deeptutor.services.llm import usage_ledger

    monkeypatch.setattr(usage_ledger, "ledger_path", lambda: tmp_path / "usage.sqlite3")
