"""Student accounts: preset provisioning, turn policy, tool whitelist and API surface."""

from __future__ import annotations

import json
import re

from fastapi import Depends, FastAPI, WebSocket
from fastapi.testclient import TestClient
import pytest
from starlette.websockets import WebSocketDisconnect

STUDENT_PASSWORD = "student-password-1"


@pytest.fixture
def student_app(mu_isolated_root, monkeypatch):
    """An admin plus a student, wired through the real auth router and surface guard."""
    from deeptutor.api.routers import multi_user as multi_user_router
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
    from deeptutor.multi_user.identity import save_user
    from deeptutor.services.auth import TokenPayload

    admin = save_user("admin", "$2b$12$placeholder", role="admin")
    tokens = {"admin-token": TokenPayload(username="admin", role="admin", user_id=admin["id"])}
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "decode_token", lambda token: tokens.get(token))

    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")
    app.include_router(multi_user_router.router, prefix="/api/multi-user")
    app.dependency_overrides[require_admin] = lambda: tokens["admin-token"]
    client = TestClient(app)

    def create_student(username: str = "xiaoming", preset: str = "student") -> dict:
        response = client.post(
            "/api/auth/users",
            headers={"Authorization": "Bearer admin-token"},
            json={"username": username, "password": STUDENT_PASSWORD, "preset": preset},
        )
        assert response.status_code == 201, response.text
        body = response.json()
        tokens[f"{username}-token"] = TokenPayload(
            username=username, role="user", user_id=body["user_id"]
        )
        return body

    return client, admin, tokens, create_student


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------


def test_student_preset_expands_to_a_chat_only_grant(student_app):
    from deeptutor.multi_user.grants import load_grant

    _client, _admin, _tokens, create_student = student_app
    body = create_student()

    assert body["role"] == "user"
    assert body["preset"] == "student"
    assert body["must_change_password"] is True

    grant = load_grant(body["user_id"])
    assert grant["enabled_tools"] == []
    assert grant["mcp_tools"] == []
    assert grant["cli_apps"] == []
    assert grant["exec_enabled"] is False
    # The child-oriented learning policy is a different account type.
    assert grant["learning_policy"] is None


def test_student_account_starts_in_chinese(student_app):
    from deeptutor.multi_user.paths import get_path_service_for_scope, scope_for_user

    _client, _admin, _tokens, create_student = student_app
    body = create_student()

    settings_file = get_path_service_for_scope(
        scope_for_user(body["user_id"], is_admin=False)
    ).get_settings_file("interface")
    stored = json.loads(settings_file.read_text(encoding="utf-8"))
    assert stored["language"] == "zh"
    assert stored["response_language"] == "zh"


def test_student_creation_rolls_back_when_grant_initialization_fails(student_app, monkeypatch):
    from deeptutor.multi_user import grants
    from deeptutor.multi_user.identity import get_user

    client, _admin, _tokens, _create_student = student_app

    def fail_save_grant(*args, **kwargs):
        raise RuntimeError("grant store unavailable")

    monkeypatch.setattr(grants, "save_grant", fail_save_grant)
    response = client.post(
        "/api/auth/users",
        headers={"Authorization": "Bearer admin-token"},
        json={"username": "xiaoming", "password": STUDENT_PASSWORD, "preset": "student"},
    )

    assert response.status_code == 500
    assert response.json()["detail"] == "The student preset could not be initialized."
    assert get_user("xiaoming") is None


def test_default_language_failure_does_not_undo_the_account(student_app, monkeypatch):
    from deeptutor.multi_user import student_access
    from deeptutor.multi_user.identity import get_user

    client, _admin, _tokens, _create_student = student_app

    def fail_seed(user_id):
        raise OSError("disk full")

    monkeypatch.setattr(student_access, "seed_student_defaults", fail_seed)
    response = client.post(
        "/api/auth/users",
        headers={"Authorization": "Bearer admin-token"},
        json={"username": "xiaoming", "password": STUDENT_PASSWORD, "preset": "student"},
    )

    assert response.status_code == 201, response.text
    assert get_user("xiaoming") is not None


def test_auth_status_reports_the_student_preset(student_app):
    client, _admin, _tokens, create_student = student_app
    create_student()

    status = client.get("/api/auth/status", headers={"Authorization": "Bearer xiaoming-token"})

    assert status.status_code == 200, status.text
    body = status.json()
    assert body["preset"] == "student"
    assert body["is_admin"] is False
    assert body["learning_policy"] is None


def test_csv_import_accepts_the_student_preset(student_app):
    from deeptutor.multi_user.identity import get_user

    client, _admin, _tokens, _create_student = student_app
    csv_text = f"username,password,preset\nstudent-a,{STUDENT_PASSWORD},student\n"

    response = client.post(
        "/api/auth/users/import",
        headers={"Authorization": "Bearer admin-token"},
        files={"file": ("users.csv", csv_text, "text/csv")},
    )

    assert response.status_code == 200, response.text
    record = get_user("student-a")
    assert record is not None and record["preset"] == "student"


# ---------------------------------------------------------------------------
# Turn payload policy
# ---------------------------------------------------------------------------


@pytest.fixture
def student_user(student_app, make_user):
    from deeptutor.multi_user.context import reset_current_user, set_current_user

    _client, _admin, _tokens, create_student = student_app
    body = create_student()
    token = set_current_user(make_user(body["user_id"], username="xiaoming"))
    try:
        yield body
    finally:
        reset_current_user(token)


def _payload(**overrides):
    return {
        "capability": "chat",
        "tools": ["web_search", "code_execution"],
        "enabled_tools": ["web_search"],
        "knowledge_bases": ["kb-1"],
        "kb_name": "kb-1",
        "enable_rag": True,
        "enable_web_search": True,
        "partner_id": "p-1",
        "bot_id": "b-1",
        "consult_partner_id": "p-1",
        "partner_discussion_group_id": "g-1",
        "answer_by": "partner:p-1",
        "subagent_consult_budget": 3,
        "attachments": [],
        **overrides,
    }


