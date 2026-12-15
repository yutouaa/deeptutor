"""删除学生账号时，他的聊天记录和照片一并删掉；套餐流水和审计日志留下。

全部用真实的账号存储、真实的认证路由、真实的会话库和附件存储，只有管理员身份靠依赖覆盖。
有两种部署都要覆盖：

* 普通部署：照片在 ``data/users/<uid>`` 里面。
* Docker 部署（设了 ``DEEPTUTOR_WORKSPACE_ROOT``）：照片在与沙箱共用的目录里，**不在**学生
  自己的目录下。只清学生目录的话，照片会原样留在服务器上，这正是这组测试要拦住的错误。
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from pathlib import Path
import shutil

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

PASSWORD = "student-password-1"
DEPLOYMENT_ENV = "DEEPTUTOR_WORKSPACE_ROOT"


@pytest.fixture(params=["plain", "docker"])
def world(request, mu_isolated_root, monkeypatch, tmp_path, as_user):
    """An admin, two students and one ordinary account behind the real auth router."""
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
    from deeptutor.multi_user import grants, paths
    from deeptutor.multi_user.identity import save_user
    import deeptutor.services.auth as auth_service
    from deeptutor.services.auth import TokenPayload, hash_password
    from deeptutor.services.login_throttle import LOGIN_THROTTLE
    from deeptutor.services.storage.attachment_store import (
        get_attachment_store,
        reset_attachment_store,
    )

    shared = tmp_path / "shared-workspace"
    if request.param == "docker":
        shared.mkdir()
        monkeypatch.setenv(DEPLOYMENT_ENV, str(shared))
    else:
        monkeypatch.delenv(DEPLOYMENT_ENV, raising=False)
    reset_attachment_store()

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

    class World:
        pass

    w = World()
    w.client = client
    w.root = mu_isolated_root
    w.mode = request.param
    w.shared = shared
    w.ids = {}

    def create(username: str, preset: str) -> str:
        response = client.post(
            "/api/auth/users", json={"username": username, "password": PASSWORD, "preset": preset}
        )
        assert response.status_code == 201, response.text
        w.ids[username] = response.json()["user_id"]
        return w.ids[username]

    def plant(username: str) -> dict[str, Path]:
        """Leave behind what a real student leaves: a chat, a photo, notes and small files."""
        from deeptutor.multi_user.identity import AUTH_DIR
        from deeptutor.services.cli_apps.state import prefs_path
        from deeptutor.services.mcp.user_config import user_mcp_path
        from deeptutor.services.session import get_session_store

        uid = w.ids[username]
        found: dict[str, Path] = {}

        async def _use_the_app() -> None:
            with as_user(uid):
                session = await get_session_store().create_session()
                store = get_attachment_store()
                await store.put(
                    session_id=session["id"],
                    attachment_id="photo-1",
                    filename="homework.png",
                    data=b"\x89PNG-student-photo",
                )
                found["photo"] = store.resolve_path(
                    session_id=session["id"], attachment_id="photo-1", filename="homework.png"
                )
                from deeptutor.services.path_service import get_path_service

                path_service = get_path_service()
                found["chat_db"] = path_service.get_chat_history_db()
                memory = path_service.get_memory_dir()
                memory.mkdir(parents=True, exist_ok=True)
                (memory / "profile.md").write_text("喜欢几何，怕分数", encoding="utf-8")
                found["memory"] = memory / "profile.md"

        asyncio.run(_use_the_app())
        assert found["photo"] is not None and found["photo"].read_bytes().startswith(b"\x89PNG")

        found["grant"] = grants.grant_path(uid)
        grants.save_grant(uid, grants.empty_grant(uid))
        secrets_dir = paths.owner_secrets_dir(uid)
        (secrets_dir / "token.json").write_text('{"refresh": "x"}', encoding="utf-8")
        found["secrets"] = secrets_dir
        found["mcp"] = user_mcp_path(uid)
        found["mcp"].write_text("{}", encoding="utf-8")
        found["cli_apps"] = prefs_path(uid)
        found["cli_apps"].parent.mkdir(parents=True, exist_ok=True)
        found["cli_apps"].write_text("{}", encoding="utf-8")
        found["avatar"] = AUTH_DIR / "avatars" / f"{uid}.png"
        found["avatar"].parent.mkdir(parents=True, exist_ok=True)
        found["avatar"].write_bytes(b"\x89PNG-avatar")
        found["workspace"] = paths.USERS_ROOT / uid
        assert all(path.exists() for path in found.values()), found
        return found

    def audit() -> list[dict]:
        file = mu_isolated_root / "data" / "system" / "audit" / "usage.jsonl"
        return [json.loads(line) for line in file.read_text(encoding="utf-8").splitlines()]

    w.create = create
    w.plant = plant
    w.audit = audit
    w.login = lambda username: client.post(
        "/api/auth/login", json={"username": username, "password": PASSWORD}
    )
    w.users = lambda: {
        user["username"]: user
        for user in client.get("/api/auth/users").json()
        if user["role"] != "admin"
    }

    # 套餐流水：一个真实的账本文件，学生有记录。
    from deeptutor.services.plans.store import get_plan_store

    w.plan_store = get_plan_store()

    create("xiaoming", "student")
    create("xiaohong", "student")
    create("wang", "standard")
    return w


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


# ---------------------------------------------------------------------------
# 删得干净
# ---------------------------------------------------------------------------


def test_deleting_a_student_removes_the_chats_the_photos_and_the_personal_files(world):
    mine = world.plant("xiaoming")
    if world.mode == "docker":
        # 这就是要拦住的错误：照片在共用工作区里，不在学生自己的目录下。
        assert not mine["photo"].is_relative_to(mine["workspace"])
        assert mine["photo"].is_relative_to(world.shared)
    else:
        assert mine["photo"].is_relative_to(mine["workspace"])

    response = world.client.delete("/api/auth/users/xiaoming")

    assert response.status_code == 200, response.text
    for name, path in mine.items():
        assert not path.exists(), f"{name} is still there: {path}"
    assert "xiaoming" not in world.users()


def test_it_touches_nothing_that_belongs_to_anyone_else(world):
    mine = world.plant("xiaoming")
    other_student = world.plant("xiaohong")
    ordinary = world.plant("wang")
    admin_settings = world.root / "data" / "user" / "settings" / "system.json"
    before = {
        "admin": _digest(admin_settings),
        "other_student_photo": _digest(other_student["photo"]),
        "ordinary_photo": _digest(ordinary["photo"]),
    }

    assert world.client.delete("/api/auth/users/xiaoming").status_code == 200

    assert not mine["photo"].exists()
    assert all(path.exists() for path in other_student.values()), other_student
    assert all(path.exists() for path in ordinary.values()), ordinary
    assert before == {
        "admin": _digest(admin_settings),
        "other_student_photo": _digest(other_student["photo"]),
        "ordinary_photo": _digest(ordinary["photo"]),
    }
    assert set(world.users()) == {"xiaohong", "wang"}


def test_the_plan_ledger_stays(world):
    import sqlite3

    uid = world.ids["xiaoming"]
    ledger = world.plan_store.path
    # 账本里有这个学生的一条记录（人工处理过一笔挂起的扣点）。
    with sqlite3.connect(ledger) as db:
        db.execute(
            "INSERT INTO reconciliation_audit VALUES (?,?,?,?)",
            ("audit-1", "turn-1", "admin", json.dumps({"account_id": uid, "kind": "manual"})),
        )
    before = _digest(ledger)
    world.plant("xiaoming")

    assert world.client.delete("/api/auth/users/xiaoming").status_code == 200

    assert ledger.exists() and _digest(ledger) == before
    with sqlite3.connect(ledger) as db:
        rows = db.execute("SELECT body FROM reconciliation_audit").fetchall()
    assert [json.loads(row[0])["account_id"] for row in rows] == [uid]
    assert world.plan_store.snapshot(uid)["status"] == "none"


def test_the_audit_log_records_the_deletion_and_which_kinds_of_data_went(world):
    world.plant("xiaoming")
    uid = world.ids["xiaoming"]

    assert world.client.delete("/api/auth/users/xiaoming").status_code == 200

    entry = world.audit()[-1]
    assert entry["action"] == "user_delete" and entry["target_user_id"] == uid
    expected = {"workspace", "grant", "secrets", "mcp_config", "cli_app_prefs", "parent_link"}
    if world.mode == "docker":
        expected.add("content")
    assert set(entry["summary"]["purged"]) == expected
    # 只有类别名：没有路径，也没有聊天内容。
    text = json.dumps(entry, ensure_ascii=False)
    assert "homework" not in text and "几何" not in text and str(world.root) not in text


def test_a_student_who_never_used_the_app_is_deleted_without_fuss(world):
    # 建号时只留下空的工作区目录、默认授权和家长链接；没传过照片，共用工作区里也还没有他的目录。
    assert world.client.delete("/api/auth/users/xiaohong").status_code == 200
    entry = world.audit()[-1]
    assert entry["action"] == "user_delete"
    assert set(entry["summary"]["purged"]) == {"workspace", "grant", "parent_link"}


# ---------------------------------------------------------------------------
# 只管学生
# ---------------------------------------------------------------------------


def test_an_ordinary_account_keeps_its_data_as_before(world):
    ordinary = world.plant("wang")

    assert world.client.delete("/api/auth/users/wang").status_code == 200

    assert "wang" not in world.users()
    assert all(path.exists() for name, path in ordinary.items() if name != "avatar")
    entry = world.audit()[-1]
    assert entry["action"] == "user_delete" and "summary" not in entry


# ---------------------------------------------------------------------------
# 删不掉时：说清楚，账号保持停用，再删一次可以重来
# ---------------------------------------------------------------------------


def _refuse_for(monkeypatch, uid: str):
    """Make removing anything of ``uid``'s workspace fail, the way a locked file would."""
    from deeptutor.multi_user import purge

    real = shutil.rmtree

    def rmtree(path, *args, **kwargs):
        if uid in str(path):
            raise PermissionError(13, "Permission denied", str(path))
        return real(path, *args, **kwargs)

    monkeypatch.setattr(purge.shutil, "rmtree", rmtree)
    return real


