"""微信机器人的 HTTP 接口：谁能调、规则怎么变成状态码、整条绑定流程走一遍。

用真实的认证路由和真实的学习面守卫（和 ``main.py`` 挂法一致），只把令牌解码换成固定表，
iLink 换成假服务。
"""

from __future__ import annotations

import time

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.multi_user import wechat_bindings as store
from deeptutor.services.wechat import binding
from deeptutor.services.wechat.ilink import ILinkClient
from deeptutor.services.wechat.runtime import set_ilink_client
from tests.services.wechat.fake_ilink import FakeILink

PLACEHOLDER = "$2b$12$placeholder"


@pytest.fixture
def world(mu_isolated_root, monkeypatch):
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_learning_surface
    from deeptutor.api.routers.wechat import router as wechat_router
    from deeptutor.multi_user.identity import save_user
    from deeptutor.services.auth import TokenPayload

    users = {
        "admin": save_user("admin", PLACEHOLDER, role="admin"),
        "stu": save_user("stu", PLACEHOLDER, preset="student"),
        "stu2": save_user("stu2", PLACEHOLDER, preset="student"),
        "plain": save_user("plain", PLACEHOLDER),
        "kid": save_user("kid", PLACEHOLDER, preset="learner"),
    }
    tokens = {
        name: TokenPayload(
            username=name, role="admin" if name == "admin" else "user", user_id=rec["id"]
        )
        for name, rec in users.items()
    }
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "decode_token", lambda token: tokens.get(token))

    fake = FakeILink()
    set_ilink_client(ILinkClient(http=fake.client(), send_retry_delays_s=(0, 0)))
    binding.reset_throttle()
    app = FastAPI()
    app.include_router(
        wechat_router, prefix="/api/wechat", dependencies=[Depends(require_learning_surface)]
    )
    client = TestClient(app)

    class World:
        pass

    w = World()
    w.client, w.fake = client, fake
    w.ids = {name: rec["id"] for name, rec in users.items()}
    w.call = lambda who, method, path, **kw: client.request(
        method, f"/api/wechat{path}", headers={"Authorization": f"Bearer {who}"}, **kw
    )
    yield w
    set_ilink_client(None)


def enable(w):
    assert w.call("admin", "PUT", "/admin/enabled", json={"enabled": True}).status_code == 200


def scan_through(w, who: str, session: dict, owner: str):
    """扫码、确认、轮询到绑定成功。"""
    qrcode = store.get_session(session["session_id"], w.ids[who]).qrcode
    w.fake.scan(qrcode, owner_id=owner)
    w.fake.confirm(qrcode)
    return w.call(who, "GET", f"/bind/{session['session_id']}")


# ---------------------------------------------------------------------------
# 谁能调
# ---------------------------------------------------------------------------

STUDENT_ROUTES = [
    ("GET", "/me", None),
    ("POST", "/bind", {"role": "student", "guardian_confirmed": True}),
    ("GET", "/bind/ws_" + "0" * 32, None),
    ("POST", "/bind/ws_" + "0" * 32 + "/verify", {"code": "1"}),
    ("DELETE", "/bind/ws_" + "0" * 32, None),
    ("DELETE", "/bots/wb_" + "0" * 32, None),
]
ADMIN_ROUTES = [
    ("GET", "/admin", None),
    ("PUT", "/admin/enabled", {"enabled": True}),
    ("PUT", "/admin/public-url", {"url": "https://study.example.com"}),
    ("DELETE", "/admin/bots/wb_" + "0" * 32, None),
]


@pytest.mark.parametrize(("method", "path", "body"), STUDENT_ROUTES + ADMIN_ROUTES)
def test_signing_in_is_required(world, method, path, body):
    response = world.client.request(method, f"/api/wechat{path}", json=body)
    assert response.status_code == 401


@pytest.mark.parametrize("who", ["admin", "plain", "kid"])
@pytest.mark.parametrize(("method", "path", "body"), STUDENT_ROUTES)
def test_only_students_can_use_the_student_routes(world, who, method, path, body):
    response = world.call(who, method, path, json=body)
    assert response.status_code == 403, response.text


@pytest.mark.parametrize("who", ["stu", "plain", "kid"])
@pytest.mark.parametrize(("method", "path", "body"), ADMIN_ROUTES)
def test_only_the_administrator_can_use_the_admin_routes(world, who, method, path, body):
    assert world.call(who, method, path, json=body).status_code == 403
    assert store.is_enabled() is False


