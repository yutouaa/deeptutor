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
    from deeptutor.multi_user.identity import MultipleAdminsError, delete_user, set_role, save_user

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
