"""已经打开的聊天连接，在账号被删、被停用、被改密码之后不再收命令。

登录失效（见 test_account_session_revocation.py）只管得住新的 HTTP 请求。聊天走的是一条
长连接，连接那一刻看过一次令牌就不再看了：学生把账号借给同学、管理员重置密码之后，
同学手机上早就打开的那条连接仍然能继续提问。这里用真实的账号存储、真实的 JWT 和真实的
聊天连接处理函数（只把对话服务换成一个假的）验证：下一条命令被拒，连接以 4001 关闭。
"""

from __future__ import annotations

from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from starlette.websockets import WebSocketDisconnect

STUDENT_PASSWORD = "student-password-1"
PING = {"type": "ping", "protocol_version": "2.0"}


@pytest.fixture
def world(mu_isolated_root, monkeypatch):
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
    from deeptutor.api.routers.unified_ws import router as ws_router
    from deeptutor.multi_user.identity import save_user
    import deeptutor.services.auth as auth_service
    from deeptutor.services.auth import TokenPayload, hash_password
    from deeptutor.services.login_throttle import LOGIN_THROTTLE

    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "AUTH_SECRET", "unit-test-secret-not-used-anywhere")
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "POCKETBASE_ENABLED", False)
    monkeypatch.setattr(LOGIN_THROTTLE, "_entries", type(LOGIN_THROTTLE._entries)())
    # The workspace layer is not what this file is about.
    monkeypatch.setattr(auth_router, "_install_request_workspace", lambda _request: None)

    admin = save_user("admin", hash_password("admin-password-1"), role="admin")
    admin_payload = TokenPayload(username="admin", role="admin", user_id=admin["id"])

    app = FastAPI()
    app.state.application_container = SimpleNamespace(turns=SimpleNamespace())
    app.include_router(auth_router.router, prefix="/api/auth")
    app.include_router(ws_router)
    app.dependency_overrides[require_admin] = lambda: admin_payload

    client = TestClient(app)
    created = client.post(
        "/api/auth/users",
        json={"username": "xiaoming", "password": STUDENT_PASSWORD, "preset": "student"},
    )
    assert created.status_code == 201, created.text
    login = client.post(
        "/api/auth/login", json={"username": "xiaoming", "password": STUDENT_PASSWORD}
    )
    assert login.status_code == 200, login.text

    world = SimpleNamespace(client=client, token=client.cookies.get("dt_token"))
    assert world.token
    return world


def _expect_closed_with_4001(socket) -> None:
    with pytest.raises(WebSocketDisconnect) as closed:
        socket.send_json(PING)
        socket.receive_json()
    assert closed.value.code == 4001


def test_an_open_socket_keeps_working_while_the_login_is_valid(world):
    with world.client.websocket_connect(f"/ws?token={world.token}") as socket:
        for _ in range(3):
            socket.send_json(PING)
            assert socket.receive_json()["type"] == "pong"


def test_a_password_reset_closes_sockets_that_were_already_open(world):
    with world.client.websocket_connect(f"/ws?token={world.token}") as socket:
        socket.send_json(PING)
        assert socket.receive_json()["type"] == "pong"

        reset = world.client.put(
            "/api/auth/users/xiaoming/password", json={"new_password": "brand-new-password-2"}
        )
        assert reset.status_code == 200, reset.text

        _expect_closed_with_4001(socket)


def test_disabling_the_account_closes_its_open_sockets(world):
    with world.client.websocket_connect(f"/ws?token={world.token}") as socket:
        socket.send_json(PING)
        assert socket.receive_json()["type"] == "pong"

        disabled = world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
        assert disabled.status_code == 200, disabled.text

        _expect_closed_with_4001(socket)


def test_deleting_the_account_closes_its_open_sockets(world):
    with world.client.websocket_connect(f"/ws?token={world.token}") as socket:
        socket.send_json(PING)
        assert socket.receive_json()["type"] == "pong"

        assert world.client.delete("/api/auth/users/xiaoming").status_code == 200

        _expect_closed_with_4001(socket)


def test_the_cookie_works_as_well_as_the_query_token(world):
    # Browsers reach the socket with the cookie; the query token is for tools.
    world.client.cookies.set("dt_token", world.token)
    with world.client.websocket_connect("/ws") as socket:
        socket.send_json(PING)
        assert socket.receive_json()["type"] == "pong"

        world.client.put(
            "/api/auth/users/xiaoming/password", json={"new_password": "brand-new-password-2"}
        )
        _expect_closed_with_4001(socket)