def test_a_cleanup_that_fails_says_so_and_leaves_a_disabled_account_to_retry(world, monkeypatch):
    from deeptutor.api.routers.auth import _PURGE_FAILED_DETAIL
    from deeptutor.multi_user import purge

    mine = world.plant("xiaoming")
    real = _refuse_for(monkeypatch, world.ids["xiaoming"])

    response = world.client.delete("/api/auth/users/xiaoming")

    assert response.status_code == 500
    assert response.json()["detail"] == _PURGE_FAILED_DETAIL
    # 账号还在，但已经停用：他进不来，数据也没被半删半留地悄悄放着。
    assert world.users()["xiaoming"]["disabled"] is True
    assert world.login("xiaoming").status_code != 200
    assert mine["photo"].exists() or mine["workspace"].exists()
    failure = world.audit()[-1]
    assert failure["action"] == "user_delete_incomplete"
    assert "workspace" in failure["summary"]["failed"] or "content" in failure["summary"]["failed"]

    # 问题排除后再删一次：这次删净，账号也删掉。
    monkeypatch.setattr(purge.shutil, "rmtree", real)
    assert world.client.delete("/api/auth/users/xiaoming").status_code == 200
    assert not any(path.exists() for path in mine.values())
    assert "xiaoming" not in world.users()


