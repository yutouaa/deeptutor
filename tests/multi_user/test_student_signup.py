"""学生自助注册：后台三档开关、邀请码、套餐自动开通。

注册页对着真实的账号库、真实的认证路由、真实的 bcrypt 和真实的套餐账本；
只有管理员身份靠依赖覆盖，套餐目录用离线夹具。
"""

from __future__ import annotations

import json
import os

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.multi_user import signup as signup_store
from deeptutor.multi_user.signup import SignupError
from tests.services.plans.conftest import install_price_catalog, make_priced_payload

PASSWORD = "student-password-1"


# ---------------------------------------------------------------------------
# 夹具
# ---------------------------------------------------------------------------


@pytest.fixture
def world(mu_isolated_root, monkeypatch):
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
    from deeptutor.multi_user.identity import save_user
    import deeptutor.services.auth as auth_service
    from deeptutor.services.auth import TokenPayload, hash_password
    from deeptutor.services.login_throttle import LOGIN_THROTTLE, SIGNUP_CODE_THROTTLE
    import deeptutor.services.plans.store as store_module
    from deeptutor.services.plans.store import PlanStore

    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "AUTH_SECRET", "unit-test-secret-not-used-anywhere")
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "POCKETBASE_ENABLED", False)
    # 测试客户端走 http，带 Secure 的 cookie 不会被送回来。
    monkeypatch.setattr(auth_router, "_SECURE", False)
    monkeypatch.setattr(auth_router, "_SAMESITE", "lax")
    monkeypatch.setattr(LOGIN_THROTTLE, "_entries", type(LOGIN_THROTTLE._entries)())
    monkeypatch.setattr(SIGNUP_CODE_THROTTLE, "_entries", type(SIGNUP_CODE_THROTTLE._entries)())

    clock = [1_800_000_000.0]
    plans = PlanStore(
        mu_isolated_root / "data" / "system" / "plans.sqlite3", clock=lambda: clock[0]
    )
    monkeypatch.setattr(store_module, "get_plan_store", lambda: plans)
    install_price_catalog(monkeypatch)

    admin = save_user("admin", hash_password("admin-password-1"), role="admin")
    admin_payload = TokenPayload(username="admin", role="admin", user_id=admin["id"])

    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")

    class World:
        pass

    w = World()
    w.app = app
    w.client = TestClient(app)
    w.router = auth_router
    w.plans = plans
    w.admin_payload = admin_payload
    w.require_admin = require_admin

    def as_admin():
        app.dependency_overrides[require_admin] = lambda: admin_payload

    w.as_admin = as_admin

    def not_admin():
        app.dependency_overrides.pop(require_admin, None)

    w.not_admin = not_admin

    def fresh_client() -> TestClient:
        return TestClient(app)

    w.fresh_client = fresh_client

    def plan_template(name="学生月卡", **extra):
        payload = {
            "operation_id": f"save-{name}",
            "kind": "plan",
            "name": name,
            "enabled": True,
            "level": 1,
            "total_points": "0.000100",
            "weekly_points": "0.000008",
            "duration_days": 30,
            "grant_points": None,
            "models": [
                {
                    "profile_id": "p",
                    "model_id": "m",
                    "meter_id": "openai_text_v1",
                    "rates": {"input": "1", "output": "1"},
                }
            ],
            "price": None,
            "currency": "CNY",
            **extra,
        }
        return plans.save_template("admin", make_priced_payload(plans, "admin", payload))

    w.plan_template = plan_template

    def make_code(plan=None, **fields):
        """用后台接口造码：套餐名是接口查模板后存进去的，直接写存储不会有。"""
        body = dict(fields)
        if plan is not None:
            body["plan"] = {"template_id": plan["template_id"], "version": plan["version"]}
        app.dependency_overrides[require_admin] = lambda: admin_payload
        try:
            created = w.client.post("/api/auth/signup/invites", json=body)
        finally:
            app.dependency_overrides.pop(require_admin, None)
        assert created.status_code == 201, created.text
        return created.json()["code"]

    w.make_code = make_code

    def signup(client=None, username="xiaoming", password=PASSWORD, invite_code=None):
        body = {"username": username, "password": password}
        if invite_code is not None:
            body["invite_code"] = invite_code
        return (client or w.client).post("/api/auth/signup", json=body)

    w.signup = signup
    return w


def _detail_code(response) -> str:
    return response.json()["detail"]["code"]