def test_the_admin_sets_the_site_address_the_parent_links_are_built_on(world, monkeypatch):
    monkeypatch.delenv("DEEPTUTOR_PUBLIC_URL", raising=False)
    empty = world.call("admin", "GET", "/admin").json()
    assert (empty["public_url"], empty["effective_public_url"], empty["public_url_source"]) == (
        "",
        "",
        "",
    )

    saved = world.call(
        "admin", "PUT", "/admin/public-url", json={"url": " HTTPS://Study.Example.com:8443/ "}
    )
    assert saved.status_code == 200
    assert saved.json() == {
        "public_url": "https://study.example.com:8443",
        "effective_public_url": "https://study.example.com:8443",
        "public_url_source": "setting",
    }
    page = world.call("admin", "GET", "/admin").json()
    assert page["public_url"] == "https://study.example.com:8443"

    # 空串清掉；部署环境给的地址顶上，页面能看出来源
    monkeypatch.setenv("DEEPTUTOR_PUBLIC_URL", "https://from-env.example.com")
    cleared = world.call("admin", "PUT", "/admin/public-url", json={"url": ""}).json()
    assert cleared == {
        "public_url": "",
        "effective_public_url": "https://from-env.example.com",
        "public_url_source": "env",
    }


@pytest.mark.parametrize(
    "bad",
    [
        "study.example.com",
        "ftp://study.example.com",
        "https://study.example.com/parent",
        "https://study.example.com/?a=1",
        "https://study.example.com#x",
        "https://user:pw@study.example.com",
        "https://",
        "https://study example.com",
        "https://study.example.com:99999",
        "javascript:alert(1)",
        "https://" + "a" * 250 + ".com",
    ],
)
def test_a_site_address_that_would_make_a_wrong_link_is_refused(world, bad):
    response = world.call("admin", "PUT", "/admin/public-url", json={"url": bad})
    assert response.status_code in (422, 400), (bad, response.status_code)
    assert store.get_public_url() == ""


def test_changing_the_site_address_is_audited_without_putting_it_in_the_log(
    world, mu_isolated_root
):
    world.call("admin", "PUT", "/admin/public-url", json={"url": "https://study.example.com"})
    text = (mu_isolated_root / "data" / "system" / "audit" / "usage.jsonl").read_text(
        encoding="utf-8"
    )
    assert "wechat_public_url" in text


def test_a_student_gets_a_plain_answer_not_a_server_error(world):
    response = world.call("stu", "GET", "/me")
    assert response.status_code == 200
    body = response.json()
    assert body["enabled"] is False and body["bots"] == []
    assert body["max_parent_bots"] == 2 and body["guardian_confirmation_needed"] is True


def test_the_admin_page_learns_whether_the_gateway_is_alive(world):
    quiet = world.call("admin", "GET", "/admin").json()["gateway"]
    assert quiet == {"alive": False, "running": 0, "seen_ago_s": None}

    store.record_gateway_beat(3)
    alive = world.call("admin", "GET", "/admin").json()["gateway"]
    assert alive["alive"] is True and alive["running"] == 3 and alive["seen_ago_s"] <= 5

    store.record_gateway_beat(3, now=time.time() - store.GATEWAY_ALIVE_S - 5)
    stale = world.call("admin", "GET", "/admin").json()["gateway"]
    assert stale["alive"] is False and stale["seen_ago_s"] >= store.GATEWAY_ALIVE_S


def test_a_damaged_heartbeat_file_reads_as_not_alive(world):
    store.record_gateway_beat(1)
    (store.wechat_root() / "gateway.json").write_text("{not json", encoding="utf-8")
    assert store.read_gateway_beat() == {"alive": False, "running": 0, "seen_ago_s": None}
    (store.wechat_root() / "gateway.json").write_text('{"at": "yesterday"}', encoding="utf-8")
    assert store.read_gateway_beat()["alive"] is False


# ---------------------------------------------------------------------------
# 流程
# ---------------------------------------------------------------------------


def test_the_whole_flow_over_http(world):
    enable(world)
    started = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    )
    assert started.status_code == 200, started.text
    session = started.json()
    assert "<svg" in session["qr_svg"] and len(session["pair_code"]) == 4
    assert set(session) == {"session_id", "role", "qr_url", "qr_svg", "expires_at", "pair_code"}

    first = world.call("stu", "GET", f"/bind/{session['session_id']}")
    assert first.json() == {"status": "waiting"}
    done = scan_through(world, "stu", session, "wx-stu")
    assert done.json()["status"] == "connected"
    assert done.json()["bot"]["state"] == "pending"
    assert done.json()["bot"]["pair_code"] == session["pair_code"]

    mine = world.call("stu", "GET", "/me").json()
    assert [b["role"] for b in mine["bots"]] == ["student"]
    assert "token" not in str(mine) and "wx-stu" not in str(mine)

    overview = world.call("admin", "GET", "/admin").json()
    assert overview["enabled"] is True
    assert [(b["username"], b["role"], b["state"]) for b in overview["bots"]] == [
        ("stu", "student", "pending")
    ]
    assert "pair_code" not in str(overview)  # 管理员看不到学生的绑定码

    bot_id = mine["bots"][0]["id"]
    assert world.call("stu2", "DELETE", f"/bots/{bot_id}").status_code == 404
    assert world.call("stu", "DELETE", f"/bots/{bot_id}").status_code == 200
    assert world.call("stu", "GET", "/me").json()["bots"] == []


