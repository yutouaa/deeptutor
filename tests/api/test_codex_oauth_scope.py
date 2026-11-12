"""套餐部署的 Codex OAuth 配置权限。

管理员保留本人 OAuth 生命周期；学生和 partner 必须在服务调用前被拒绝。
owner 范围仍约束凭据、模型目录和回调，不赋予学生配置权限。
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.api.routers import settings as settings_router
from deeptutor.multi_user.models import CurrentUser, UserScope
from deeptutor.services.partners.scope import PARTNER_USER_PREFIX

CODEX_ROUTES = [
    ("post", "/api/settings/providers/openai-codex/oauth/start"),
    ("get", "/api/settings/providers/openai-codex/oauth/status"),
    ("post", "/api/settings/providers/openai-codex/oauth/cancel"),
    ("post", "/api/settings/providers/openai-codex/oauth/logout"),
    ("post", "/api/settings/providers/openai-codex/models/refresh"),
]


class _Service:
    """Stand-in for the per-owner ``CodexOAuthService``."""

    def __init__(self) -> None:
        self.calls: list[str] = []

    async def start_login(self) -> dict[str, Any]:
        self.calls.append("start")
        return {"operation_id": "op-1"}

    def public_status(self) -> dict[str, Any]:
        self.calls.append("status")
        return {"connection": "disconnected"}

    async def cancel_login(self) -> dict[str, Any]:
        self.calls.append("cancel")
        return {"connection": "disconnected"}

    async def logout(self) -> dict[str, Any]:
        self.calls.append("logout")
        return {"connection": "disconnected"}

    async def refresh_models(self) -> dict[str, Any]:
        self.calls.append("refresh")
        return {"connection": "connected"}

    async def complete_login_with_callback_url(self, callback_url: str) -> dict[str, Any]:
        self.calls.append("complete")
        return {"connection": "connected"}

    async def set_reasoning_effort(
        self,
        model: str,
        reasoning_effort: str | None,
    ) -> dict[str, Any]:
        self.calls.append(f"reasoning:{model}:{reasoning_effort}")
        return {"connection": "connected"}


def _user(uid: str, *, role: str, root) -> CurrentUser:
    return CurrentUser(
        id=uid,
        username=uid,
        role=role,
        scope=UserScope(kind="user", user_id=uid, root=root),
    )


@pytest.fixture
def client(tmp_path, monkeypatch) -> tuple[TestClient, _Service, dict[str, CurrentUser]]:
    service = _Service()
    monkeypatch.setattr(settings_router, "get_codex_oauth_service", lambda: service)
    current: dict[str, CurrentUser] = {
        "user": _user("u_alice", role="user", root=tmp_path / "alice")
    }
    monkeypatch.setattr(settings_router, "get_current_user", lambda: current["user"])

    app = FastAPI()
    app.include_router(settings_router.router, prefix="/api/settings")
    return TestClient(app), service, current


@pytest.mark.parametrize(("method", "path"), CODEX_ROUTES)
def test_an_ordinary_user_cannot_drive_codex_configuration(client, method, path) -> None:
    test_client, service, _current = client

    response = getattr(test_client, method)(path)

    assert response.status_code == 403
    assert service.calls == []


@pytest.mark.parametrize(
    ("model", "reasoning_effort"),
    [("gpt-5.6-sol", "high"), ("gpt-5.6-luna", "none")],
)
def test_an_ordinary_user_cannot_set_codex_reasoning_effort(
    client,
    model: str,
    reasoning_effort: str,
) -> None:
    test_client, service, _current = client

    response = test_client.post(
        "/api/settings/providers/openai-codex/models/reasoning-effort",
        json={"model": model, "reasoning_effort": reasoning_effort},
    )

    assert response.status_code == 403
    assert service.calls == []


@pytest.mark.parametrize(("method", "path"), CODEX_ROUTES)
def test_admin_codex_lifecycle_is_retained(client, tmp_path, method, path):
    test_client, service, current = client
    current["user"] = _user("local-admin", role="admin", root=tmp_path)
    response = getattr(test_client, method)(path)
    assert response.status_code == 200
    assert service.calls == [path.rsplit("/", 1)[-1]]


@pytest.mark.parametrize("actor", ["student", "partner", "admin"])
def test_manual_callback_completion_keeps_the_same_configuration_gate(
    client, tmp_path, actor: str
) -> None:
    test_client, service, current = client
    if actor == "admin":
        current["user"] = _user("local-admin", role="admin", root=tmp_path / "admin")
    elif actor == "partner":
        current["user"] = _user(
            f"{PARTNER_USER_PREFIX}ada", role="user", root=tmp_path / "partner-ada"
        )

    response = test_client.post(
        "/api/settings/providers/openai-codex/oauth/complete",
        json={"callback_url": "http://localhost/callback?code=fixture-code&state=fixture-state"},
    )

    assert response.status_code == (200 if actor == "admin" else 403)
    assert service.calls == (["complete"] if actor == "admin" else [])


@pytest.mark.parametrize(("method", "path"), CODEX_ROUTES)
def test_a_partner_is_refused(client, tmp_path, method, path) -> None:
    """A partner inherits its owner's login at call time; letting it in here
    would let it sign that person out."""
    test_client, service, current = client
    current["user"] = _user(f"{PARTNER_USER_PREFIX}ada", role="user", root=tmp_path / "partner-ada")

    response = getattr(test_client, method)(path)

    assert response.status_code == 403
    assert service.calls == []


def test_a_partner_cannot_change_their_owners_reasoning_effort(client, tmp_path) -> None:
    test_client, service, current = client
    current["user"] = _user(f"{PARTNER_USER_PREFIX}ada", role="user", root=tmp_path / "partner-ada")

    response = test_client.post(
        "/api/settings/providers/openai-codex/models/reasoning-effort",
        json={"model": "gpt-5.6-sol", "reasoning_effort": "high"},
    )

    assert response.status_code == 403
    assert service.calls == []