def _used(code: str) -> int:
    row = next(
        i for i in signup_store.list_invites() if i["code"] == signup_store.display_code(code)
    )
    return row["used"]


# ---------------------------------------------------------------------------
# 状态文件本身
# ---------------------------------------------------------------------------


def test_signup_is_closed_until_an_admin_opens_it(mu_isolated_root):
    assert signup_store.current_mode() == "closed"
    assert signup_store.get_settings() == {
        "mode": "closed",
        "open_plan": None,
        "open_daily_limit": signup_store.DEFAULT_OPEN_DAILY_LIMIT,
    }
    assert signup_store.list_invites() == []


def test_a_broken_settings_file_keeps_signup_closed(mu_isolated_root):
    path = signup_store._state_file()
    path.parent.mkdir(parents=True)
    path.write_text("{not json", encoding="utf-8")
    assert signup_store.current_mode() == "closed"
    with pytest.raises(SignupError) as refused:
        signup_store.list_invites()
    assert refused.value.code == "settings_unreadable"
    # 一个读不出来的文件不能被默默覆盖成「开放」或空白。
    with pytest.raises(SignupError):
        signup_store.update_settings(mode="open")
    assert path.read_text(encoding="utf-8") == "{not json"


def test_an_unknown_mode_in_the_file_reads_as_closed(mu_isolated_root):
    path = signup_store._state_file()
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps({"mode": "wide-open"}), encoding="utf-8")
    assert signup_store.current_mode() == "closed"


@pytest.mark.skipif(os.name == "nt", reason="POSIX file modes")
def test_the_invite_file_is_owner_only(mu_isolated_root):
    signup_store.create_invite(label="班级")
    assert signup_store._state_file().stat().st_mode & 0o777 == 0o600


def test_codes_are_readable_and_forgiving_to_type():
    assert signup_store.normalize_code(" abcd-efgh jkmn ") == "ABCDEFGHJKMN"
    assert signup_store.display_code("ABCDEFGHJKMN") == "ABCD-EFGH-JKMN"
    assert signup_store.normalize_code(None) == ""


def test_an_invite_is_used_up_then_refuses(mu_isolated_root):
    invite = signup_store.create_invite(max_uses=2)
    code = invite["code"]
    assert len(signup_store.normalize_code(code)) == 12
    assert signup_store.reserve_invite(code.lower())["plan"] is None
    signup_store.commit_invite(code, "amy")
    signup_store.reserve_invite(code)
    signup_store.commit_invite(code, "bob")
    with pytest.raises(SignupError) as refused:
        signup_store.reserve_invite(code)
    assert refused.value.code == "invite_used_up"
    listed = signup_store.list_invites()[0]
    assert (listed["used"], listed["status"]) == (2, "used_up")
    assert [r["username"] for r in listed["redeemed"]] == ["amy", "bob"]


def test_a_released_reservation_gives_the_use_back(mu_isolated_root):
    code = signup_store.create_invite(max_uses=1)["code"]
    signup_store.reserve_invite(code)
    signup_store.release_invite(code)
    signup_store.reserve_invite(code)  # 又能用了
    signup_store.release_invite(code)
    signup_store.release_invite(code)  # 多还一次不会变成负数
    assert _used(signup_store.normalize_code(code)) == 0


def test_an_invite_expires_and_can_be_revoked(mu_isolated_root):
    now = [1_800_000_000.0]
    code = signup_store.create_invite(expires_in_days=2, clock=lambda: now[0])["code"]
    signup_store.reserve_invite(code, clock=lambda: now[0] + 86400)
    signup_store.release_invite(code)
    with pytest.raises(SignupError) as refused:
        signup_store.reserve_invite(code, clock=lambda: now[0] + 3 * 86400)
    assert refused.value.code == "invite_expired"

    other = signup_store.create_invite()["code"]
    assert signup_store.revoke_invite(other) is True
    with pytest.raises(SignupError) as refused:
        signup_store.reserve_invite(other)
    # 撤销的码和根本不存在的码答一样，不暴露它存不存在过。
    assert refused.value.code == "invite_invalid"
    assert signup_store.revoke_invite("AAAA-AAAA-AAAA") is False


def test_only_an_inactive_invite_can_be_deleted(mu_isolated_root):
    code = signup_store.create_invite()["code"]
    with pytest.raises(SignupError) as refused:
        signup_store.delete_invite(code)
    assert refused.value.code == "invite_active"
    signup_store.revoke_invite(code)
    assert signup_store.delete_invite(code) is True
    assert signup_store.list_invites() == []
    assert signup_store.delete_invite(code) is False