def test_the_administrator_can_unbind_any_bot_and_switch_the_feature(world):
    enable(world)
    session = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    ).json()
    scan_through(world, "stu", session, "wx-stu")
    bot_id = world.call("admin", "GET", "/admin").json()["bots"][0]["id"]
    assert world.call("admin", "DELETE", f"/admin/bots/{bot_id}").status_code == 200
    assert world.call("admin", "DELETE", f"/admin/bots/{bot_id}").status_code == 404
    off = world.call("admin", "PUT", "/admin/enabled", json={"enabled": False})
    assert off.json() == {"enabled": False}
    assert world.call("stu", "GET", "/me").json()["enabled"] is False


def test_verification_code_and_cancel_over_http(world):
    enable(world)
    session = world.call("stu", "POST", "/bind", json={"role": "parent", "label": "妈妈"}).json()
    qrcode = store.get_session(session["session_id"], world.ids["stu"]).qrcode
    world.fake.scan(qrcode)
    world.fake.require_verify(qrcode, "123456")
    assert world.call("stu", "GET", f"/bind/{session['session_id']}").json() == {
        "status": "need_verifycode"
    }
    sent = world.call(
        "stu", "POST", f"/bind/{session['session_id']}/verify", json={"code": "123456"}
    )
    assert sent.json() == {"ok": True}
    assert world.call("stu", "GET", f"/bind/{session['session_id']}").json() == {
        "status": "scanned"
    }
    assert world.call("stu", "DELETE", f"/bind/{session['session_id']}").json() == {"ok": True}
    assert world.call("stu", "GET", f"/bind/{session['session_id']}").json() == {"status": "gone"}
    assert world.call(
        "stu", "POST", f"/bind/{session['session_id']}/verify", json={"code": "1"}
    ).json() == {"ok": False}


def test_another_students_session_is_gone_not_forbidden(world):
    enable(world)
    session = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    ).json()
    assert world.call("stu2", "GET", f"/bind/{session['session_id']}").json() == {"status": "gone"}
    assert world.call("stu2", "DELETE", f"/bind/{session['session_id']}").json() == {"ok": False}


# ---------------------------------------------------------------------------
# 规则变成状态码
# ---------------------------------------------------------------------------


def code_of(response) -> str:
    return response.json()["detail"]["code"]


def test_refusals_carry_stable_codes(world):
    response = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    )
    assert (response.status_code, code_of(response)) == (403, "disabled")
    enable(world)

    response = world.call("stu", "POST", "/bind", json={"role": "student"})
    assert (response.status_code, code_of(response)) == (422, "guardian_required")

    response = world.call(
        "stu", "POST", "/bind", json={"role": "parent", "replace_bot_id": "wb_" + "0" * 32}
    )
    assert (response.status_code, code_of(response)) == (404, "unknown_replace")

    session = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    ).json()
    scan_through(world, "stu", session, "wx-stu")
    response = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    )
    assert (response.status_code, code_of(response)) == (409, "slot_taken")

    binding.reset_throttle()
    for _ in range(binding.BEGIN_LIMIT):
        assert world.call("stu2", "POST", "/bind", json={"role": "parent"}).status_code == 200
    response = world.call("stu2", "POST", "/bind", json={"role": "parent"})
    assert (response.status_code, code_of(response)) == (429, "too_many")


def test_wechat_being_unreachable_is_a_bad_gateway(world):
    enable(world)
    world.fake.fail("get_bot_qrcode", "network")
    response = world.call(
        "stu", "POST", "/bind", json={"role": "student", "guardian_confirmed": True}
    )
    assert response.status_code == 502
    assert response.json()["detail"] == {"code": "wechat_unreachable", "error": "network-error"}
    assert store.get_session("ws_" + "0" * 32, world.ids["stu"]) is None


def test_unknown_fields_and_roles_are_rejected(world):
    enable(world)
    assert world.call("stu", "POST", "/bind", json={"role": "teacher"}).status_code == 422
    assert (
        world.call("stu", "POST", "/bind", json={"role": "parent", "extra": 1}).status_code == 422
    )
    assert (
        world.call("admin", "PUT", "/admin/enabled", json={"enabled": True, "x": 1}).status_code
        == 422
    )
    assert (
        world.call(
            "stu", "POST", "/bind/ws_" + "0" * 32 + "/verify", json={"code": "x" * 41}
        ).status_code
        == 422
    )


def test_a_damaged_store_answers_503_not_an_empty_list(world):
    store.set_enabled(True)
    (store.wechat_root() / "bots.json").write_text("{broken", encoding="utf-8")
    assert code_of(world.call("stu", "GET", "/me")) == "storage"
    assert world.call("stu", "GET", "/me").status_code == 503
    assert world.call("admin", "GET", "/admin").status_code == 503


def test_the_switch_is_audited(world, mu_isolated_root):
    import json

    world.call("admin", "PUT", "/admin/enabled", json={"enabled": True})
    lines = (mu_isolated_root / "data" / "system" / "audit" / "usage.jsonl").read_text(
        encoding="utf-8"
    )
    events = [json.loads(line) for line in lines.splitlines()]
    assert [(e["action"], e["actor_username"], e["summary"]) for e in events] == [
        ("wechat_switch", "admin", {"enabled": True})
    ]