def test_in_a_batch_the_failed_student_is_reported_and_the_others_still_go(world, monkeypatch):
    from deeptutor.api.routers.auth import _PURGE_FAILED_DETAIL

    world.plant("xiaoming")
    stuck = world.plant("xiaohong")
    _refuse_for(monkeypatch, world.ids["xiaohong"])

    response = world.client.post(
        "/api/auth/users/batch-delete", json={"usernames": ["xiaoming", "xiaohong", "wang"]}
    )

    assert response.status_code == 200
    results = {row["username"]: row for row in response.json()["results"]}
    assert results["xiaoming"]["ok"] and results["wang"]["ok"]
    assert results["xiaohong"] == {
        "username": "xiaohong",
        "ok": False,
        "error": _PURGE_FAILED_DETAIL,
    }
    assert set(world.users()) == {"xiaohong"}
    assert world.users()["xiaohong"]["disabled"] is True
    assert stuck["workspace"].exists() or stuck["photo"].exists()


def test_a_symbolic_link_is_never_followed(world, tmp_path):
    from deeptutor.multi_user import paths

    elsewhere = tmp_path / "somebody-elses-files"
    elsewhere.mkdir()
    (elsewhere / "keep.txt").write_text("not yours to delete", encoding="utf-8")
    link = paths.USERS_ROOT / world.ids["xiaoming"]
    shutil.rmtree(link)  # 建号时留下的空工作区，换成指向别处的链接
    link.symlink_to(elsewhere, target_is_directory=True)

    response = world.client.delete("/api/auth/users/xiaoming")

    assert response.status_code == 500
    assert (elsewhere / "keep.txt").read_text(encoding="utf-8") == "not yours to delete"
    assert link.is_symlink()
    assert "xiaoming" in world.users()


