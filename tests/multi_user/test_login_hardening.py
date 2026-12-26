"""登录口的几处加固：不泄露用户名是否存在、不堵住事件循环、并发猜密码也受限次、
改密码处的"当前密码"同样限次、过长的密码给出明确拒绝而不是 500。

全部走真实的账号存储、真实的认证路由和真实的 bcrypt；只有管理员身份靠依赖覆盖。
"""

from __future__ import annotations

import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx
import pytest

STUDENT_PASSWORD = "student-password-1"


@pytest.fixture
def world(mu_isolated_root, monkeypatch):
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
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

    client = TestClient(app)
    created = client.post(
        "/api/auth/users",
        json={"username": "xiaoming", "password": STUDENT_PASSWORD, "preset": "student"},
    )
    assert created.status_code == 201, created.text

    class World:
        pass

    w = World()
    w.app = app
    w.client = client
    w.service = auth_service
    w.router = auth_router
    return w


def _count_password_checks(world, monkeypatch) -> list[str]:
    calls: list[str] = []
    real = world.service.verify_password

    def counting(plain, hashed):
        calls.append(plain)
        return real(plain, hashed)

    monkeypatch.setattr(world.service, "verify_password", counting)
    return calls


# ---------------------------------------------------------------------------
# 用户名是否存在，不能靠登录耗时看出来
# ---------------------------------------------------------------------------


def test_an_unknown_username_costs_one_password_check_like_a_wrong_password(world, monkeypatch):
    calls = _count_password_checks(world, monkeypatch)

    assert world.service.authenticate("nobody-here", "whatever-1") is None
    assert len(calls) == 1

    calls.clear()
    assert world.service.authenticate("xiaoming", "not-the-password") is None
    assert len(calls) == 1


def test_an_unknown_username_still_gets_the_same_answer(world):
    unknown = world.client.post(
        "/api/auth/login", json={"username": "nobody-here", "password": "whatever-1"}
    )
    wrong = world.client.post(
        "/api/auth/login", json={"username": "xiaoming", "password": "not-the-password"}
    )
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json()
    assert unknown.headers["cache-control"] == wrong.headers["cache-control"] == "no-store"


def test_pocketbase_login_uses_the_same_cooldown_and_clears_it_on_success(world, monkeypatch):
    from deeptutor.services.auth import TokenPayload
    from deeptutor.services.login_throttle import LoginThrottle

    throttle = LoginThrottle(max_failures=2, lockout_seconds=90, clock=lambda: 1000.0)
    monkeypatch.setattr(world.router, "LOGIN_THROTTLE", throttle)
    monkeypatch.setattr(world.router, "POCKETBASE_ENABLED", True)
    results = iter(
        [None, (TokenPayload(username="learner", role="user"), "test-token"), None, None]
    )
    monkeypatch.setattr(world.router, "authenticate_pb", lambda *_: next(results))

    def sign_in(email):
        return world.client.post("/api/auth/login", json={"username": email, "password": "test"})

    email = "learner@example.test"
    assert sign_in(email).status_code == 401
    assert sign_in(email).status_code == 200
    assert sign_in(email).status_code == 401
    assert sign_in(email.upper()).status_code == 401
    limited = sign_in(email)
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "90"
    assert limited.headers["cache-control"] == "no-store"


# ---------------------------------------------------------------------------
# bcrypt 不占着事件循环；同时到的猜测也要受限次
# ---------------------------------------------------------------------------


def test_the_password_check_runs_off_the_event_loop(world, monkeypatch):
    where: list[bool] = []
    real = world.router.authenticate

    def spy(username, password):
        try:
            asyncio.get_running_loop()
            where.append(True)
        except RuntimeError:
            where.append(False)
        return real(username, password)

    monkeypatch.setattr(world.router, "authenticate", spy)
    response = world.client.post(
        "/api/auth/login", json={"username": "xiaoming", "password": STUDENT_PASSWORD}
    )
    assert response.status_code == 200, response.text
    assert where == [False]


async def _post_login(client: httpx.AsyncClient, password: str) -> int:
    response = await client.post(
        "/api/auth/login", json={"username": "xiaoming", "password": password}
    )
    return response.status_code