def test_student_payload_is_stripped_of_tools_and_knowledge(student_user):
    from deeptutor.multi_user.student_access import apply_student_policy

    result = apply_student_policy(_payload())

    assert result["tools"] == []
    assert result["enabled_tools"] == []
    assert result["knowledge_bases"] == []
    assert result["kb_name"] == ""
    assert result["enable_rag"] is False
    assert result["enable_web_search"] is False
    assert result["partner_id"] is None
    assert result["bot_id"] is None
    assert result["consult_partner_id"] is None
    assert result["partner_discussion_group_id"] is None
    assert result["answer_by"] == ""
    assert result["subagent_consult_budget"] is None


@pytest.mark.parametrize("capability", ["chat", "deep_solve", "deep_question"])
def test_student_modes_are_allowed(student_user, capability):
    from deeptutor.multi_user.student_access import apply_student_policy

    assert apply_student_policy(_payload(capability=capability))["capability"] == capability


@pytest.mark.parametrize(
    "capability",
    ["deep_research", "visualize", "math_animator", "immersive_reading", "mastery_path"],
)
def test_student_cannot_start_other_modes(student_user, capability):
    from deeptutor.multi_user.student_access import apply_student_policy

    with pytest.raises(PermissionError):
        apply_student_policy(_payload(capability=capability))


@pytest.mark.parametrize("workspace_mode", ["reading", "mastery"])
def test_student_cannot_open_a_learning_workspace(student_user, workspace_mode):
    from deeptutor.multi_user.student_access import apply_student_policy

    with pytest.raises(PermissionError):
        apply_student_policy(_payload(), workspace_mode=workspace_mode)


def test_student_attachments_are_images_only(student_user):
    from deeptutor.multi_user.student_access import apply_student_policy

    photo = {"type": "image", "filename": "q.jpg", "mime_type": "image/jpeg", "base64": "AAAA"}
    kept = apply_student_policy(_payload(attachments=[photo]))["attachments"]
    assert kept == [photo]

    with pytest.raises(PermissionError):
        apply_student_policy(
            _payload(
                attachments=[
                    photo,
                    {"type": "file", "filename": "a.pdf", "mime_type": "application/pdf"},
                ]
            )
        )
    with pytest.raises(PermissionError):
        # A document smuggled in under an image type is still a document.
        apply_student_policy(
            _payload(
                attachments=[{"type": "image", "filename": "a.pdf", "mime_type": "application/pdf"}]
            )
        )


def test_non_students_are_untouched(mu_isolated_root, seed_user, as_user):
    from deeptutor.multi_user.student_access import (
        apply_student_policy,
        student_builtin_tools,
    )

    seed_user("admin", role="admin")
    user = seed_user("ordinary")
    payload = _payload(capability="deep_research")

    with as_user(user["id"], username="ordinary"):
        assert apply_student_policy(payload, workspace_mode="reading") is payload
        assert student_builtin_tools() is None
    with as_user("local-admin", role="admin", username="local"):
        assert apply_student_policy(payload) is payload
        assert student_builtin_tools() is None


def test_student_builtin_tools_exclude_the_always_on_tools(student_user):
    from deeptutor.agents._shared.tool_composition import (
        ToolMountFlags,
        compose_enabled_tools,
    )
    from deeptutor.multi_user.student_access import student_builtin_tools
    from deeptutor.tools.builtin import USER_TOGGLEABLE_TOOL_NAMES

    class _Registry:
        def get_enabled(self, names):
            return []

    whitelist = student_builtin_tools()
    assert whitelist == ["ask_user"]

    composed = compose_enabled_tools(
        registry=_Registry(),
        requested_tools=[],
        optional_whitelist=list(USER_TOGGLEABLE_TOOL_NAMES),
        mount_flags=ToolMountFlags(has_memory=True, has_deferred_tools=True),
        builtin_whitelist=set(whitelist),
    )

    for name in ("web_fetch", "github", "cron", "write_memory", "learning_update", "read_memory"):
        assert name not in composed
    assert "load_tools" not in composed
    assert "ask_user" in composed


# ---------------------------------------------------------------------------
# API surface
# ---------------------------------------------------------------------------