# ---------------------------------------------------------------------------
# 函数本身：拒绝不认识的 id，可以重复执行
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_id",
    [
        "",
        "local-admin",
        "partner:abc",
        "../etc",
        "u_" + "g" * 32,
        "u_" + "a" * 31,
        "u_" + "a" * 33,
        "u_" + "a" * 32 + "\n",
        "u_" + "A" * 32,
        "u_../" + "a" * 28,
    ],
)
def test_ids_this_server_did_not_generate_are_refused_and_nothing_is_touched(
    bad_id, mu_isolated_root
):
    from deeptutor.multi_user import paths
    from deeptutor.multi_user.purge import purge_student_data

    sentinel = paths.USERS_ROOT / "u_" / "keep.txt"
    sentinel.parent.mkdir(parents=True)
    sentinel.write_text("x", encoding="utf-8")
    other = mu_isolated_root / "data" / "user" / "keep.txt"
    other.parent.mkdir(parents=True, exist_ok=True)
    other.write_text("x", encoding="utf-8")

    with pytest.raises(ValueError):
        purge_student_data(bad_id)

    assert sentinel.exists() and other.exists()


def test_purging_twice_is_harmless(world):
    from deeptutor.multi_user.purge import purge_student_data

    world.plant("xiaoming")
    uid = world.ids["xiaoming"]

    first = purge_student_data(uid)
    second = purge_student_data(uid)

    assert first.complete and "workspace" in first.removed
    assert second.complete and second.removed == ()


# ---------------------------------------------------------------------------
# 钉住：清理找的路径，就是应用自己写数据的路径
# ---------------------------------------------------------------------------


def test_the_purge_looks_exactly_where_the_app_keeps_a_students_files(world, as_user):
    from deeptutor.multi_user import grants, paths, purge
    from deeptutor.services.cli_apps.state import prefs_path
    from deeptutor.services.mcp.user_config import user_mcp_path
    from deeptutor.services.workspace import get_content_workspace_service

    uid = world.ids["xiaoming"]
    planted = world.plant("xiaoming")
    targets = {(parent / name) for _area, parent, name in purge._targets(uid)}

    assert planted["workspace"] in targets
    assert grants.grant_path(uid) in targets
    assert (paths.SYSTEM_ROOT / paths.USER_SECRETS_DIRNAME / uid) in targets
    assert paths.owner_secrets_dir(uid) in {path.resolve() for path in targets}
    assert user_mcp_path(uid) in targets
    assert prefs_path(uid) in targets

    with as_user(uid):
        service = get_content_workspace_service()
        app_side = service._deployment_content_root()
    assert app_side == purge.deployment_content_dir(uid)
    if world.mode == "docker":
        assert app_side in targets
        assert planted["photo"].is_relative_to(app_side)
    else:
        assert app_side is None


# ---------------------------------------------------------------------------
# 微信机器人：令牌和绑定记录不能留在服务器上
# ---------------------------------------------------------------------------


