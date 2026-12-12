"""The public account contract has one administrator and ordinary students."""

from __future__ import annotations

import json

import pytest


def test_legacy_account_roles_are_persistently_normalized(mu_isolated_root):
    from deeptutor.multi_user import identity

    identity.USERS_FILE.parent.mkdir(parents=True, exist_ok=True)
    identity.USERS_FILE.write_text(
        json.dumps(
            {
                "root": {"id": "u_root", "hash": "h", "role": "admin"},
                "tess": {"id": "u_tess", "hash": "h", "role": "teacher"},
            }
        ),
        encoding="utf-8",
    )

    users = identity.load_users()

    assert {record["role"] for record in users.values()} == {"admin", "user"}
    persisted = json.loads(identity.USERS_FILE.read_text(encoding="utf-8"))
    assert persisted["tess"]["role"] == "user"


def test_second_admin_and_admin_demotion_or_deletion_are_rejected(mu_isolated_root, seed_user):
    from deeptutor.multi_user.identity import MultipleAdminsError, delete_user, save_user, set_role

    admin = seed_user("root", role="admin")
    seed_user("student")

    with pytest.raises(MultipleAdminsError):
        save_user("deputy", "hash", role="admin")
    with pytest.raises(MultipleAdminsError):
        set_role("student", "admin")
    with pytest.raises(ValueError, match="cannot be demoted"):
        set_role("root", "user")
    with pytest.raises(ValueError, match="cannot be deleted"):
        delete_user("root")

    assert admin["role"] == "admin"
    assert save_user("student", "hash", role="user")["role"] == "user"


def test_multiple_persisted_admins_block_loading(mu_isolated_root):
    from deeptutor.multi_user import identity
    from deeptutor.multi_user.identity import MultipleAdminsError

    identity.USERS_FILE.parent.mkdir(parents=True, exist_ok=True)
    identity.USERS_FILE.write_text(
        json.dumps(
            {
                "one": {"id": "u_one", "hash": "h", "role": "admin"},
                "two": {"id": "u_two", "hash": "h", "role": "admin"},
            }
        ),
        encoding="utf-8",
    )

    with pytest.raises(MultipleAdminsError, match="multiple administrator"):
        identity.load_users()


def test_bootstrap_admin_blocks_student_promotion_without_writing(mu_isolated_root, monkeypatch):
    from deeptutor.multi_user import identity
    from deeptutor.services import auth as auth_service

    monkeypatch.setattr(auth_service, "AUTH_USERNAME", "operator")
    monkeypatch.setattr(auth_service, "AUTH_PASSWORD_HASH", "bootstrap-fixture-hash")
    identity.save_user("student", "student-fixture-hash", role="user")
    # save_user 写出的记录还没有 must_change_password，第一次读取会把文件整理成标准形状
    # 并重写一次。这是正常的格式整理，不属于「拒绝晋升时不许写」要防的事：先整理，再记字节。
    identity.load_users()
    before = identity.USERS_FILE.read_bytes()
    writes = []
    original_write = identity._write_users

    def record_write(users):
        writes.append(users)
        original_write(users)

    monkeypatch.setattr(identity, "_write_users", record_write)
    with pytest.raises(identity.MultipleAdminsError, match="Only one administrator"):
        identity.set_role("student", "admin")

    assert writes == []
    assert identity.USERS_FILE.read_bytes() == before
    assert json.loads(before)["student"]["role"] == "user"
    users = identity.load_users("operator", "bootstrap-fixture-hash")
    assert users["operator"]["role"] == "admin"
    assert users["operator"]["hash"] == "bootstrap-fixture-hash"
    assert "operator" not in json.loads(identity.USERS_FILE.read_text(encoding="utf-8"))


@pytest.mark.parametrize("username,password_hash", [("", ""), ("operator", ""), ("", "hash")])
def test_role_promotion_requires_complete_bootstrap_credentials(
    mu_isolated_root,
    monkeypatch,
    username,
    password_hash,
):
    from deeptutor.multi_user import identity
    from deeptutor.services import auth as auth_service

    monkeypatch.setattr(auth_service, "AUTH_USERNAME", username)
    monkeypatch.setattr(auth_service, "AUTH_PASSWORD_HASH", password_hash)
    identity.USERS_FILE.parent.mkdir(parents=True, exist_ok=True)
    identity._write_users({"student": identity._canonical_record("student", "stored-hash")})
    assert identity.set_role("student", "admin") is True
    assert identity.load_users()["student"]["role"] == "admin"


def test_bootstrap_same_name_keeps_the_stored_account_hash(mu_isolated_root, monkeypatch):
    from deeptutor.multi_user import identity
    from deeptutor.services import auth as auth_service

    monkeypatch.setattr(auth_service, "AUTH_USERNAME", "operator")
    monkeypatch.setattr(auth_service, "AUTH_PASSWORD_HASH", "bootstrap-fixture-hash")
    identity.save_user("operator", "stored-fixture-hash", role="admin")
    assert identity.set_role("operator", "admin") is True
    users = identity.load_users("operator", "bootstrap-fixture-hash")
    assert users["operator"]["hash"] == "stored-fixture-hash"
    assert (
        json.loads(identity.USERS_FILE.read_text(encoding="utf-8"))["operator"]["hash"]
        == "stored-fixture-hash"
    )