@pytest.fixture
def guarded_client(student_app):
    from deeptutor.api.routers.auth import require_auth, require_learning_surface

    client, _admin, tokens, create_student = student_app
    create_student()

    app = FastAPI()
    guard = [Depends(require_learning_surface)]
    current: dict[str, object] = {}

    async def fake_auth():
        return current.get("payload")

    app.dependency_overrides[require_auth] = fake_auth

    @app.get("/api/sessions", dependencies=guard)
    async def sessions():
        return {"ok": True}

    @app.get("/api/settings/llm-options", dependencies=guard)
    async def llm_options():
        return {"ok": True}

    @app.get("/api/plans/me", dependencies=guard)
    async def plans_me():
        return {"ok": True}

    @app.put("/api/settings/ui", dependencies=guard)
    async def put_ui():
        return {"ok": True}

    @app.get("/api/knowledge-bases", dependencies=guard)
    async def knowledge_bases():
        return {"ok": True}

    @app.get("/api/books", dependencies=guard)
    async def books():
        return {"ok": True}

    @app.get("/api/reading/materials", dependencies=guard)
    async def reading():
        return {"ok": True}

    @app.get("/api/memory", dependencies=guard)
    async def memory():
        return {"ok": True}

    @app.get("/api/skills", dependencies=guard)
    async def skills():
        return {"ok": True}

    @app.post("/api/voice/stt", dependencies=guard)
    async def stt():
        return {"ok": True}

    @app.post("/api/voice/tts", dependencies=guard)
    async def tts():
        return {"ok": True}

    @app.get("/api/system/status", dependencies=guard)
    async def system_status():
        return {"ok": True}

    @app.get("/api/capabilities/registered", dependencies=guard)
    async def capabilities_registered():
        return {"ok": True}

    @app.get("/api/settings/chat-attachments", dependencies=guard)
    async def chat_attachments():
        return {"ok": True}

    @app.get("/api/settings/tools", dependencies=guard)
    async def settings_tools():
        return {"ok": True}

    @app.get("/files/attachments/{session_id}/{attachment_id}/{filename:path}", dependencies=guard)
    async def attachment_preview(session_id: str, attachment_id: str, filename: str):
        return {"ok": True}

    @app.get("/files/outputs/{path:path}", dependencies=guard)
    async def output_file(path: str):
        return {"ok": True}

    @app.get("/api/sessions/{session_id}/ask-hint", dependencies=guard)
    async def ask_hint(session_id: str):
        return {"ok": True}

    @app.get("/api/dashboard/suggestions", dependencies=guard)
    async def dashboard_suggestions():
        return {"ok": True}

    # 学习中心四组：官方把它们和聊天放在同一个 "chat" 面里，学生只保留出题卡片的三条。
    hub_routes = [
        ("GET", "/api/mastery-paths/topics"),
        ("PUT", "/api/mastery-paths/topics/{path_id}/sources"),
        ("GET", "/api/calendar/events"),
        ("GET", "/api/task-board"),
        ("GET", "/api/task-board/events"),
        ("GET", "/api/question-notebook/entries"),
        ("POST", "/api/question-notebook/categories"),
        ("GET", "/api/question-notebook/practice/queue"),
        ("GET", "/api/question-notebook/entries/lookup/by-question"),
        ("POST", "/api/question-notebook/entries/upsert"),
        ("PATCH", "/api/question-notebook/entries/{entry_id}"),
        ("DELETE", "/api/question-notebook/entries/{entry_id}"),
        ("GET", "/api/question-notebook/stats"),
        ("GET", "/api/question-notebook/entries/{entry_id}"),
        ("POST", "/api/question-notebook/entries/categories/bulk"),
    ]
    for method, template in hub_routes:

        async def hub_route():
            return {"ok": True}

        app.add_api_route(template, hub_route, methods=[method], dependencies=guard)

    # 设置页自己的几条接口（``PUT /api/settings/ui`` 在上面）：官方同样放在学习账号的
    # "chat" 面里，学生没有设置页，一律拒绝。
    settings_page_routes = [
        ("GET", "/api/settings/display"),
        ("GET", "/api/settings/page-customization"),
        ("PUT", "/api/settings/page-customization/chat"),
        ("PUT", "/api/settings/page-customization/learning"),
        ("PUT", "/api/settings/draft"),
        ("DELETE", "/api/settings/draft"),
    ]
    for method, template in settings_page_routes:

        async def settings_page_route():
            return {"ok": True}

        app.add_api_route(template, settings_page_route, methods=[method], dependencies=guard)

    def as_payload(name: str):
        current["payload"] = tokens[f"{name}-token"]

    return TestClient(app), as_payload


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/sessions"),
        ("GET", "/api/settings/llm-options"),
        ("GET", "/api/plans/me"),
        # Read-only metadata the chat page needs to draw its modes and limits.
        ("GET", "/api/capabilities/registered"),
        ("GET", "/api/settings/chat-attachments"),
        # Their own photo, shown back in the conversation.
        ("GET", "/files/attachments/s1/a1/homework.jpg"),
        # 出题卡片记住学生自己的作答：读取、提交、补写追问会话和判题结果。
        ("GET", "/api/question-notebook/entries/lookup/by-question"),
        ("POST", "/api/question-notebook/entries/upsert"),
        ("PATCH", "/api/question-notebook/entries/7"),
        # 错题本页：列出自己的错题、删掉一条。
        ("GET", "/api/question-notebook/entries"),
        ("DELETE", "/api/question-notebook/entries/7"),
    ],
)
def test_student_can_reach_the_chat_surface(guarded_client, method, path):
    client, as_payload = guarded_client
    as_payload("xiaoming")

    assert client.request(method, path).status_code == 200


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/knowledge-bases"),
        ("GET", "/api/books"),
        ("GET", "/api/reading/materials"),
        ("GET", "/api/memory"),
        ("GET", "/api/skills"),
        ("GET", "/api/system/status"),
        ("POST", "/api/voice/stt"),
        ("POST", "/api/voice/tts"),
        # Model calls a student's points should not pay for.
        ("GET", "/api/sessions/s1/ask-hint"),
        ("GET", "/api/dashboard/suggestions"),
        ("GET", "/api/settings/tools"),
        # Only attachment previews are opened among the file routes.
        ("GET", "/files/outputs/report.pdf"),
        # 学习中心的四组接口同属官方的 "chat" 面，但学生没有这些页面。
        ("GET", "/api/mastery-paths/topics"),
        ("PUT", "/api/mastery-paths/topics/p1/sources"),
        ("GET", "/api/calendar/events"),
        ("GET", "/api/task-board"),
        ("GET", "/api/task-board/events"),
        # 错题本只放行：出题卡片的三条、错题本页的列表和删除；分类、统计、练习队列仍然拒绝。
        ("POST", "/api/question-notebook/categories"),
        ("GET", "/api/question-notebook/practice/queue"),
        ("GET", "/api/question-notebook/stats"),
        ("GET", "/api/question-notebook/entries/7"),
        ("POST", "/api/question-notebook/entries/categories/bulk"),
        # 设置页自己的接口：界面偏好、设置草稿、页面布局、正文字号行距。学生没有设置页。
        ("PUT", "/api/settings/ui"),
        ("PUT", "/api/settings/draft"),
        ("DELETE", "/api/settings/draft"),
        ("GET", "/api/settings/display"),
        ("GET", "/api/settings/page-customization"),
        ("PUT", "/api/settings/page-customization/chat"),
        ("PUT", "/api/settings/page-customization/learning"),
    ],
)
def test_student_is_denied_everything_else(guarded_client, method, path):
    client, as_payload = guarded_client
    as_payload("xiaoming")

    assert client.request(method, path).status_code == 403