def _bind_wechat(world, username: str, owner: str) -> str:
    """给学生绑一个微信机器人，再留一个没扫完的二维码和网关状态。返回机器人 id。"""
    from deeptutor.multi_user import wechat_bindings as bindings

    bindings.set_enabled(True)
    uid = world.ids[username]
    bot = bindings.create_bot(
        student_id=uid,
        role=bindings.ROLE_STUDENT,
        token=f"secret-token-{username}",
        ilink_bot_id=f"{username}@im.bot",
        owner_id=owner,
        base_url="https://ilinkai.weixin.qq.com/",
    )
    bindings.save_runtime_state(
        bot.id, {"cursor": "9", "contexts": {}, "seen": ["m-1"], "extra": {"session": {"id": "s"}}}
    )
    bindings.create_session(
        student_id=uid,
        role=bindings.ROLE_PARENT,
        qrcode="qr-" + username,
        qr_url="https://example.invalid/qr",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    return bot.id


def test_deleting_a_student_removes_their_wechat_bots_tokens_and_state(world):
    from deeptutor.multi_user import wechat_bindings as bindings

    mine = _bind_wechat(world, "xiaoming", "wx-ming")
    theirs = _bind_wechat(world, "xiaohong", "wx-hong")
    state_file = bindings.wechat_root() / "state" / f"{mine}.json"
    assert state_file.exists()

    response = world.client.delete("/api/auth/users/xiaoming")

    assert response.status_code == 200, response.text
    assert bindings.get_bot(mine) is None and not state_file.exists()
    assert not bindings.has_student(world.ids["xiaoming"])
    on_disk = (bindings.wechat_root() / "bots.json").read_text(encoding="utf-8")
    assert "secret-token-xiaoming" not in on_disk and "wx-ming" not in on_disk
    # 别人的绑定原样留着
    assert bindings.get_bot(theirs) is not None
    assert (bindings.wechat_root() / "state" / f"{theirs}.json").exists()
    assert bindings.has_student(world.ids["xiaohong"])


def test_the_purge_reports_the_wechat_area_once_and_is_harmless_to_repeat(world):
    from deeptutor.multi_user.purge import purge_student_data

    _bind_wechat(world, "xiaoming", "wx-ming")
    uid = world.ids["xiaoming"]

    first = purge_student_data(uid)
    second = purge_student_data(uid)

    assert "wechat" in first.removed and first.complete
    assert "wechat" not in second.removed and second.complete


def test_a_student_who_never_used_wechat_is_purged_without_touching_the_wechat_files(world):
    from deeptutor.multi_user import wechat_bindings as bindings
    from deeptutor.multi_user.purge import purge_student_data

    assert not bindings.wechat_root().exists()
    result = purge_student_data(world.ids["xiaoming"])
    assert result.complete and "wechat" not in result.removed


def test_a_wechat_record_that_cannot_be_cleared_keeps_the_account_disabled(world, monkeypatch):
    from deeptutor.multi_user import wechat_bindings as bindings

    mine = _bind_wechat(world, "xiaoming", "wx-ming")

    def broken(_student_id: str) -> int:
        raise bindings.BindingStorageError("bots.json is not valid JSON")

    with (
        monkeypatch.context() as patch
    ):  # 不能用 monkeypatch.undo()：它会把整个测试环境的隔离也撤掉
        patch.setattr(bindings, "remove_student", broken)
        response = world.client.delete("/api/auth/users/xiaoming")

    assert response.status_code == 500
    assert world.users()["xiaoming"]["disabled"] is True
    assert bindings.get_bot(mine) is not None  # 没清掉的如实报告，账号停用着等重试
    incomplete = [e for e in world.audit() if e["action"] == "user_delete_incomplete"]
    assert incomplete and "wechat" in json.dumps(incomplete[-1], ensure_ascii=False)

    retry = world.client.delete("/api/auth/users/xiaoming")
    assert retry.status_code == 200, retry.text
    assert not bindings.has_student(world.ids["xiaoming"])


def test_a_wechat_record_that_reappears_during_the_purge_is_reported(world, monkeypatch):
    from deeptutor.multi_user import wechat_bindings as bindings
    from deeptutor.multi_user.purge import purge_student_data

    _bind_wechat(world, "xiaoming", "wx-ming")
    monkeypatch.setattr(bindings, "remove_student", lambda _student_id: 0)
    result = purge_student_data(world.ids["xiaoming"])
    assert result.failed == ("wechat",)


# ---------------------------------------------------------------------------
# 家长查看链接：学生一删，链接和它指向的页面一起没
# ---------------------------------------------------------------------------


def test_the_purge_looks_where_parent_links_are_kept(world):
    from deeptutor.multi_user import parent_links, purge

    uid = world.ids["xiaoming"]
    targets = {(parent / name) for _area, parent, name in purge._targets(uid)}
    assert parent_links.links_dir() / f"{uid}.json" in targets
    assert parent_links.links_dir().parent == purge.paths.SYSTEM_ROOT


def test_deleting_a_student_removes_the_parent_link_and_leaves_the_others(world):
    from deeptutor.multi_user import parent_links

    mine = parent_links.create_link(world.ids["xiaoming"], created_by="admin")
    theirs = parent_links.create_link(world.ids["xiaohong"], created_by="admin")
    assert parent_links.resolve_token(mine.token) == world.ids["xiaoming"]

    response = world.client.delete("/api/auth/users/xiaoming")

    assert response.status_code == 200, response.text
    assert parent_links.get_link(world.ids["xiaoming"]) is None
    assert parent_links.resolve_token(mine.token) is None
    assert parent_links.resolve_token(theirs.token) == world.ids["xiaohong"]


def test_a_student_without_a_parent_link_is_purged_without_a_parent_link_entry(world):
    from deeptutor.multi_user import parent_links
    from deeptutor.multi_user.purge import purge_student_data

    # 建号时自动有一个；管理员关掉之后，清理就没有这一项。
    assert parent_links.revoke_link(world.ids["xiaoming"]) is True
    result = purge_student_data(world.ids["xiaoming"])
    assert result.complete and "parent_link" not in result.removed