@pytest.mark.parametrize(
    "kwargs",
    [{"max_uses": 0}, {"max_uses": True}, {"expires_in_days": 0}, {"expires_in_days": 4000}],
)
def test_invite_limits_are_checked(mu_isolated_root, kwargs):
    with pytest.raises(SignupError):
        signup_store.create_invite(**kwargs)


def test_the_open_mode_daily_limit_is_a_rolling_day(mu_isolated_root):
    now = [1_800_000_000.0]
    signup_store.update_settings(mode="open", open_daily_limit=2)
    signup_store.reserve_open_slot(clock=lambda: now[0])
    signup_store.reserve_open_slot(clock=lambda: now[0] + 10)
    with pytest.raises(SignupError) as refused:
        signup_store.reserve_open_slot(clock=lambda: now[0] + 20)
    assert refused.value.code == "daily_limit"
    signup_store.reserve_open_slot(clock=lambda: now[0] + 86400 + 1)  # 第一个过了 24 小时
    signup_store.release_open_slot()
    signup_store.reserve_open_slot(clock=lambda: now[0] + 86400 + 2)


# ---------------------------------------------------------------------------
# 注册接口
# ---------------------------------------------------------------------------


def test_the_public_status_follows_the_switch(world):
    assert world.client.get("/api/auth/signup/status").json() == {"mode": "closed"}
    signup_store.update_settings(mode="invite")
    assert world.client.get("/api/auth/signup/status").json() == {"mode": "invite"}
    signup_store.update_settings(mode="open")
    assert world.client.get("/api/auth/signup/status").json() == {"mode": "open"}


def test_a_closed_signup_creates_nothing(world):
    refused = world.signup()
    assert refused.status_code == 403
    assert _detail_code(refused) == "signup_closed"
    from deeptutor.multi_user.identity import load_users

    assert set(load_users()) == {"admin"}


def test_signup_never_makes_the_first_account_an_administrator(mu_isolated_root, monkeypatch):
    """账号库是空的时，下一个账号会成为管理员：那是 /register 的事，公开表单不能碰。"""
    import deeptutor.api.routers.auth as auth_router
    import deeptutor.services.auth as auth_service

    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "POCKETBASE_ENABLED", False)
    signup_store.update_settings(mode="open")
    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")
    client = TestClient(app)

    assert client.get("/api/auth/signup/status").json() == {"mode": "closed"}
    refused = client.post("/api/auth/signup", json={"username": "sneaky", "password": PASSWORD})
    assert refused.status_code == 403
    from deeptutor.multi_user.identity import load_users

    assert load_users() == {}


def test_invite_mode_needs_a_valid_code(world):
    signup_store.update_settings(mode="invite")
    missing = world.signup()
    assert (missing.status_code, _detail_code(missing)) == (400, "invite_required")
    wrong = world.signup(invite_code="AAAA-BBBB-CCCC")
    assert (wrong.status_code, _detail_code(wrong)) == (403, "invite_invalid")
    from deeptutor.multi_user.identity import load_users

    assert set(load_users()) == {"admin"}


def test_a_signup_with_a_code_makes_a_signed_in_student(world):
    signup_store.update_settings(mode="invite")
    code = signup_store.create_invite(label="三班")["code"]

    created = world.signup(invite_code=code.lower())

    assert created.status_code == 201, created.text
    body = created.json()
    assert (body["role"], body["preset"], body["is_admin"]) == ("user", "student", False)
    assert body["must_change_password"] is False
    assert body["plan_name"] is None and body["plan_activated"] is False

    from deeptutor.multi_user.identity import load_users

    record = load_users()["xiaoming"]
    assert (record["role"], record["preset"], record["id"]) == ("user", "student", body["user_id"])
    assert not record.get("must_change_password")

    # 注册完就是登录状态：cookie 能直接换到学生外壳。
    status = world.client.get("/api/auth/status").json()
    assert status["authenticated"] is True
    assert (status["username"], status["preset"]) == ("xiaoming", "student")

    # 学生账号该有的授权也在（与管理员手建的账号走同一条初始化）。
    from deeptutor.multi_user.grants import load_grant, student_grant

    assert load_grant(body["user_id"]) == student_grant(body["user_id"])

    # 自助注册的学生也和管理员建的一样，一个账号一个家长链接（管理员在用户页复制发给家长）。
    from deeptutor.multi_user import parent_links

    link = parent_links.get_link(body["user_id"])
    assert link is not None and link.created_by == "signup"

    listed = signup_store.list_invites()[0]
    assert (listed["used"], listed["status"]) == (
        1,
        "active" if listed["max_uses"] > 1 else "used_up",
    )
    assert [r["username"] for r in listed["redeemed"]] == ["xiaoming"]