def test_other_accounts_keep_their_access(guarded_client, student_app):
    client, as_payload = guarded_client
    _client, _admin, tokens, _create = student_app
    # ``admin`` is not a learning account either, so the guard waves it through.
    as_payload("admin")

    for path in (
        "/api/knowledge-bases",
        "/api/books",
        "/api/memory",
        "/api/sessions/s1/ask-hint",
        "/api/mastery-paths/topics",
        "/api/calendar/events",
        "/api/task-board",
        "/api/question-notebook/entries",
        "/api/settings/display",
        "/api/settings/page-customization",
    ):
        assert client.get(path).status_code == 200
    assert client.post("/api/voice/stt").status_code == 200
    assert client.put("/api/settings/ui").status_code == 200
    assert client.put("/api/settings/draft").status_code == 200
    assert tokens["admin-token"].role == "admin"


def test_student_websockets_are_limited_to_chat(student_app, monkeypatch):
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import ws_auth_failed, ws_require_auth
    from deeptutor.multi_user.context import reset_current_user

    _client, _admin, tokens, create_student = student_app
    create_student()
    monkeypatch.setattr(auth_router, "_install_request_workspace", lambda _ws: None)

    app = FastAPI()

    async def endpoint(ws: WebSocket):
        user_token = await ws_require_auth(ws)
        if user_token is ws_auth_failed:
            return
        await ws.accept()
        await ws.send_json({"ok": True})
        await ws.close()
        reset_current_user(user_token)

    app.add_api_websocket_route("/ws", endpoint)
    app.add_api_websocket_route("/ws/books", endpoint)
    app.add_api_websocket_route("/ws/knowledge-bases/{kb_name}/progress", endpoint)
    client = TestClient(app)

    with client.websocket_connect("/ws?token=xiaoming-token") as ws:
        assert ws.receive_json() == {"ok": True}

    for path in ("/ws/books", "/ws/knowledge-bases/kb/progress"):
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with client.websocket_connect(f"{path}?token=xiaoming-token"):
                pass
        assert exc_info.value.code == 4003

    with client.websocket_connect("/ws/books?token=admin-token") as ws:
        assert ws.receive_json() == {"ok": True}
    assert tokens["xiaoming-token"].role == "user"


# ---------------------------------------------------------------------------
# Routers mounted outside the learning policy
# ---------------------------------------------------------------------------

# A router mounted ``public`` or ``authenticated`` never runs
# ``require_learning_surface``, so the guard tests above (synthetic routes
# wrapped in it) say nothing about it. Every such router is accounted for in
# one of the two sets below; a new one has to be added to one of them, which is
# the moment to decide what a student may do there.
_OPEN_TO_STUDENTS = {
    # Sign-in, profile and password: the account's own business.
    "deeptutor.api.routers.auth:router",
    # Interface language and theme, read before anyone has signed in.
    "deeptutor.api.routers.settings:public_router",
    # WebSockets: ``ws_require_auth`` opens the chat socket and the
    # answer-judging socket for a student and closes every other one.
    "deeptutor.api.routers.unified_ws:router",
    "deeptutor.api.routers.quiz_judge:router",
    "deeptutor.api.routers.book:ws_router",
    "deeptutor.api.routers.knowledge:ws_router",
    "deeptutor.api.routers.mastery_path:ws_router",
    "deeptutor.api.routers.partners:ws_router",
    "deeptutor.api.routers.partner_groups:ws_router",
    "deeptutor.api.routers.question:ws_router",
}
# HTTP routers that refuse a student themselves (``require_non_student``).
_REFUSE_STUDENTS = {
    "deeptutor.api.routers.marginnote4:router",
    "deeptutor.api.routers.outputs:router",
    "deeptutor.api.routers.workspace:files_router",
    "deeptutor.api.routers.plugins:router",
    "deeptutor.api.routers.file_preview:router",
}
# The MarginNote add-on signs these with a device token instead of a login.
_DEVICE_TOKEN_ROUTES = {
    ("POST", "/api/marginnote4/sync"),
    ("POST", "/api/marginnote4/heartbeat"),
}


def test_every_router_outside_the_learning_policy_is_accounted_for():
    from deeptutor.modules.catalog import manifests

    mounted = {
        route["reference"]
        for module in manifests().values()
        for route in module["routes"]
        if route["auth"] in {"public", "authenticated"}
    }

    assert not mounted - _OPEN_TO_STUDENTS - _REFUSE_STUDENTS


@pytest.fixture
def outside_policy_client(student_app):
    """The routers a student must not use, mounted exactly as the app mounts them."""
    from deeptutor.api.module_routes import route_policies
    from deeptutor.api.router_loader import RouterLoader
    from deeptutor.modules.catalog import manifests

    _client, _admin, _tokens, create_student = student_app
    create_student()
    create_student("liming", preset="standard")

    app = FastAPI()
    loader = RouterLoader(app)
    policies = route_policies()
    for module in manifests().values():
        for route in module["routes"]:
            if route["reference"] in _REFUSE_STUDENTS:
                loader.include(
                    route["reference"],
                    **route["options"],
                    dependencies=policies[route["auth"]],
                )
    return TestClient(app, raise_server_exceptions=False)


