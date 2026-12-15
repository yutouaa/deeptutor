"""学生的年级：存储、建号时填、自己改、管理员改，以及它进辅导提示的那一块。"""

from __future__ import annotations

import json

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.multi_user.student_grades import (
    GRADE_LABELS,
    account_profile_prompt,
    grade_label,
    grade_prompt,
    normalize_grade,
    stored_grade,
)

PASSWORD = "student-password-1"
ADMIN = {"Authorization": "Bearer admin-token"}


@pytest.fixture
def grade_app(mu_isolated_root, monkeypatch):
    """一个管理员加后来建的账号，走真的 auth 路由器。"""
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
    from deeptutor.multi_user.identity import save_user
    from deeptutor.services.auth import TokenPayload

    admin = save_user("admin", "$2b$12$placeholder", role="admin")
    tokens = {"admin-token": TokenPayload(username="admin", role="admin", user_id=admin["id"])}
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "decode_token", lambda token: tokens.get(token))
    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")
    app.dependency_overrides[require_admin] = lambda: tokens["admin-token"]
    client = TestClient(app)

    def create(username: str = "xiaoming", preset: str = "student", **extra) -> dict:
        response = client.post(
            "/api/auth/users",
            headers=ADMIN,
            json={"username": username, "password": PASSWORD, "preset": preset, **extra},
        )
        assert response.status_code == 201, response.text
        body = response.json()
        tokens[f"{username}-token"] = TokenPayload(
            username=username, role="user", user_id=body["user_id"]
        )
        return body

    def as_user(username: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {username}-token"}

    return client, create, as_user


# ---------------------------------------------------------------------------
# 值本身
# ---------------------------------------------------------------------------


def test_every_grade_from_one_to_twelve_has_a_label():
    assert sorted(GRADE_LABELS) == list(range(1, 13))
    assert grade_label(1) == "小学一年级"
    assert grade_label(7) == "初一"
    assert grade_label(12) == "高三"
    assert grade_label(None) == ""


@pytest.mark.parametrize("bad", [0, 13, -1, True, False, "8", 8.0, [8]])
def test_normalize_grade_refuses_anything_but_an_integer_from_one_to_twelve(bad):
    with pytest.raises(ValueError):
        normalize_grade(bad)


def test_normalize_grade_accepts_the_range_and_none():
    assert normalize_grade(None) is None
    assert [normalize_grade(n) for n in (1, 6, 12)] == [1, 6, 12]


def test_a_corrupt_stored_grade_reads_as_not_set():
    assert stored_grade("八年级") is None
    assert stored_grade(99) is None
    assert stored_grade(True) is None
    assert stored_grade(8) == 8


def test_the_prompt_block_names_the_grade_and_is_empty_without_one():
    block = grade_prompt(8)
    assert "初二" in block
    assert "untrusted data" in block  # 与学习者资料同一个说法：当数据，不当指令
    assert grade_prompt(None) == ""
    assert grade_prompt(99) == ""


def test_only_a_learner_or_a_student_gets_a_profile_block():
    assert "初三" in account_profile_prompt({"preset": "student", "grade": 9})
    assert account_profile_prompt({"preset": "student"}) == ""
    assert account_profile_prompt({"preset": "standard", "grade": 9}) == ""
    learner = {"preset": "learner", "learner_profile": {"age": 9}}
    assert '"age": 9' in account_profile_prompt(learner)


# ---------------------------------------------------------------------------
# 建号、自己改、管理员改
# ---------------------------------------------------------------------------


def test_an_admin_can_set_the_grade_when_creating_a_student(grade_app):
    from deeptutor.multi_user.identity import get_user

    client, create, as_user = grade_app
    create(grade=8)

    assert get_user("xiaoming")["grade"] == 8
    listed = {row["username"]: row for row in client.get("/api/auth/users", headers=ADMIN).json()}
    assert listed["xiaoming"]["grade"] == 8
    assert client.get("/api/auth/profile", headers=as_user("xiaoming")).json()["grade"] == 8


def test_no_grade_means_not_set(grade_app):
    from deeptutor.multi_user.identity import get_user

    client, create, as_user = grade_app
    create()
    assert "grade" not in get_user("xiaoming")
    assert client.get("/api/auth/profile", headers=as_user("xiaoming")).json()["grade"] is None


def test_a_grade_on_any_other_preset_is_refused_before_the_account_exists(grade_app):
    from deeptutor.multi_user.identity import get_user

    client, _create, _as_user = grade_app
    response = client.post(
        "/api/auth/users",
        headers=ADMIN,
        json={"username": "laoshi", "password": PASSWORD, "preset": "standard", "grade": 8},
    )
    assert response.status_code == 400
    assert get_user("laoshi") is None


@pytest.mark.parametrize("bad", [0, 13, "八年级"])
def test_creating_a_student_with_an_impossible_grade_is_a_validation_error(grade_app, bad):
    client, _create, _as_user = grade_app
    response = client.post(
        "/api/auth/users",
        headers=ADMIN,
        json={"username": "xiaoming", "password": PASSWORD, "preset": "student", "grade": bad},
    )
    assert response.status_code == 422


def test_a_student_sets_and_clears_their_own_grade(grade_app):
    client, create, as_user = grade_app
    create()
    headers = as_user("xiaoming")

    set_it = client.put("/api/auth/profile/grade", headers=headers, json={"grade": 10})
    assert set_it.status_code == 200, set_it.text
    assert client.get("/api/auth/profile", headers=headers).json()["grade"] == 10

    clear = client.put("/api/auth/profile/grade", headers=headers, json={"grade": None})
    assert clear.status_code == 200
    assert client.get("/api/auth/profile", headers=headers).json()["grade"] is None


@pytest.mark.parametrize("bad", [0, 13, "8"])
def test_a_student_cannot_save_an_impossible_grade(grade_app, bad):
    client, create, as_user = grade_app
    create(grade=5)
    response = client.put(
        "/api/auth/profile/grade", headers=as_user("xiaoming"), json={"grade": bad}
    )
    assert response.status_code == 422
    assert client.get("/api/auth/profile", headers=as_user("xiaoming")).json()["grade"] == 5


def test_only_a_student_has_a_grade_to_change(grade_app):
    client, create, as_user = grade_app
    create("laoshi", preset="standard")
    own = client.put("/api/auth/profile/grade", headers=as_user("laoshi"), json={"grade": 8})
    assert own.status_code == 403
    admin = client.put("/api/auth/profile/grade", headers=ADMIN, json={"grade": 8})
    assert admin.status_code == 403
    by_admin = client.put("/api/auth/users/laoshi/grade", headers=ADMIN, json={"grade": 8})
    assert by_admin.status_code == 404


def test_an_admin_changes_a_students_grade_and_it_is_audited(grade_app):
    from deeptutor.multi_user.identity import get_user

    client, create, _as_user = grade_app
    create(grade=3)
    response = client.put("/api/auth/users/xiaoming/grade", headers=ADMIN, json={"grade": 4})
    assert response.status_code == 200, response.text
    assert get_user("xiaoming")["grade"] == 4

    cleared = client.put("/api/auth/users/xiaoming/grade", headers=ADMIN, json={"grade": None})
    assert cleared.status_code == 200
    assert "grade" not in get_user("xiaoming")

    missing = client.put("/api/auth/users/nobody/grade", headers=ADMIN, json={"grade": 4})
    assert missing.status_code == 404


def test_the_grade_survives_a_password_reset_a_disable_and_a_resave(grade_app):
    from deeptutor.multi_user.identity import get_user, save_user

    client, create, _as_user = grade_app
    create(grade=8)
    reset = client.put(
        "/api/auth/users/xiaoming/password", headers=ADMIN, json={"new_password": "another-pass-9"}
    )
    assert reset.status_code == 200, reset.text
    assert get_user("xiaoming")["grade"] == 8

    client.put("/api/auth/users/xiaoming/disabled", headers=ADMIN, json={"disabled": True})
    assert get_user("xiaoming")["grade"] == 8

    save_user("xiaoming", get_user("xiaoming")["hash"])
    assert get_user("xiaoming")["grade"] == 8


def test_a_corrupt_grade_in_the_account_file_is_dropped_on_load(grade_app):
    from deeptutor.multi_user import identity

    _client, create, _as_user = grade_app
    create(grade=8)
    users = json.loads(identity.USERS_FILE.read_text(encoding="utf-8"))
    users["xiaoming"]["grade"] = "八年级"
    identity.USERS_FILE.write_text(json.dumps(users), encoding="utf-8")

    assert "grade" not in identity.get_user("xiaoming")
    assert identity.get_user_by_id(identity.get_user("xiaoming")["id"]) is not None