def test_the_password_chosen_at_signup_is_the_one_that_works(world):
    signup_store.update_settings(mode="open")
    assert world.signup().status_code == 201
    other = world.fresh_client()
    assert (
        other.post(
            "/api/auth/login", json={"username": "xiaoming", "password": PASSWORD}
        ).status_code
        == 200
    )
    assert (
        other.post(
            "/api/auth/login", json={"username": "xiaoming", "password": "wrong-pass-1"}
        ).status_code
        == 401
    )


def test_an_existing_username_is_never_overwritten(world):
    signup_store.update_settings(mode="open")
    assert world.signup(username="Amy", password="amy-password-1").status_code == 201

    same = world.signup(username="Amy", password="intruder-password-1")
    assert (same.status_code, _detail_code(same)) == (409, "username_taken")
    # 大小写不同也算同一个名字，免得两个账号长得一样。
    cased = world.signup(username="amy", password="intruder-password-1")
    assert (cased.status_code, _detail_code(cased)) == (409, "username_taken")
    # 管理员的用户名同样占着。
    admin = world.signup(username="ADMIN", password="intruder-password-1")
    assert (admin.status_code, _detail_code(admin)) == (409, "username_taken")

    fresh = world.fresh_client()
    assert (
        fresh.post(
            "/api/auth/login", json={"username": "Amy", "password": "amy-password-1"}
        ).status_code
        == 200
    )
    assert (
        fresh.post(
            "/api/auth/login", json={"username": "Amy", "password": "intruder-password-1"}
        ).status_code
        == 401
    )


def test_a_failed_signup_gives_the_code_use_back(world):
    signup_store.update_settings(mode="invite")
    code = signup_store.create_invite(max_uses=2)["code"]
    assert world.signup(username="amy", invite_code=code).status_code == 201
    clash = world.signup(username="AMY", invite_code=code)
    assert clash.status_code == 409
    assert _used(signup_store.normalize_code(code)) == 1
    assert world.signup(username="bob", invite_code=code).status_code == 201
    assert _used(signup_store.normalize_code(code)) == 2
    spent = world.signup(username="carl", invite_code=code)
    assert (spent.status_code, _detail_code(spent)) == (403, "invite_used_up")