def _bearer(name: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {name}-token"}


def _concrete(template: str) -> str:
    return re.sub(r"\{[^}]+\}", "x", template)


def _http_routes(app: FastAPI):
    """Every (method, path template) the app serves, from its OpenAPI document."""
    for template, operations in app.openapi()["paths"].items():
        for method in operations:
            if method.upper() in {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"}:
                yield method.upper(), template


def test_student_is_refused_on_every_route_outside_the_learning_policy(outside_policy_client):
    client = outside_policy_client
    routes = [row for row in _http_routes(client.app) if row not in _DEVICE_TOKEN_ROUTES]

    # The loop must not pass by covering nothing.
    assert len(routes) >= 20
    for method, template in routes:
        response = client.request(method, _concrete(template), headers=_bearer("xiaoming"))
        assert response.status_code == 403, (method, template, response.status_code)


def test_marginnote_device_routes_take_a_device_token_not_a_login(outside_policy_client):
    client = outside_policy_client

    for method, path in sorted(_DEVICE_TOKEN_ROUTES):
        response = client.request(method, path, headers=_bearer("xiaoming"), json={})
        assert response.status_code == 401, (method, path)


@pytest.mark.parametrize("name", ["admin", "liming"])
@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/files/outputs/report.pdf"),
        ("GET", "/api/marginnote4/status"),
        ("GET", "/api/marginnote4/devices"),
        ("GET", "/api/plugins/state"),
        ("GET", "/api/plugins/catalog"),
        ("GET", "/api/file-preview/pdf"),
    ],
)
def test_other_accounts_still_reach_those_routes(outside_policy_client, name, method, path):
    response = outside_policy_client.request(method, path, headers=_bearer(name))

    assert response.status_code not in {401, 403}, response.text


# ---------------------------------------------------------------------------
# Routers inside the learning policy, as mounted
# ---------------------------------------------------------------------------

# 学生走的是学习账号的 "chat" 面，官方每个版本都会往这个面里的路由器加新路由
# （v1.7.6 就给掌握路径加了一条写接口，学生立刻可以调）。下面把学生实际能打到的
# 路由逐条列出来：官方新增一条，这个测试就会失败，那一刻必须决定学生能不能用——
# 能用就加进 ``_STUDENT_REACHABLE``，不能用就加进 ``STUDENT_DENIED_ROUTES`` 或
# ``STUDENT_DENIED_PREFIXES``。

# ``main.py`` 自己挂在学习守卫后面、不经过模块清单的几个路由器。
_MOUNTED_BY_MAIN = {
    "deeptutor.api.routers.plans:router": {"prefix": "/api/plans", "tags": ["plans"]},
    "deeptutor.api.routers.courses:router": {"prefix": "/api/courses", "tags": ["courses"]},
    "deeptutor.api.routers.wechat:router": {"prefix": "/api/wechat", "tags": ["wechat"]},
    "deeptutor.api.routers.server_load:router": {
        "prefix": "/api/server-load",
        "tags": ["server-load"],
    },
}

# ``main.py`` 自己挂、不带任何登录守卫的路由器：家长凭链接口令看孩子的使用情况。它里面有哪些
# 路由、读到什么，由 ``tests/multi_user/test_parent_links.py`` 钉住（只有一条 GET，口令不对一律 404）。
_PUBLIC_BY_MAIN = {"deeptutor.api.routers.parent_view:router"}

_STUDENT_REACHABLE: set[tuple[str, str]] = {
    # 自己的对话：列表、搜索、读取、改名、整理、删除和回收站。
    ("GET", "/api/sessions"),
    ("GET", "/api/sessions/capabilities"),
    ("GET", "/api/sessions/recycle-bin"),
    ("GET", "/api/sessions/search"),
    ("POST", "/api/sessions/submission-replacement"),
    ("DELETE", "/api/sessions/{session_id}"),
    ("GET", "/api/sessions/{session_id}"),
    ("PATCH", "/api/sessions/{session_id}"),
    ("PUT", "/api/sessions/{session_id}/branch-selection"),
    ("DELETE", "/api/sessions/{session_id}/messages/{message_id}"),
    ("GET", "/api/sessions/{session_id}/messages/{message_id}/events"),
    ("POST", "/api/sessions/{session_id}/migrate-watching"),
    ("GET", "/api/sessions/{session_id}/organization"),
    ("PATCH", "/api/sessions/{session_id}/organization"),
    ("DELETE", "/api/sessions/{session_id}/purge"),
    ("POST", "/api/sessions/{session_id}/quiz-results"),
    ("PATCH", "/api/sessions/{session_id}/reply-language"),
    ("POST", "/api/sessions/{session_id}/restore"),
    ("GET", "/api/sessions/{session_id}/threads"),
    # 出题卡片记住学生自己的作答。
    ("GET", "/api/question-notebook/entries/lookup/by-question"),
    ("POST", "/api/question-notebook/entries/upsert"),
    ("PATCH", "/api/question-notebook/entries/{entry_id}"),
    # 错题本页：列出自己的错题、删掉一条。
    ("GET", "/api/question-notebook/entries"),
    ("DELETE", "/api/question-notebook/entries/{entry_id}"),
    # 聊天页自己要读的：模式、附件限制、模型选项、套餐额度。设置里只剩这两条读接口：
    # 界面偏好、设置草稿、页面布局、字号行距学生都没有页面去改，见 ``_SETTINGS_CHAT_PAGE_ROUTES``。
    ("GET", "/api/capabilities/registered"),
    ("GET", "/api/settings/chat-attachments"),
    ("GET", "/api/settings/llm-options"),
    ("GET", "/api/plans/me"),
    ("GET", "/api/plans/operations/{operation_id}"),
    ("GET", "/api/plans/operations/{operation_id}/settlement"),
    # 自己的微信机器人：绑定、状态、解绑（只有学生账号用得了，见 test_wechat_routes）。
    ("GET", "/api/wechat/me"),
    ("POST", "/api/wechat/bind"),
    ("GET", "/api/wechat/bind/{session_id}"),
    ("POST", "/api/wechat/bind/{session_id}/verify"),
    ("DELETE", "/api/wechat/bind/{session_id}"),
    ("DELETE", "/api/wechat/bots/{bot_id}"),
}


