"""家长查看链接：口令怎么来、怎么作废、家长页里到底有什么，以及谁能管理它。

存储和口令校验用真实的文件；接口用真实的认证路由和家长页路由，只有「现在是谁」靠依赖覆盖。
套餐账本是一个真实的 ``PlanStore`` 文件，学生的提问记录写进去，家长页读出来。
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import json
import sqlite3
from types import SimpleNamespace
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

PASSWORD = "student-password-1"


def _beijing(year, month, day, hour=0, minute=0) -> datetime:
    from deeptutor.services.wechat.messages import LOCAL_TZ

    return datetime(year, month, day, hour, minute, tzinfo=LOCAL_TZ)


#: 2026-12-16 是周三；这一周从 12-14（周一）算起，最近 7 天是 12-10 到 12-16。
NOW = _beijing(2026, 12, 16, 12)


class _Clock:
    def __init__(self, moment: datetime) -> None:
        self.now = moment.timestamp()

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def world(mu_isolated_root, monkeypatch, tmp_path):
    """An admin, two students and one ordinary account behind the real routers."""
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin, require_auth
    from deeptutor.api.routers.parent_view import router as parent_router
    from deeptutor.multi_user.identity import save_user
    import deeptutor.services.auth as auth_service
    from deeptutor.services.auth import TokenPayload, hash_password
    from deeptutor.services.plans.store import PlanStore

    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "AUTH_SECRET", "unit-test-secret-not-used-anywhere")
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "POCKETBASE_ENABLED", False)

    admin = save_user("admin", hash_password("admin-password-1"), role="admin")
    payloads = {
        "admin": TokenPayload(username="admin", role="admin", user_id=admin["id"]),
    }
    current = {"who": "admin"}

    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")
    app.include_router(parent_router, prefix="/api/parent-view")
    app.dependency_overrides[require_admin] = lambda: payloads["admin"]
    app.dependency_overrides[require_auth] = lambda: payloads[current["who"]]
    client = TestClient(app)

    class World:
        pass

    w = World()
    w.client = client
    w.ids = {}
    w.clock = _Clock(NOW)
    w.ledger = PlanStore(tmp_path / "plans.sqlite3", clock=w.clock)
    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: w.ledger)
    # 家长页用的「现在」和账本是同一块表，不然「这周」会跟着真实日期走。
    monkeypatch.setattr("deeptutor.services.parent_view.time", SimpleNamespace(time=w.clock))

    def create(username: str, preset: str, **extra) -> str:
        response = client.post(
            "/api/auth/users",
            json={"username": username, "password": PASSWORD, "preset": preset, **extra},
        )
        assert response.status_code == 201, response.text
        uid = response.json()["user_id"]
        w.ids[username] = uid
        payloads[username] = TokenPayload(username=username, role="user", user_id=uid)
        return uid

    def sign_in_as(username: str) -> None:
        current["who"] = username

    def ask(
        username: str,
        when: datetime,
        text: str = "我在问什么",
        *,
        mode: str | None = None,
        outcome: str = "completed",
    ) -> None:
        """The ledger keeps one execution row per question: its start time and state."""
        from deeptutor.services.plans.access import BillingIdentity

        w.clock.now = when.timestamp()
        identity = BillingIdentity(w.ids[username], uuid4().hex, uuid4().hex, "turn")
        w.ledger.begin_execution(identity, {"content": text, "capability": mode})
        w.ledger.update_execution(identity, result={"turn_id": "t", "status": outcome})
        w.ledger.finish_execution(identity)
        w.clock.now = NOW.timestamp()

    def link(username: str) -> str:
        response = client.post(f"/api/auth/users/{username}/parent-link")
        assert response.status_code == 200, response.text
        return response.json()["path"].removeprefix("/parent/")

    w.create = create
    w.sign_in_as = sign_in_as
    w.ask = ask
    w.link = link
    create("xiaoming", "student", grade=8)
    create("xiaohong", "student")
    create("wang", "standard")
    return w


def _view(world, token: str):
    return world.client.get(f"/api/parent-view/{token}")


# ---------------------------------------------------------------------------
# 管理员管链接
# ---------------------------------------------------------------------------


def test_a_student_gets_one_link_when_the_account_is_made(world, mu_isolated_root):
    first = world.client.get("/api/auth/users/xiaoming/parent-link")
    assert first.status_code == 200
    body = first.json()
    assert body["active"] is True
    assert body["path"].startswith("/parent/") and body["created_at"]
    # 建号时就做好了，家长页立刻能打开；管理员随时能再复制一遍：口令是算出来的，不是只显示一次。
    assert _view(world, body["path"].removeprefix("/parent/")).status_code == 200
    # 记在建号的管理员名下，不是空的。
    record = json.loads(
        (
            mu_isolated_root / "data" / "system" / "parent-links" / f"{world.ids['xiaoming']}.json"
        ).read_text(encoding="utf-8")
    )
    assert record["created_by"] == "admin"
    # 每个学生各自一个，口令不同。
    other = world.client.get("/api/auth/users/xiaohong/parent-link").json()
    assert other["active"] is True and other["path"] != body["path"]


def test_remaking_gives_the_same_student_still_only_one_link(world, mu_isolated_root):
    before = world.client.get("/api/auth/users/xiaoming/parent-link").json()["path"]
    made = world.client.post("/api/auth/users/xiaoming/parent-link")
    assert made.status_code == 200
    after = made.json()["path"]
    assert after != before
    assert world.client.get("/api/auth/users/xiaoming/parent-link").json()["path"] == after
    files = sorted(
        item.name for item in (mu_isolated_root / "data" / "system" / "parent-links").iterdir()
    )
    assert files == sorted(f"{world.ids[name]}.json" for name in ("xiaoming", "xiaohong"))


def test_a_link_that_cannot_be_written_does_not_stop_the_account(world, monkeypatch):
    from deeptutor.multi_user import parent_links

    def broken(*_args, **_kwargs):
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(parent_links, "create_link", broken)
        world.create("xiaolan", "student")
    assert world.client.get("/api/auth/users/xiaolan/parent-link").json()["active"] is False
    # 管理员之后在用户页点「生成」照样做得出来。
    assert world.client.post("/api/auth/users/xiaolan/parent-link").json()["active"] is True


def test_a_new_link_replaces_the_old_one_and_the_old_address_stops_working(world):
    old = world.link("xiaoming")
    assert _view(world, old).status_code == 200
    new = world.link("xiaoming")
    assert new != old
    assert _view(world, old).status_code == 404
    assert _view(world, new).status_code == 200


def test_revoking_switches_the_address_off_at_once_and_is_harmless_twice(world):
    token = world.link("xiaoming")
    assert _view(world, token).status_code == 200
    gone = world.client.delete("/api/auth/users/xiaoming/parent-link")
    assert gone.status_code == 200 and gone.json()["active"] is False
    assert _view(world, token).status_code == 404
    assert world.client.get("/api/auth/users/xiaoming/parent-link").json()["active"] is False
    assert world.client.delete("/api/auth/users/xiaoming/parent-link").status_code == 200


def test_only_students_have_links(world, mu_isolated_root):
    assert not (
        mu_isolated_root / "data" / "system" / "parent-links" / f"{world.ids['wang']}.json"
    ).exists()
    for method in ("get", "post", "delete"):
        for name in ("wang", "admin", "nobody"):
            response = getattr(world.client, method)(f"/api/auth/users/{name}/parent-link")
            assert response.status_code == 404, (method, name)


def test_making_and_revoking_leave_an_audit_trail_without_the_address(world, mu_isolated_root):
    token = world.link("xiaoming")
    world.client.delete("/api/auth/users/xiaoming/parent-link")
    file = mu_isolated_root / "data" / "system" / "audit" / "usage.jsonl"
    text = file.read_text(encoding="utf-8")
    actions = [json.loads(line).get("action") for line in text.splitlines()]
    assert "parent_link_create" in actions and "parent_link_revoke" in actions
    assert token not in text


def test_a_student_sees_whether_a_link_is_on_but_never_the_address(world):
    world.sign_in_as("xiaoming")
    response = world.client.get("/api/auth/profile/parent-link")
    assert response.json() == {"active": True}
    world.sign_in_as("admin")
    token = world.link("xiaoming")
    world.sign_in_as("xiaoming")
    response = world.client.get("/api/auth/profile/parent-link")
    assert response.json() == {"active": True}
    assert token not in response.text
    # 管理员关掉之后，学生看到的也是关了；别的学生的链接，和他无关。
    world.sign_in_as("admin")
    world.client.delete("/api/auth/users/xiaoming/parent-link")
    world.sign_in_as("xiaoming")
    assert world.client.get("/api/auth/profile/parent-link").json() == {"active": False}
    world.sign_in_as("xiaohong")
    assert world.client.get("/api/auth/profile/parent-link").json() == {"active": True}


def test_an_ordinary_account_has_no_parent_link_status(world):
    world.sign_in_as("wang")
    assert world.client.get("/api/auth/profile/parent-link").status_code == 403
    world.sign_in_as("admin")
    assert world.client.get("/api/auth/profile/parent-link").status_code == 403


# ---------------------------------------------------------------------------
# 口令
# ---------------------------------------------------------------------------


def test_every_wrong_token_gets_the_same_plain_404(world):
    good = world.link("xiaoming")
    student_hex, link_id, mac = good.split("-", 2)
    forged = [
        "",
        "x",
        "../../etc/passwd",
        good[:-1],
        good + "a",
        f"{student_hex}-{link_id}-{'A' * 22}",
        f"{'0' * 32}-{link_id}-{mac}",
        f"{student_hex}-{'0' * 12}-{mac}",
        good.upper(),
    ]
    bodies = set()
    for token in forged:
        response = world.client.get(f"/api/parent-view/{token}") if token else None
        if response is None:
            continue
        assert response.status_code in (404, 405), token
        if response.status_code == 404:
            bodies.add(response.text)
    # 不管错在哪一处，说法都一样：猜口令的人分不出「学生存在」和「口令不对」。
    assert len(bodies) <= 2
    assert _view(world, good).status_code == 200


def test_a_token_made_for_one_student_cannot_be_turned_into_another_students(world):
    mine = world.link("xiaoming")
    other_hex = world.ids["xiaohong"].removeprefix("u_")
    _hex, link_id, mac = mine.split("-", 2)
    assert _view(world, f"{other_hex}-{link_id}-{mac}").status_code == 404


def test_changing_the_server_secret_switches_every_link_off(world, monkeypatch):
    token = world.link("xiaoming")
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.load_or_create_auth_secret", lambda: "another-secret"
    )
    assert _view(world, token).status_code == 404


def test_the_stored_record_holds_no_secret(world, mu_isolated_root):
    token = world.link("xiaoming")
    uid = world.ids["xiaoming"]
    file = mu_isolated_root / "data" / "system" / "parent-links" / f"{uid}.json"
    stored = json.loads(file.read_text(encoding="utf-8"))
    assert set(stored) == {"link_id", "created_at", "created_by"}
    assert stored["created_by"] == "admin"
    assert token not in file.read_text(encoding="utf-8")


def test_a_damaged_record_reads_as_no_link_instead_of_crashing(world, mu_isolated_root):
    token = world.link("xiaoming")
    uid = world.ids["xiaoming"]
    file = mu_isolated_root / "data" / "system" / "parent-links" / f"{uid}.json"
    for damaged in (b"{nope", b"\xff\xfe\x00{"):
        file.write_bytes(damaged)
        assert _view(world, token).status_code == 404
        assert world.client.get("/api/auth/users/xiaoming/parent-link").status_code == 503


# ---------------------------------------------------------------------------
# 家长页里有什么
# ---------------------------------------------------------------------------


def test_the_page_counts_questions_by_day_and_shows_the_plan(world):
    for when in (
        _beijing(2026, 12, 9, 22),  # 在 14 天图里，但不在最近 7 天，也不在这一周
        _beijing(2026, 12, 13, 23, 50),
        _beijing(2026, 12, 14, 9),
        _beijing(2026, 12, 14, 9, 30),
        _beijing(2026, 12, 16, 11),
    ):
        world.ask("xiaoming", when)
    world.ask("xiaohong", _beijing(2026, 12, 16, 8))  # 别的学生的提问不算
    token = world.link("xiaoming")

    response = _view(world, token)
    assert response.status_code == 200
    body = response.json()
    assert body["student_name"] == "xiaoming" and body["grade"] == 8
    assert (body["week"]["days"], body["week"]["questions"]) == (2, 3)
    assert (body["recent"]["days"], body["recent"]["questions"]) == (3, 4)
    assert body["last_asked_at"].startswith("2026-12-16T11:00")
    daily = body["daily"]
    assert [day["date"] for day in daily][-1] == "2026-12-16" and len(daily) == 14
    assert daily[0]["date"] == "2026-12-03"
    by_date = {day["date"]: day["questions"] for day in daily}
    assert by_date["2026-12-14"] == 2 and by_date["2026-12-15"] == 0
    assert by_date["2026-12-09"] == 1 and by_date["2026-12-16"] == 1
    assert body["quota"]["state"] in {"none", "ok", "tight", "expired", "held"}


def test_the_page_never_carries_what_was_asked_or_cost_figures(world):
    secret = "我不想让家长知道我在问什么"
    world.ask("xiaoming", _beijing(2026, 12, 16, 9), text=secret)
    token = world.link("xiaoming")
    response = _view(world, token)
    assert secret not in response.text
    body = response.json()
    assert set(body) == {
        "student_name",
        "grade",
        "generated_at",
        "week",
        "recent",
        "last_asked_at",
        "daily",
        "study",
        "quota",
    }
    assert set(body["study"]) == {"days", "answered", "first_try", "full_solutions"}
    assert set(body["quota"]) == {
        "state",
        "plan_name",
        "total_percent",
        "week_percent",
        "expires_at",
        "reset_at",
    }
    for key in ("points", "units", "cost", "model", "session", "message"):
        assert key not in response.text.lower().replace("plan_name", "")


def _practise(world, username: str, *answers: dict) -> None:
    """学生在出题卡片上作答：写进学生自己的聊天库，和真的一样走存储那一层。"""
    from deeptutor.multi_user.paths import get_path_service_for_scope, scope_for_user
    from deeptutor.services.session.sqlite_store import SQLiteSessionStore

    scope = scope_for_user(world.ids[username], is_admin=False)
    path = get_path_service_for_scope(scope).get_chat_history_db()
    path.parent.mkdir(parents=True, exist_ok=True)
    store = SQLiteSessionStore(path)
    session = asyncio.run(store.create_session("练习"))
    for answer in answers:
        entry = {
            "turn_id": "t1",
            "question": "保密的题目",
            "question_type": "choice",
            "correct_answer": "A",
            "user_answer": "A",
            "is_correct": True,
            **answer,
        }
        asyncio.run(store.upsert_notebook_entries(session["id"], [entry]))
    with sqlite3.connect(path) as conn:  # 存储用真实时间记作答时刻，测试里的「现在」是 NOW
        conn.execute("UPDATE notebook_entries SET created_at = ?", (NOW.timestamp() - 3600,))


def test_the_page_tells_solved_alone_from_solved_after_seeing_the_answer(world):
    _practise(
        world,
        "xiaoming",
        {"question_id": "q1"},
        {"question_id": "q2", "user_answer": "B", "is_correct": False},
        # 答错之后卡片亮出答案，再改对：做过，但不是独立做对。
        {"question_id": "q3", "user_answer": "C", "is_correct": False},
        {"question_id": "q3", "user_answer": "A", "is_correct": True},
    )
    world.ask("xiaoming", _beijing(2026, 12, 15, 9), mode="deep_solve")
    world.ask("xiaoming", _beijing(2026, 12, 15, 10), mode="deep_solve", outcome="failed")
    world.ask("xiaoming", _beijing(2026, 12, 15, 11))
    world.ask("xiaoming", _beijing(2026, 12, 1, 11), mode="deep_solve")  # 7 天以前

    response = _view(world, world.link("xiaoming"))

    assert response.json()["study"] == {
        "days": 7,
        "answered": 3,
        "first_try": 1,
        "full_solutions": 1,
    }
    assert "保密的题目" not in response.text
    # 别的学生的练习不会串过来。
    assert _view(world, world.link("xiaohong")).json()["study"]["answered"] == 0


def test_a_practice_record_that_cannot_be_read_is_left_out_and_the_page_still_opens(world):
    from deeptutor.multi_user.paths import get_path_service_for_scope, scope_for_user

    scope = scope_for_user(world.ids["xiaoming"], is_admin=False)
    path = get_path_service_for_scope(scope).get_chat_history_db()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"this is not a database" * 100)

    response = _view(world, world.link("xiaoming"))

    assert response.status_code == 200
    assert response.json()["study"] is None


def test_a_student_with_no_questions_shows_zeros_not_an_error(world):
    token = world.link("xiaohong")
    body = _view(world, token).json()
    assert body["week"] == {"days": 0, "questions": 0}
    assert body["last_asked_at"] is None
    assert sum(day["questions"] for day in body["daily"]) == 0
    assert body["study"] == {"days": 7, "answered": 0, "first_try": 0, "full_solutions": 0}
    assert body["grade"] is None


def test_the_response_is_not_cached_indexed_or_passed_on_in_a_referrer(world):
    token = world.link("xiaoming")
    for response in (_view(world, token), _view(world, "nope-" + token)):
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["referrer-policy"] == "no-referrer"
        assert "noindex" in response.headers["x-robots-tag"]


def test_a_disabled_student_closes_the_page_and_enabling_opens_it_again(world):
    token = world.link("xiaoming")
    off = world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": True})
    assert off.status_code == 200, off.text
    assert _view(world, token).status_code == 404
    on = world.client.put("/api/auth/users/xiaoming/disabled", json={"disabled": False})
    assert on.status_code == 200, on.text
    assert _view(world, token).status_code == 200


def test_an_unreadable_ledger_says_temporarily_unavailable_not_a_stack_trace(world, monkeypatch):
    token = world.link("xiaoming")

    def broken():
        raise RuntimeError("ledger is on fire")

    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", broken)
    response = _view(world, token)
    assert response.status_code == 503
    assert "fire" not in response.text


def test_the_public_router_has_one_read_only_route():
    """这个路由器不带登录守卫：多一条路由（尤其是能写的）就是多一个对外的口子。"""
    from deeptutor.api.routers.parent_view import router

    found = {
        (method, route.path)
        for route in router.routes
        for method in getattr(route, "methods", None) or ()
    }
    assert found == {("GET", "/{token}")}


def test_the_chart_covers_exactly_the_last_fourteen_beijing_days():
    from deeptutor.services.parent_view import daily_questions

    starts = [
        _beijing(2026, 12, 2, 23, 59).isoformat(),  # 15 天前：图外
        _beijing(2026, 12, 3, 0, 1).isoformat(),  # 第一格
        "2026-12-15T16:30:00+00:00",  # 北京时间 12-16 00:30：算今天
        (NOW + timedelta(hours=2)).isoformat(),  # 未来：不数
        "garbage",
    ]
    days = daily_questions(starts, NOW.timestamp())
    assert len(days) == 14
    assert days[0] == {"date": "2026-12-03", "questions": 1}
    assert days[-1] == {"date": "2026-12-16", "questions": 1}
    assert sum(day["questions"] for day in days) == 2


def test_a_wrongly_shaped_student_id_is_refused_before_touching_the_disk():
    from deeptutor.multi_user import parent_links

    for bad in ("", "local-admin", "u_../x", "u_" + "g" * 32):
        with pytest.raises(ValueError):
            parent_links.get_link(bad)
        with pytest.raises(ValueError):
            parent_links.create_link(bad, created_by="admin")