def test_a_grant_failure_rolls_the_account_and_the_code_use_back(world, monkeypatch):
    import deeptutor.multi_user.grants as grants

    def boom(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(grants, "save_grant", boom)
    signup_store.update_settings(mode="invite")
    code = signup_store.create_invite(max_uses=1)["code"]

    failed = world.signup(invite_code=code)

    assert failed.status_code == 500
    from deeptutor.multi_user.identity import load_users

    assert "xiaoming" not in load_users()
    assert _used(signup_store.normalize_code(code)) == 0


def test_a_parent_link_that_cannot_be_made_does_not_stop_the_signup(world, monkeypatch):
    from deeptutor.multi_user import parent_links

    def boom(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(parent_links, "create_link", boom)
    signup_store.update_settings(mode="invite")
    code = signup_store.create_invite(max_uses=1)["code"]

    created = world.signup(invite_code=code)

    assert created.status_code == 201, created.text
    assert parent_links.get_link(created.json()["user_id"]) is None
    assert _used(signup_store.normalize_code(code)) == 1


@pytest.mark.parametrize(
    "username,password",
    [("ab", PASSWORD), ("has space", PASSWORD), ("xiaoming", "short"), ("xiaoming", "字" * 30)],
)
def test_weak_or_odd_credentials_are_refused_with_422(world, username, password):
    signup_store.update_settings(mode="open")
    assert world.signup(username=username, password=password).status_code == 422
    from deeptutor.multi_user.identity import load_users

    assert set(load_users()) == {"admin"}


def test_a_revoked_or_expired_code_is_refused(world):
    signup_store.update_settings(mode="invite")
    revoked = signup_store.create_invite()["code"]
    signup_store.revoke_invite(revoked)
    assert _detail_code(world.signup(invite_code=revoked)) == "invite_invalid"

    stale = signup_store.create_invite(expires_in_days=1)["code"]
    path = signup_store._state_file()
    state = json.loads(path.read_text(encoding="utf-8"))
    state["invites"][signup_store.normalize_code(stale)]["expires_at_ts"] = 1.0
    path.write_text(json.dumps(state), encoding="utf-8")
    assert _detail_code(world.signup(invite_code=stale)) == "invite_expired"


def test_guessing_codes_is_throttled_for_everyone(world):
    from deeptutor.services.login_throttle import SIGNUP_CODE_THROTTLE

    signup_store.update_settings(mode="invite")
    good = signup_store.create_invite()["code"]
    for i in range(SIGNUP_CODE_THROTTLE._max_failures):
        assert _detail_code(world.signup(username=f"guess{i:03d}", invite_code="WRONG-CODE-0")) == (
            "invite_invalid"
        )

    locked = world.signup(invite_code=good)
    assert locked.status_code == 429
    assert _detail_code(locked) == "signup_throttled"
    assert int(locked.headers["Retry-After"]) > 0
    # 锁的是注册页，不影响已有账号登录。
    assert (
        world.client.post(
            "/api/auth/login", json={"username": "admin", "password": "admin-password-1"}
        ).status_code
        == 200
    )
    # 码本身没被消耗。
    assert _used(signup_store.normalize_code(good)) == 0


def test_a_used_up_expired_or_revoked_code_is_not_a_guess(world):
    """一个班传着用同一个码，用完之后再来的人不能把所有人的注册锁住。"""
    from deeptutor.services.login_throttle import SIGNUP_CODE_THROTTLE

    signup_store.update_settings(mode="invite")
    full = signup_store.create_invite(max_uses=1)["code"]
    stale = signup_store.create_invite(expires_in_days=1)["code"]
    revoked = signup_store.create_invite()["code"]
    signup_store.revoke_invite(revoked)
    path = signup_store._state_file()
    state = json.loads(path.read_text(encoding="utf-8"))
    state["invites"][signup_store.normalize_code(stale)]["expires_at_ts"] = 1.0
    path.write_text(json.dumps(state), encoding="utf-8")
    assert world.signup(username="first", invite_code=full).status_code == 201

    for i in range(SIGNUP_CODE_THROTTLE._max_failures):
        for code, expected in (
            (full, "invite_used_up"),
            (stale, "invite_expired"),
            (revoked, "invite_invalid"),
        ):
            assert _detail_code(world.signup(username=f"late{i:03d}", invite_code=code)) == expected

    good = signup_store.create_invite()["code"]
    assert world.signup(username="innocent", invite_code=good).status_code == 201


def test_open_mode_signs_up_without_a_code_and_without_a_plan(world):
    signup_store.update_settings(mode="open")
    created = world.signup()
    assert created.status_code == 201
    body = created.json()
    assert (body["plan_name"], body["plan_activated"]) == (None, False)
    assert world.plans.snapshot(body["user_id"])["status"] == "none"


def test_open_mode_has_a_daily_limit(world):
    signup_store.update_settings(mode="open", open_daily_limit=2)
    assert world.signup(username="amy").status_code == 201
    assert world.signup(username="bob").status_code == 201
    over = world.signup(username="carl")
    assert (over.status_code, _detail_code(over)) == (429, "daily_limit")
    # 超限没有建出账号，也不占名额：隔天同一个名字还能注册。
    from deeptutor.multi_user.identity import load_users

    assert "carl" not in load_users()


def test_a_failed_open_signup_does_not_use_a_daily_slot(world):
    signup_store.update_settings(mode="open", open_daily_limit=1)
    assert world.signup(username="amy").status_code == 201
    signup_store.update_settings(open_daily_limit=2)
    assert world.signup(username="AMY").status_code == 409
    assert world.signup(username="bob").status_code == 201


def test_open_mode_hands_out_the_trial_plan_when_one_is_set(world):
    trial = world.plan_template("试用卡")
    world.as_admin()
    saved = world.client.put(
        "/api/auth/signup/settings",
        json={
            "mode": "open",
            "open_plan": {"template_id": trial["template_id"], "version": trial["version"]},
        },
    )
    assert saved.status_code == 200, saved.text
    world.not_admin()
    body = world.signup().json()
    assert (body["plan_name"], body["plan_activated"]) == ("试用卡", True)
    snapshot = world.plans.snapshot(body["user_id"])
    assert snapshot["status"] == "active"
    assert snapshot["plan"]["name"] == "试用卡"


def test_a_code_with_a_plan_opens_it_for_the_new_student(world):
    plan = world.plan_template("月卡")
    signup_store.update_settings(mode="invite")
    code = world.make_code(plan=plan)

    body = world.signup(invite_code=code).json()

    assert (body["plan_name"], body["plan_activated"]) == ("月卡", True)
    snapshot = world.plans.snapshot(body["user_id"])
    assert snapshot["status"] == "active"
    assert snapshot["plan"]["template_id"] == plan["template_id"]
    # 账本里记得这是怎么开的，管理员对账时看得到。
    with world.plans._transaction(write=False) as db:
        rows = [(r["actor"], json.loads(r["body"])) for r in db.execute("SELECT * FROM operations")]
    assert any(
        actor == "signup"
        and payload.get("account_id") == body["user_id"]
        and "邀请码" in payload["source_note"]
        for actor, payload in rows
    )


def test_a_coded_signup_in_open_mode_gets_the_codes_plan_not_the_trial(world):
    trial = world.plan_template("试用卡")
    paid = world.plan_template("年卡", total_points="0.000200")
    world.as_admin()
    world.client.put(
        "/api/auth/signup/settings",
        json={
            "mode": "open",
            "open_plan": {"template_id": trial["template_id"], "version": trial["version"]},
        },
    )
    world.not_admin()
    code = world.make_code(plan=paid)
    body = world.signup(invite_code=code).json()
    assert body["plan_name"] == "年卡"
    # 带了码但码不对，不能悄悄当成没带码：学生以为自己有套餐。
    wrong = world.signup(username="other", invite_code="AAAA-AAAA-AAAA")
    assert (wrong.status_code, _detail_code(wrong)) == (403, "invite_invalid")


def test_a_plan_that_cannot_open_keeps_the_account_and_says_so(world, monkeypatch):
    from deeptutor.services.plans.access import PlanAccessError

    plan = world.plan_template("月卡")
    signup_store.update_settings(mode="invite")
    code = world.make_code(plan=plan)

    def refuse(*_args, **_kwargs):
        raise PlanAccessError("template_unavailable", "The saved template is not enabled")

    monkeypatch.setattr(world.plans, "apply_action", refuse)

    created = world.signup(invite_code=code)

    assert created.status_code == 201
    body = created.json()
    assert (body["plan_name"], body["plan_activated"]) == ("月卡", False)
    from deeptutor.multi_user.identity import load_users

    assert "xiaoming" in load_users()
    # 码照常记作已用：学生拿到了账号，只是套餐要管理员补开。
    assert _used(signup_store.normalize_code(code)) == 1


def _resave(world, plan, name, *, rate="2", **extra):
    """管理员改了价（存一版新的就绪价格），再把模板照新价重新保存一遍。"""
    return world.plan_template(
        name,
        operation_id=f"resave-{name}-{rate}",
        template_id=plan["template_id"],
        expected_revision=plan["revision"],
        models=[
            {
                "profile_id": "p",
                "model_id": "m",
                "meter_id": "openai_text_v1",
                "rates": {"input": rate, "output": rate},
            }
        ],
        **extra,
    )


def _admin_state(world) -> dict:
    world.as_admin()
    try:
        answer = world.client.get("/api/auth/signup/admin")
    finally:
        world.not_admin()
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_a_code_made_before_a_price_change_still_opens_its_plan(world):
    signup_store.update_settings(mode="invite")
    plan = world.plan_template("月卡")
    code = world.make_code(plan, max_uses=5)
    assert world.signup(username="before", invite_code=code).json()["plan_activated"] is True

    newer = _resave(world, plan, "月卡", total_points="0.000200")
    assert newer["version"] == plan["version"] + 1

    after = world.signup(username="after", invite_code=code).json()

    assert (after["plan_name"], after["plan_activated"]) == ("月卡", True)
    # 开的是最新版本（点数也按新版本给），不是建码时的那一版。
    snapshot = world.plans.snapshot(after["user_id"])
    assert snapshot["plan"]["version"] == newer["version"]
    assert snapshot["plan"]["total_units"] == newer["total_units"]
    row = _admin_state(world)["invites"][0]
    assert (row["plan"]["version"], row["plan"]["problem"]) == (newer["version"], None)


def test_the_trial_plan_follows_the_template_after_a_price_change(world):
    trial = world.plan_template("试用卡")
    signup_store.update_settings(
        mode="open",
        open_plan={"template_id": trial["template_id"], "version": trial["version"], "name": "旧"},
    )
    _resave(world, trial, "试用卡")

    body = world.signup().json()

    assert (body["plan_name"], body["plan_activated"]) == ("试用卡", True)
    assert _admin_state(world)["settings"]["open_plan"]["problem"] is None


def test_the_admin_sees_a_code_whose_plan_cannot_open_yet(world):
    """改了价但还没重新保存模板：账号照样建，套餐开不出来，后台要看得见。"""
    signup_store.update_settings(mode="invite")
    plan = world.plan_template("月卡")
    code = world.make_code(plan, max_uses=5)
    plain = world.make_code(max_uses=5)
    # 给另一个模板存价时出了新的就绪价格版本，「月卡」还停在旧价格上。
    other = world.plan_template("年卡")
    _resave(world, other, "年卡")

    body = world.signup(username="amy", invite_code=code).json()
    assert (body["plan_name"], body["plan_activated"]) == ("月卡", False)

    rows = {row["code"]: row for row in _admin_state(world)["invites"]}
    assert rows[code]["plan"]["problem"] == "pricing_conflict"
    assert rows[plain]["plan"] is None

    # 重新保存一次模板，同一个码就又能开了。
    _resave(world, plan, "月卡")
    assert world.signup(username="bob", invite_code=code).json()["plan_activated"] is True
    assert {row["code"]: row for row in _admin_state(world)["invites"]}[code]["plan"][
        "problem"
    ] is None


def test_the_admin_sees_a_code_whose_plan_was_switched_off(world):
    signup_store.update_settings(mode="invite")
    plan = world.plan_template("月卡")
    world.make_code(plan)
    _resave(world, plan, "月卡", rate="1", enabled=False)
    assert _admin_state(world)["invites"][0]["plan"]["problem"] == "template_unavailable"


def test_the_admin_page_opens_when_the_plan_store_does_not(world, monkeypatch):
    signup_store.update_settings(mode="invite")
    plan = world.plan_template("月卡")
    world.make_code(plan)

    def boom(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(world.plans, "plan_offer", boom)
    row = _admin_state(world)["invites"][0]
    assert (row["plan"]["name"], row["plan"]["problem"]) == ("月卡", "plans_unavailable")


def test_signup_is_written_to_the_audit_log_without_secrets(world):
    signup_store.update_settings(mode="invite")
    code = signup_store.create_invite(label="三班")["code"]
    world.signup(invite_code=code)
    audit = (world.plans.path.parent / "audit" / "usage.jsonl").read_text(encoding="utf-8")
    lines = [json.loads(line) for line in audit.splitlines() if line.strip()]
    entry = next(line for line in lines if line["action"] == "user_signup")
    assert entry["actor_username"] == "signup"
    assert entry["summary"]["mode"] == "invite"
    assert PASSWORD not in audit


def test_signup_does_not_exist_in_pocketbase_mode(world, monkeypatch):
    monkeypatch.setattr(world.router, "POCKETBASE_ENABLED", True)
    signup_store.update_settings(mode="open")
    assert world.client.get("/api/auth/signup/status").json() == {"mode": "closed"}
    assert world.signup().status_code == 403


# ---------------------------------------------------------------------------
# 后台接口
# ---------------------------------------------------------------------------


def test_the_admin_routes_are_for_the_admin_only(world):
    routes = [
        ("get", "/api/auth/signup/admin", None),
        ("put", "/api/auth/signup/settings", {"mode": "open"}),
        ("post", "/api/auth/signup/invites", {}),
        ("post", "/api/auth/signup/invites/AAAA-AAAA-AAAA/revoke", None),
        ("delete", "/api/auth/signup/invites/AAAA-AAAA-AAAA", None),
    ]
    for method, path, body in routes:
        anonymous = getattr(world.client, method)(
            path, **({"json": body} if body is not None else {})
        )
        assert anonymous.status_code in {401, 403}, (method, path, anonymous.status_code)

    # 刚注册的学生拿着自己的登录也不行。
    signup_store.update_settings(mode="open")
    assert world.signup().status_code == 201
    for method, path, body in routes:
        as_student = getattr(world.client, method)(
            path, **({"json": body} if body is not None else {})
        )
        assert as_student.status_code == 403, (method, path, as_student.status_code)
    assert signup_store.current_mode() == "open"


def test_the_admin_can_switch_the_mode_and_see_the_codes(world):
    world.as_admin()
    client = world.client
    assert client.get("/api/auth/signup/admin").json()["settings"]["mode"] == "closed"

    switched = client.put("/api/auth/signup/settings", json={"mode": "invite"})
    assert switched.status_code == 200
    assert switched.json()["mode"] == "invite"
    assert signup_store.current_mode() == "invite"

    bad = client.put("/api/auth/signup/settings", json={"mode": "everyone"})
    assert bad.status_code == 422
    over = client.put("/api/auth/signup/settings", json={"open_daily_limit": 0})
    assert over.status_code == 422
    assert signup_store.current_mode() == "invite"

    created = client.post(
        "/api/auth/signup/invites", json={"label": "三班", "max_uses": 30, "expires_in_days": 7}
    )
    assert created.status_code == 201
    code = created.json()["code"]
    assert created.json()["status"] == "active"
    overview = client.get("/api/auth/signup/admin").json()
    assert [row["code"] for row in overview["invites"]] == [code]

    # 撤销之后列表里还看得到，状态是已撤销；只有无效的码才能删。
    assert client.delete(f"/api/auth/signup/invites/{code}").status_code == 409
    assert client.post(f"/api/auth/signup/invites/{code}/revoke").status_code == 200
    assert client.get("/api/auth/signup/admin").json()["invites"][0]["status"] == "revoked"
    assert client.delete(f"/api/auth/signup/invites/{code}").status_code == 200
    assert client.get("/api/auth/signup/admin").json()["invites"] == []
    assert client.post(f"/api/auth/signup/invites/{code}/revoke").status_code == 404


def test_the_admin_can_only_attach_a_sellable_plan(world):
    world.as_admin()
    client = world.client
    plan = world.plan_template("月卡")
    addon = world.plans.save_template(
        "admin",
        {
            "operation_id": "save-addon",
            "kind": "addon",
            "name": "加油包",
            "enabled": True,
            "level": None,
            "total_points": None,
            "weekly_points": None,
            "duration_days": None,
            "grant_points": "0.000004",
            "models": [],
            "price": None,
            "currency": "CNY",
        },
    )
    ok = client.post(
        "/api/auth/signup/invites",
        json={"plan": {"template_id": plan["template_id"], "version": plan["version"]}},
    )
    assert ok.status_code == 201
    assert ok.json()["plan"]["name"] == "月卡"

    missing = client.post(
        "/api/auth/signup/invites", json={"plan": {"template_id": "nope", "version": 1}}
    )
    assert (missing.status_code, _detail_code(missing)) == (404, "plan_not_found")
    pack = client.post(
        "/api/auth/signup/invites",
        json={"plan": {"template_id": addon["template_id"], "version": addon["version"]}},
    )
    assert (pack.status_code, _detail_code(pack)) == (422, "plan_unavailable")
    old_version = client.post(
        "/api/auth/signup/invites",
        json={"plan": {"template_id": plan["template_id"], "version": 99}},
    )
    assert (old_version.status_code, _detail_code(old_version)) == (422, "plan_unavailable")
    assert len(signup_store.list_invites()) == 1

    trial = client.put(
        "/api/auth/signup/settings",
        json={"open_plan": {"template_id": plan["template_id"], "version": plan["version"]}},
    )
    assert trial.status_code == 200
    assert trial.json()["open_plan"]["name"] == "月卡"
    cleared = client.put("/api/auth/signup/settings", json={"clear_open_plan": True})
    assert cleared.json()["open_plan"] is None


def test_admin_changes_are_audited(world):
    world.as_admin()
    world.client.put("/api/auth/signup/settings", json={"mode": "invite"})
    world.client.post("/api/auth/signup/invites", json={"label": "三班"})
    audit = (world.plans.path.parent / "audit" / "usage.jsonl").read_text(encoding="utf-8")
    actions = [json.loads(line)["action"] for line in audit.splitlines() if line.strip()]
    assert "signup_settings" in actions and "signup_invite_create" in actions


def test_the_admin_overview_reports_an_unreadable_file_instead_of_pretending(world):
    world.as_admin()
    path = signup_store._state_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("[]", encoding="utf-8")
    refused = world.client.get("/api/auth/signup/admin")
    assert refused.status_code == 503
    assert _detail_code(refused) == "settings_unreadable"