def _mounted_learning_routes() -> list[tuple[str, str, str]]:
    """``(guard, method, template)`` for every HTTP route a learning guard watches.

    Mounted the way the app does it: module routers with the policy their
    manifest declares, plus the routers ``main.py`` mounts by itself.
    """
    from deeptutor.api.module_routes import route_policies
    from deeptutor.api.router_loader import RouterLoader
    from deeptutor.modules.catalog import manifests

    policies = route_policies()
    mounts = [
        (route["reference"], route["options"], route["auth"])
        for module in manifests().values()
        for route in module["routes"]
        if route["auth"] in {"learning", "authenticated"}
    ]
    mounts += [(ref, options, "learning") for ref, options in _MOUNTED_BY_MAIN.items()]

    rows = []
    for reference, options, auth in mounts:
        app = FastAPI()
        RouterLoader(app).include(reference, **options, dependencies=policies[auth])
        rows.extend((auth, method, template) for method, template in _http_routes(app))
    return rows


def _student_passes(auth: str, method: str, template: str, student) -> bool:
    """Run the real guard of a route on a request for *template*, without its handler."""
    import asyncio
    from types import SimpleNamespace

    from fastapi import HTTPException
    from starlette.requests import Request

    from deeptutor.api.routers.auth import require_learning_surface, require_non_student

    guard = {"learning": require_learning_surface, "authenticated": require_non_student}[auth]
    scope = {
        "type": "http",
        "method": method,
        "path": _concrete(template),
        "query_string": b"",
        "headers": [],
        "route": SimpleNamespace(path=template),
    }
    try:
        asyncio.run(guard(Request(scope), student))
    except HTTPException as exc:
        assert exc.status_code == 403, (method, template, exc.status_code)
        return False
    return True


@pytest.fixture
def student_payload(student_app):
    _client, _admin, tokens, create_student = student_app
    create_student()
    return tokens["xiaoming-token"]


def test_every_router_main_mounts_by_itself_is_accounted_for():
    from deeptutor.api.main import _router_loader
    from deeptutor.modules.catalog import manifests

    manifest_refs = {
        route["reference"] for module in manifests().values() for route in module["routes"]
    }
    # ``modules:router`` 只列出模块清单，登录即可读，对学生没有可用的东西。
    unaccounted = set(_router_loader.records) - manifest_refs - set(_MOUNTED_BY_MAIN)
    assert unaccounted <= {"deeptutor.api.routers.modules:router"} | _PUBLIC_BY_MAIN, sorted(
        unaccounted
    )


def test_the_routes_a_student_can_reach_are_the_ones_listed(student_payload):
    rows = _mounted_learning_routes()
    reachable = {
        (method, template)
        for auth, method, template in rows
        if _student_passes(auth, method, template, student_payload)
    }

    # The comparison must not pass by mounting nothing.
    assert len(rows) >= 300 and reachable
    assert reachable - _STUDENT_REACHABLE == set(), (
        "A route a student can now call: decide whether a student may use it, then list it "
        "in _STUDENT_REACHABLE or refuse it in STUDENT_DENIED_ROUTES / STUDENT_DENIED_PREFIXES."
    )
    assert _STUDENT_REACHABLE - reachable == set(), "Listed as reachable but no longer is."


def test_the_learning_hub_stays_closed_to_a_student_as_mounted(student_payload):
    from deeptutor.multi_user.student_access import (
        STUDENT_DENIED_PREFIXES,
        STUDENT_MISTAKE_BOOK_ROUTES,
        STUDENT_QUIZ_ANSWER_ROUTES,
    )

    hub = [
        (auth, method, template)
        for auth, method, template in _mounted_learning_routes()
        if any(template == p or template.startswith(f"{p}/") for p in STUDENT_DENIED_PREFIXES)
    ]
    groups = {"/api/mastery-paths", "/api/calendar", "/api/task-board", "/api/question-notebook"}
    assert groups <= {p for _a, _m, t in hub for p in groups if t.startswith(p)}

    kept = {
        (method, template)
        for auth, method, template in hub
        if _student_passes(auth, method, template, student_payload)
    }
    # 上游把出题卡片用的路由改名或删掉时，这里要跟着改。
    assert kept == set(STUDENT_QUIZ_ANSWER_ROUTES) | set(STUDENT_MISTAKE_BOOK_ROUTES)


# 设置页自己的几条接口：官方放在学习账号的 "chat" 面里，学生没有设置页，聊天页也从不调用。
_SETTINGS_PAGE_ROUTES: set[tuple[str, str]] = {
    ("PUT", "/api/settings/ui"),
    ("PUT", "/api/settings/draft"),
    ("DELETE", "/api/settings/draft"),
    ("GET", "/api/settings/display"),
    ("GET", "/api/settings/page-customization"),
    ("PUT", "/api/settings/page-customization/chat"),
    ("PUT", "/api/settings/page-customization/learning"),
}
# 聊天页自己要读的两条设置：模型选项（没有可用模型时给学生提示）和附件限制（照片张数与大小）。
_SETTINGS_CHAT_PAGE_ROUTES: set[tuple[str, str]] = {
    ("GET", "/api/settings/llm-options"),
    ("GET", "/api/settings/chat-attachments"),
}


