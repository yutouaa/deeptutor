"""登录的生命周期：删号、重置密码、停用后旧登录立刻失效，登录失败限次。

全部用真实的账号存储、真实的 JWT 和真实的认证路由；只有管理员身份靠依赖覆盖，
因为这里要验证的是"学生手里的旧 cookie"，不是管理员怎么登录。
"""

from __future__ import annotations

import json

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
import pytest

STUDENT_PASSWORD = "student-password-1"


@pytest.fixture
def world(mu_isolated_root, monkeypatch):
    """An admin and one student behind the real auth router and the real surface guard."""
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin, require_learning_surface
    from deeptutor.multi_user.identity import save_user
    import deeptutor.services.auth as auth_service
    from deeptutor.services.auth import TokenPayload, hash_password
    from deeptutor.services.login_throttle import LOGIN_THROTTLE

    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "AUTH_SECRET", "unit-test-secret-not-used-anywhere")
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "POCKETBASE_ENABLED", False)
    monkeypatch.setattr(LOGIN_THROTTLE, "_entries", type(LOGIN_THROTTLE._entries)())

    admin = save_user("admin", hash_password("admin-password-1"), role="admin")
    admin_payload = TokenPayload(username="admin", role="admin", user_id=admin["id"])

    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")
    app.dependency_overrides[require_admin] = lambda: admin_payload
    guard = [Depends(require_learning_surface)]

    @app.get("/api/sessions", dependencies=guard)
    async def sessions():
        return {"ok": True}

    @app.get("/api/knowledge-bases", dependencies=guard)
    async def knowledge_bases():
        return {"ok": True}

    client = TestClient(app)
    created = client.post(
        "/api/auth/users",
        json={"username": "xiaoming", "password": STUDENT_PASSWORD, "preset": "student"},
    )
    assert created.status_code == 201, created.text

    class World:
        pass

    w = World()
    w.client = client
    w.router = auth_router
    w.service = auth_service
    w.student_id = created.json()["user_id"]
    w.admin_id = admin["id"]
    w.root = mu_isolated_root

    def login(password: str = STUDENT_PASSWORD, username: str = "xiaoming"):
        return client.post("/api/auth/login", json={"username": username, "password": password})

    def bearer(token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    def student_token() -> str:
        response = login()
        assert response.status_code == 200, response.text
        return client.cookies.get("dt_token")

    w.login = login
    w.bearer = bearer
    w.student_token = student_token
    return w


def _status(world, token: str, path: str = "/api/sessions") -> int:
    # A fresh client per call: the shared one carries the cookie of the last login.
    with TestClient(world.client.app) as fresh:
        return fresh.get(path, headers=world.bearer(token)).status_code


# ---------------------------------------------------------------------------
# 删号
# ---------------------------------------------------------------------------


def test_a_login_works_while_the_account_exists(world):
    token = world.student_token()
    assert _status(world, token) == 200
    # 学生守卫照常生效：知识库对学生是 403。
    assert _status(world, token, "/api/knowledge-bases") == 403


def test_deleting_the_account_ends_its_logins(world):
    token = world.student_token()
    assert world.client.delete("/api/auth/users/xiaoming").status_code == 200
    # 以前的实现里这里仍是 200，而且不再被当作学生，连学生守卫都不生效。
    assert _status(world, token) == 401
    assert _status(world, token, "/api/knowledge-bases") == 401


def test_a_username_given_to_someone_else_does_not_inherit_old_logins(world):
    old_token = world.student_token()
    assert world.client.delete("/api/auth/users/xiaoming").status_code == 200
    again = world.client.post(
        "/api/auth/users",
        json={"username": "xiaoming", "password": STUDENT_PASSWORD, "preset": "student"},
    )
    assert again.status_code == 201
    assert _status(world, old_token) == 401
    assert _status(world, world.student_token()) == 200


# ---------------------------------------------------------------------------
# 重置密码、自己改密码
# ---------------------------------------------------------------------------


def test_an_admin_password_reset_ends_the_old_logins_and_unlocks_the_account(world):
    old_token = world.student_token()
    reset = world.client.put(
        "/api/auth/users/xiaoming/password", json={"new_password": "brand-new-pass-9"}
    )
    assert reset.status_code == 200
    assert _status(world, old_token) == 401
    assert world.login().status_code == 401  # 旧密码不再能登录
    fresh = world.login("brand-new-pass-9")
    assert fresh.status_code == 200
    assert fresh.json()["must_change_password"] is True
    assert _status(world, world.client.cookies.get("dt_token")) == 200


def test_changing_your_own_password_keeps_this_browser_signed_in_and_ends_the_others(world):
    other_device = world.student_token()
    browser = world.student_token()
    changed = world.client.put(
        "/api/auth/profile/password",
        headers=world.bearer(browser),
        json={"current_password": STUDENT_PASSWORD, "new_password": "brand-new-pass-9"},
    )
    assert changed.status_code == 200, changed.text
    # 响应带回新的 cookie，当前这台设备继续可用。
    refreshed = changed.cookies.get("dt_token")
    assert refreshed
    assert _status(world, refreshed) == 200
    # 改密码之前签发的登录全部作废。
    assert _status(world, browser) == 401
    assert _status(world, other_device) == 401


def test_token_version_survives_loading_and_resaving_the_account(world):
    from deeptutor.multi_user.identity import load_users, save_user

    world.client.put("/api/auth/users/xiaoming/password", json={"new_password": "brand-new-pass-9"})
    users_file = world.root / "data" / "system" / "auth" / "users.json"
    assert json.loads(users_file.read_text(encoding="utf-8"))["xiaoming"]["token_version"] == 1
    # 读一遍会把记录规范化，不能把计数丢掉。
    assert load_users()["xiaoming"]["token_version"] == 1
    # 重新保存同名账号也不能让被作废的登录复活。
    save_user("xiaoming", "$2b$12$replaced")
    assert load_users()["xiaoming"]["token_version"] == 1


def test_accounts_that_never_had_a_login_revoked_are_not_rewritten(world):
    users_file = world.root / "data" / "system" / "auth" / "users.json"
    before = users_file.read_text(encoding="utf-8")
    from deeptutor.multi_user.identity import load_users

    load_users()
    assert "token_version" not in json.loads(before)["xiaoming"]
    assert users_file.read_text(encoding="utf-8") == before


# ---------------------------------------------------------------------------
# 停用 / 启用
# ---------------------------------------------------------------------------


def test_a_disabled_account_is_refused_at_sign_in_and_loses_its_logins(world):
    token = world.student_token()
    off = world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
    assert off.status_code == 200
    assert off.json() == {"ok": True, "username": "xiaoming", "disabled": True}
    assert _status(world, token) == 401
    refused = world.login()
    assert refused.status_code == 403
    assert "disabled" in refused.json()["detail"].lower()
    # 密码输错时不泄露账号状态：还是普通的 401。
    assert world.login("not-the-password").status_code == 401


def test_a_restored_account_signs_in_again_with_its_data_intact(world):
    world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
    on = world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": False})
    assert on.status_code == 200
    assert _status(world, world.student_token()) == 200


def test_the_administrator_and_unknown_accounts_cannot_be_disabled(world):
    assert (
        world.client.put("/api/auth/users/admin/disabled", json={"disabled": True}).status_code
        == 400
    )
    assert (
        world.client.put("/api/auth/users/nobody/disabled", json={"disabled": True}).status_code
        == 404
    )


def test_the_disabled_flag_shows_up_in_the_user_list(world):
    world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
    users = {user["username"]: user for user in world.client.get("/api/auth/users").json()}
    assert users["xiaoming"]["disabled"] is True
    assert users["admin"]["disabled"] is False


# ---------------------------------------------------------------------------
# 登录失败限次
# ---------------------------------------------------------------------------


def test_repeated_wrong_passwords_lock_the_username_for_a_while(world):
    from deeptutor.services import login_throttle

    for _ in range(login_throttle.MAX_FAILURES):
        assert world.login("wrong-password").status_code == 401
    locked = world.login()  # 连正确密码也要等
    assert locked.status_code == 429
    assert int(locked.headers["Retry-After"]) > 0
    assert locked.json()["detail"].startswith("Too many failed sign-in attempts. Try again in")
    # 别的账号不受影响。
    assert world.login("admin-password-1", username="admin").status_code == 200


def test_a_right_password_resets_the_count(world):
    from deeptutor.services import login_throttle

    for _ in range(login_throttle.MAX_FAILURES - 1):
        assert world.login("wrong-password").status_code == 401
    assert world.login().status_code == 200
    for _ in range(login_throttle.MAX_FAILURES - 1):
        assert world.login("wrong-password").status_code == 401
    assert world.login().status_code == 200


def test_an_admin_reset_lifts_the_lock(world):
    from deeptutor.services import login_throttle

    for _ in range(login_throttle.MAX_FAILURES):
        world.login("wrong-password")
    assert world.login().status_code == 429
    world.client.put("/api/auth/users/xiaoming/password", json={"new_password": "brand-new-pass-9"})
    assert world.login("brand-new-pass-9").status_code == 200


# ---------------------------------------------------------------------------
# 管理员操作留痕
# ---------------------------------------------------------------------------


def test_admin_account_actions_are_audited(world):
    world.client.put("/api/auth/users/xiaoming/password", json={"new_password": "brand-new-pass-9"})
    world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
    world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": False})
    world.client.delete("/api/auth/users/xiaoming")
    audit_file = world.root / "data" / "system" / "audit" / "usage.jsonl"
    actions = [
        json.loads(line)["action"] for line in audit_file.read_text(encoding="utf-8").splitlines()
    ]
    assert actions == [
        "user_create",
        "user_password_reset",
        "user_disable",
        "user_enable",
        "user_delete",
    ]
    # 记录里有操作对象，但没有密码。
    assert "brand-new-pass-9" not in audit_file.read_text(encoding="utf-8")
