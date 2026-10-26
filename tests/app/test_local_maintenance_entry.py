"""SDK、CLI 是显式的本地维护入口：缺少登录用户时按本地管理员运行，退出后恢复。"""

from __future__ import annotations

from deeptutor.app.facade import _local_maintenance_user
from deeptutor.multi_user.context import (
    get_current_user_or_none,
    reset_current_user,
    set_current_user,
)
from deeptutor.multi_user.models import LOCAL_ADMIN_ID
from deeptutor.multi_user.paths import local_admin_user


def test_local_entry_runs_as_the_local_admin_and_restores_the_context():
    assert get_current_user_or_none() is None
    with _local_maintenance_user():
        user = get_current_user_or_none()
        assert user is not None and user.id == LOCAL_ADMIN_ID and user.is_admin
    assert get_current_user_or_none() is None


def test_an_existing_authenticated_user_is_never_replaced():
    from deeptutor.multi_user.models import CurrentUser
    from deeptutor.multi_user.paths import scope_for_user

    student = CurrentUser(
        "student-1", "student", "user", scope_for_user("student-1", is_admin=False)
    )
    token = set_current_user(student)
    try:
        with _local_maintenance_user():
            assert get_current_user_or_none() is student
        assert get_current_user_or_none() is student
    finally:
        reset_current_user(token)
    assert local_admin_user().id == LOCAL_ADMIN_ID