def test_the_settings_page_routes_are_closed_to_a_student_as_mounted(student_payload):
    rows = _mounted_learning_routes()
    # 官方改名或删掉其中一条时，这里要跟着改，而不是悄悄少测一条。
    assert _SETTINGS_PAGE_ROUTES | _SETTINGS_CHAT_PAGE_ROUTES <= {
        (method, template) for _auth, method, template in rows
    }

    settings_rows = [row for row in rows if row[2].startswith("/api/settings")]
    reachable = {
        (method, template)
        for auth, method, template in settings_rows
        if _student_passes(auth, method, template, student_payload)
    }
    # 学生在设置下面能打到的只有聊天页自己要读的两条。
    assert reachable == _SETTINGS_CHAT_PAGE_ROUTES


@pytest.mark.parametrize("preset", ["learner", "standard"])
def test_other_accounts_keep_the_settings_page_routes(student_app, make_user, preset):
    from deeptutor.multi_user.context import reset_current_user, set_current_user

    _client, _admin, tokens, create_student = student_app
    body = create_student("liming", preset=preset)
    token = set_current_user(make_user(body["user_id"], username="liming"))
    try:
        rows = [
            row for row in _mounted_learning_routes() if (row[1], row[2]) in _SETTINGS_PAGE_ROUTES
        ]
        assert len(rows) == len(_SETTINGS_PAGE_ROUTES)
        for auth, method, template in rows:
            assert _student_passes(auth, method, template, tokens["liming-token"]), (
                method,
                template,
            )
    finally:
        reset_current_user(token)


# ---------------------------------------------------------------------------
# 学生自己的账号页（auth 路由器里只要登录就能进的那几条）
# ---------------------------------------------------------------------------

# auth 路由器里只靠 ``require_auth`` 把门的路由：任何登录的账号都进得去，学生也一样。
# 学生的账号页只用到读资料和改密码；其余几条要么进了处理函数再看账号类型（学习者资料），
# 要么缺前提就用不了（设备心跳要设备凭据，会话交接要配置私有登录域名），要么只读
# （看头像图片，没有头像就是 404）。改头像的三条（改标记、传图、删图）学生没有入口，
# 已经换成 ``require_non_student``，不在这里。
# 官方在 auth 路由器里新增一条只用 ``require_auth`` 的路由时，下面的比较会失败：到那一刻
# 决定学生能不能用，能用就列进来，不能用就把它的依赖换成 ``require_non_student``。
_AUTH_ROUTES_FOR_ANY_SIGNED_IN_ACCOUNT: set[tuple[str, str]] = {
    ("GET", "/api/auth/profile"),
    ("PUT", "/api/auth/profile/password"),
    ("GET", "/api/auth/avatar/{user_id}"),
    ("GET", "/api/auth/profile/learner-profile"),
    ("PUT", "/api/auth/profile/learner-profile"),
    ("PUT", "/api/auth/profile/grade"),
    ("GET", "/api/auth/profile/parent-link"),
    # 自己的学习情况：处理函数里再核对是学生本人的账号。
    ("GET", "/api/auth/profile/learning-notes"),
    ("DELETE", "/api/auth/profile/learning-notes"),
    ("DELETE", "/api/auth/profile/learning-notes/{note_id}"),
    ("POST", "/api/auth/device/heartbeat"),
    ("POST", "/api/auth/session-handoff"),
}
# 学生没有入口、服务端也拒绝的三条：改头像标记、上传头像图片、删除头像图片。
_AVATAR_ROUTES: tuple[tuple[str, str], ...] = (
    ("PUT", "/api/auth/profile"),
    ("PUT", "/api/auth/profile/avatar"),
    ("DELETE", "/api/auth/profile/avatar"),
)
_PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def _signed_in_only_auth_routes() -> set[tuple[str, str]]:
    """auth 路由器里依赖了 ``require_auth``、却没有任何更严的守卫的路由。"""
    from fastapi.routing import APIRoute

    from deeptutor.api.routers import auth as auth_router

    def calls(dependant):
        for sub in dependant.dependencies:
            yield sub.call
            yield from calls(sub)

    stricter = {
        auth_router.require_admin,
        auth_router.require_learning_surface,
        auth_router.require_non_student,
    }
    rows: set[tuple[str, str]] = set()
    for route in auth_router.router.routes:
        if not isinstance(route, APIRoute):
            continue
        used = set(calls(route.dependant))
        if auth_router.require_auth in used and not used & stricter:
            rows |= {
                (method, f"/api/auth{route.path}") for method in route.methods - {"HEAD", "OPTIONS"}
            }
    return rows


def test_the_auth_routes_any_signed_in_account_reaches_are_the_ones_listed():
    found = _signed_in_only_auth_routes()

    # 比较不能靠什么都没找到而通过。
    assert found
    assert found - _AUTH_ROUTES_FOR_ANY_SIGNED_IN_ACCOUNT == set(), (
        "An auth route any signed-in account (a student too) can now call: decide whether a "
        "student may use it, then list it in _AUTH_ROUTES_FOR_ANY_SIGNED_IN_ACCOUNT or switch "
        "its dependency to require_non_student."
    )
    assert _AUTH_ROUTES_FOR_ANY_SIGNED_IN_ACCOUNT - found == set(), "Listed but no longer open."
    assert not set(_AVATAR_ROUTES) & found


def _try_every_avatar_route(client: TestClient, headers: dict[str, str]):
    return [
        client.put("/api/auth/profile", headers=headers, json={"avatar": "icon:leaf:teal"}),
        client.put(
            "/api/auth/profile/avatar",
            headers=headers,
            files={"file": ("photo.png", _PNG_BYTES, "image/png")},
        ),
        client.delete("/api/auth/profile/avatar", headers=headers),
    ]


