"""scripts/reset_admin_password.py：管理员忘记密码时的救场脚本。

用真实的账号存储和真实的 JWT 检查：重置之后旧登录必须失效，新密码必须能验证。
"""

from __future__ import annotations

import importlib.util
import io
from pathlib import Path
import sys

import pytest


def _load_script():
    module_path = Path(__file__).resolve().parents[2] / "scripts" / "reset_admin_password.py"
    spec = importlib.util.spec_from_file_location("reset_admin_password_under_test", module_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
        return module
    finally:
        sys.modules.pop(spec.name, None)


@pytest.fixture
def world(mu_isolated_root, monkeypatch):
    from deeptutor.multi_user.identity import save_user
    import deeptutor.services.auth as auth_service
    from deeptutor.services.auth import hash_password

    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "AUTH_SECRET", "unit-test-secret-not-used-anywhere")
    admin = save_user("admin", hash_password("old-password-1"), role="admin")
    student = save_user("xiaoming", hash_password("student-password-1"), preset="student")

    class World:
        pass

    w = World()
    w.script = _load_script()
    w.auth = auth_service
    w.admin = admin
    w.student = student
    w.run = lambda *argv, password="brand-new-pass-1": _run(monkeypatch, w.script, password, argv)
    return w


def _run(monkeypatch, script, password: str, argv) -> int:
    monkeypatch.setattr(sys, "stdin", io.StringIO(password + "\n"))
    return script.main([*argv, "--password-stdin"])


def test_reset_changes_the_password_and_ends_earlier_logins(world, capsys) -> None:
    from deeptutor.multi_user.identity import load_users
    from deeptutor.services.auth import verify_password

    old_token = world.auth.create_token("admin", "admin", world.admin["id"])
    assert world.auth.decode_token(old_token) is not None

    assert world.run("admin") == 0

    record = load_users()["admin"]
    assert verify_password("brand-new-pass-1", record["hash"])
    assert not verify_password("old-password-1", record["hash"])
    assert record["token_version"] == 1
    assert record["must_change_password"] is False
    assert world.auth.decode_token(old_token) is None, "重置前签发的登录必须作废"
    assert "已重置 admin 的密码" in capsys.readouterr().out
    # 重置后新签发的令牌可用
    assert world.auth.decode_token(world.auth.create_token("admin", "admin", world.admin["id"]))


def test_force_change_flag_marks_the_account(world) -> None:
    from deeptutor.multi_user.identity import load_users

    assert world.run("xiaoming", "--force-change") == 0

    assert load_users()["xiaoming"]["must_change_password"] is True


def test_unknown_account_lists_existing_ones_and_changes_nothing(world, capsys) -> None:
    from deeptutor.multi_user.identity import load_users

    before = load_users()["admin"]["hash"]

    assert world.run("nobody") == 1

    error = capsys.readouterr().err
    assert "找不到账号 nobody" in error and "admin" in error and "xiaoming" in error
    assert load_users()["admin"]["hash"] == before


def test_short_password_is_refused(world) -> None:
    from deeptutor.multi_user.identity import load_users

    before = load_users()["admin"]["hash"]

    with pytest.raises(SystemExit) as raised:
        world.run("admin", password="short")

    assert "至少 8 位" in str(raised.value)
    assert load_users()["admin"]["hash"] == before


def test_bootstrap_admin_is_explained_not_modified(world, monkeypatch, capsys) -> None:
    from deeptutor.multi_user import identity

    monkeypatch.setattr(identity, "_env_bootstrap_admin", lambda: ("boss", "$2b$12$hash"))

    assert world.run("boss") == 1

    assert "auth.json" in capsys.readouterr().err


def test_root_is_refused_when_accounts_belong_to_the_app_user(world, monkeypatch) -> None:
    from types import SimpleNamespace

    def users_file(owner: int):
        return SimpleNamespace(exists=lambda: True, stat=lambda: SimpleNamespace(st_uid=owner))

    check = world.script.refuse_root_when_data_is_owned_by_someone_else

    monkeypatch.setattr(world.script.os, "geteuid", lambda: 0, raising=False)
    with pytest.raises(SystemExit) as raised:
        check(users_file(1000))
    assert "-u deeptutor" in str(raised.value)
    check(users_file(0))  # 文件本来就是 root 的：放行

    monkeypatch.setattr(world.script.os, "geteuid", lambda: 1000, raising=False)
    check(users_file(1000))  # 已经是应用账号：放行
