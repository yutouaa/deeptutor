"""「学生体验」读的调用记录，必须就是应用替那个学生写的那一份。"""

from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.models import CurrentUser
from deeptutor.multi_user.paths import get_owner_path_service, scope_for_user
from deeptutor.services import student_experience


def test_it_reads_the_file_the_app_itself_writes_for_that_student(mu_isolated_root):
    scope = scope_for_user("u_1", is_admin=False)
    token = set_current_user(CurrentUser(id="u_1", username="x", role="user", scope=scope))
    try:
        # ``usage_ledger.ledger_path`` 就是这个目录下的 usage.sqlite3（测试里它被换掉了）。
        written = get_owner_path_service().get_user_root() / "usage.sqlite3"
    finally:
        reset_current_user(token)
    assert student_experience._usage_db("u_1").resolve() == written.resolve()