def test_a_student_keeps_the_account_page_and_cannot_touch_the_avatar(student_app):
    from deeptutor.multi_user.identity import get_avatar_file, load_users

    client, _admin, _tokens, create_student = student_app
    body = create_student()
    headers = _bearer("xiaoming")

    # 账号页用到的：读自己的资料，改自己的密码。
    profile = client.get("/api/auth/profile", headers=headers)
    assert profile.status_code == 200
    assert profile.json()["username"] == "xiaoming"
    changed = client.put(
        "/api/auth/profile/password",
        headers=headers,
        json={"current_password": STUDENT_PASSWORD, "new_password": "student-password-2"},
    )
    assert changed.status_code == 200, changed.text

    # 头像没有入口：三条都在处理函数之前被拒，标记和图片文件都没有被写。
    refused = _try_every_avatar_route(client, headers)
    assert [response.status_code for response in refused] == [403, 403, 403]
    assert {response.json()["detail"] for response in refused} == {
        "This account cannot use this feature."
    }
    assert load_users()["xiaoming"]["avatar"] == ""
    assert get_avatar_file(body["user_id"]) is None


def test_the_other_open_auth_routes_give_a_student_nothing(student_app):
    client, _admin, _tokens, create_student = student_app
    create_student()
    headers = _bearer("xiaoming")

    # 学习者资料：进了处理函数，按账号类型拒绝。
    url = "/api/auth/profile/learner-profile"
    assert client.get(url, headers=headers).status_code == 403
    assert client.put(url, headers=headers, json={"age": 9}).status_code == 403
    # 设备心跳只服务设备凭据登录的会话，学生的登录没有。
    assert client.post("/api/auth/device/heartbeat", headers=headers).status_code == 400


@pytest.mark.parametrize(("name", "preset"), [("admin", None), ("liming", "standard")])
def test_other_accounts_still_change_their_avatar(student_app, name, preset):
    from deeptutor.multi_user.identity import get_avatar_file, load_users

    client, admin, tokens, create_student = student_app
    user_id = admin["id"] if name == "admin" else create_student(name, preset=preset)["user_id"]
    headers = _bearer(name)

    marker, upload, removal = _try_every_avatar_route(client, headers)

    assert marker.status_code == 200, marker.text
    assert upload.status_code == 200, upload.text
    assert removal.status_code == 200, removal.text
    # 最后一步删了图片，标记回到空。
    assert get_avatar_file(user_id) is None
    assert load_users()[name]["avatar"] == ""
    assert tokens[f"{name}-token"].user_id == user_id


# ---------------------------------------------------------------------------
# Tool surface of a student turn
# ---------------------------------------------------------------------------


def _turn_context(*, student: bool, **kwargs):
    from deeptutor.core.context import UnifiedContext
    from deeptutor.multi_user.student_access import STUDENT_TURN_FLAG

    return UnifiedContext(
        allowed_builtin_tools=["ask_user"] if student else None,
        metadata={STUDENT_TURN_FLAG: True} if student else {},
        **kwargs,
    )


def test_suppressed_tools_are_the_workspace_surface():
    """The list is spelled out here to keep ``multi_user`` free of agent imports."""
    from deeptutor.agents._shared.tool_composition import WORKSPACE_BASELINE_TOOLS
    from deeptutor.multi_user.student_access import STUDENT_SUPPRESSED_TOOLS

    assert set(STUDENT_SUPPRESSED_TOOLS) == {*WORKSPACE_BASELINE_TOOLS, "workspace_export"}


def test_tool_limits_apply_to_a_student_turn_only():
    from deeptutor.multi_user.student_access import (
        STUDENT_SUPPRESSED_TOOLS,
        is_student_turn,
        student_turn_tool_limits,
    )

    student = _turn_context(student=True)
    assert is_student_turn(student)
    assert student_turn_tool_limits(student) == ({"ask_user"}, STUDENT_SUPPRESSED_TOOLS)

    other = _turn_context(student=False)
    assert not is_student_turn(other)
    assert student_turn_tool_limits(other) == (None, ())
    assert student_turn_tool_limits(object()) == (None, ())


def test_a_student_turn_composes_ask_user_alone():
    from deeptutor.agents._shared.tool_composition import ToolMountFlags, compose_enabled_tools
    from deeptutor.multi_user.student_access import student_turn_tool_limits
    from deeptutor.tools.builtin import USER_TOGGLEABLE_TOOL_NAMES

    class _Registry:
        def get_enabled(self, names):
            return []

    flags = ToolMountFlags(has_memory=True, has_notebooks=True, has_deferred_tools=True)

    def compose(context):
        whitelist, suppressed = student_turn_tool_limits(context)
        return compose_enabled_tools(
            registry=_Registry(),
            requested_tools=[],
            optional_whitelist=list(USER_TOGGLEABLE_TOOL_NAMES),
            mount_flags=flags,
            builtin_whitelist=whitelist,
            suppressed=suppressed,
        )

    assert compose(_turn_context(student=True)) == ["ask_user"]
    # Everyone else keeps the workspace files and notes and the always-on tools.
    assert {"workspace_list", "write_note", "web_fetch", "ask_user"} <= set(
        compose(_turn_context(student=False))
    )


@pytest.mark.parametrize("language", ["zh", "en"])
def test_a_student_prompt_has_no_workspace_notes(language):
    from deeptutor.agents._shared.workspace_prompt import (
        workspace_system_note,
        workspace_turn_note,
    )
    from deeptutor.core.context import TurnRuntimeContext, WorkspaceRuntimeContext

    runtime = TurnRuntimeContext(
        workspace=WorkspaceRuntimeContext(
            workspace_id="ws",
            root="/private/root",
            output_dir="/private/root/outputs/chat/s/t",
            logical_output_dir="outputs/chat/s/t",
        )
    )

    student = _turn_context(student=True, runtime=runtime)
    assert workspace_system_note(student, language=language, allow_export=True) == ""
    assert workspace_turn_note(student, language=language) == ""

    other = _turn_context(student=False, runtime=runtime)
    assert "workspace_present" in workspace_system_note(other, language=language, allow_export=True)
    assert "outputs/chat/s/t" in workspace_turn_note(other, language=language)