@pytest.mark.asyncio
async def test_guesses_sent_at_the_same_moment_are_still_limited(world, monkeypatch):
    from deeptutor.services.login_throttle import MAX_FAILURES

    calls = _count_password_checks(world, monkeypatch)
    transport = httpx.ASGITransport(app=world.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        statuses = await asyncio.gather(
            *[_post_login(client, f"wrong-guess-{n}") for n in range(MAX_FAILURES * 3)]
        )

    # Every guess that got past the limit took its place first, so no more than
    # the limit ever reached the password check, however many arrived at once.
    assert statuses.count(401) == MAX_FAILURES
    assert statuses.count(429) == MAX_FAILURES * 2
    assert len(calls) == MAX_FAILURES


def test_a_correct_sign_in_is_not_charged_against_the_limit(world):
    from deeptutor.services.login_throttle import MAX_FAILURES

    def login(password):
        return world.client.post(
            "/api/auth/login", json={"username": "xiaoming", "password": password}
        ).status_code

    for _ in range(MAX_FAILURES - 1):
        assert login("wrong-guess") == 401
    assert login(STUDENT_PASSWORD) == 200
    # The count started over: another full round of mistakes is still allowed.
    for _ in range(MAX_FAILURES - 1):
        assert login("wrong-guess") == 401
    assert login(STUDENT_PASSWORD) == 200


def test_a_right_password_on_a_disabled_account_is_not_charged_either(world):
    from deeptutor.services.login_throttle import MAX_FAILURES

    disabled = world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
    assert disabled.status_code == 200
    for _ in range(MAX_FAILURES + 2):
        response = world.client.post(
            "/api/auth/login", json={"username": "xiaoming", "password": STUDENT_PASSWORD}
        )
        assert response.status_code == 403


# ---------------------------------------------------------------------------
# 改密码处的"当前密码"也要限次
# ---------------------------------------------------------------------------


def _signed_in(world) -> TestClient:
    other = TestClient(world.app)
    response = other.post(
        "/api/auth/login", json={"username": "xiaoming", "password": STUDENT_PASSWORD}
    )
    assert response.status_code == 200, response.text
    return other


def _change(client: TestClient, current: str, new: str = "another-password-3"):
    return client.put(
        "/api/auth/profile/password", json={"current_password": current, "new_password": new}
    )


def test_guessing_the_current_password_with_a_borrowed_session_is_limited(world):
    from deeptutor.services.login_throttle import MAX_FAILURES

    borrowed = _signed_in(world)
    for _ in range(MAX_FAILURES):
        assert _change(borrowed, "wrong-guess").status_code == 400

    locked = _change(borrowed, "wrong-guess")
    assert locked.status_code == 429
    assert int(locked.headers["Retry-After"]) > 0
    # Even the right current password waits out the lock, which is the point.
    assert _change(borrowed, STUDENT_PASSWORD).status_code == 429

    # The owner's own sign-in is a different counter and keeps working.
    assert (
        world.client.post(
            "/api/auth/login", json={"username": "xiaoming", "password": STUDENT_PASSWORD}
        ).status_code
        == 200
    )


def test_changing_the_password_normally_still_works_after_a_few_typos(world):
    borrowed = _signed_in(world)
    for _ in range(3):
        assert _change(borrowed, "typo").status_code == 400
    assert _change(borrowed, STUDENT_PASSWORD).status_code == 200
    # The old password no longer signs in and the new one does.
    assert (
        world.client.post(
            "/api/auth/login", json={"username": "xiaoming", "password": STUDENT_PASSWORD}
        ).status_code
        == 401
    )
    assert (
        world.client.post(
            "/api/auth/login", json={"username": "xiaoming", "password": "another-password-3"}
        ).status_code
        == 200
    )


# ---------------------------------------------------------------------------
# bcrypt 只看密码的前 72 个字节
# ---------------------------------------------------------------------------


def _create(world, username: str, password: str):
    return world.client.post(
        "/api/auth/users", json={"username": username, "password": password, "preset": "student"}
    )


def test_a_password_bcrypt_would_refuse_gets_a_clear_422_not_a_500(world):
    assert _create(world, "ascii-72", "a" * 72).status_code == 201
    assert _create(world, "ascii-73", "a" * 73).status_code == 422
    # Three bytes per Chinese character: 24 fit, 25 do not.
    assert _create(world, "zh-24", "密" * 24).status_code == 201
    assert _create(world, "zh-25", "密" * 25).status_code == 422


def test_the_72_byte_limit_applies_to_resets_and_to_changes_too(world):
    reset = world.client.put("/api/auth/users/xiaoming/password", json={"new_password": "b" * 73})
    assert reset.status_code == 422
    accepted = world.client.put(
        "/api/auth/users/xiaoming/password", json={"new_password": "b" * 72}
    )
    assert accepted.status_code == 200

    owner = TestClient(world.app)
    signed_in = owner.post("/api/auth/login", json={"username": "xiaoming", "password": "b" * 72})
    assert signed_in.status_code == 200
    assert _change(owner, "b" * 72, "c" * 73).status_code == 422
    assert _change(owner, "b" * 72, "c" * 72).status_code == 200


def test_a_long_password_at_sign_in_is_just_wrong(world):
    response = world.client.post(
        "/api/auth/login", json={"username": "xiaoming", "password": "x" * 500}
    )
    assert response.status_code == 401


def test_csv_import_reports_a_too_long_password_on_its_row(world):
    csv_text = "username,password,preset\nlong-one,%s,student\nfine-one,%s,student\n" % (
        "p" * 80,
        "p" * 20,
    )
    response = world.client.post(
        "/api/auth/users/import",
        files={"file": ("users.csv", csv_text.encode(), "text/csv")},
    )
    assert response.status_code == 200, response.text
    rows = {row["username"]: row for row in response.json()["results"]}
    assert rows["long-one"]["ok"] is False
    assert "72" in rows["long-one"]["error"]
    assert rows["fine-one"]["ok"] is True
