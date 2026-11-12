"""真实持久dispatch归属和重放；模型/通知均为离线stub。"""

from copy import deepcopy

import pytest

from deeptutor.services.cron import executor
from deeptutor.services.cron.service import CronJob, CronJobState, CronOwner, CronSchedule
from deeptutor.services.plans.access import BillingIdentity, current_billing_identity
from deeptutor.services.plans.store import PlanStore

_REAL_CHAT_JOB = executor._execute_chat_job


@pytest.fixture
def dispatch(tmp_path, monkeypatch):
    from deeptutor.multi_user import identity, paths
    from deeptutor.services import auth
    from deeptutor.services.plans import store as store_module

    store = PlanStore(tmp_path / "plans.sqlite3")
    record = {"id": "student", "role": "user", "disabled": False}
    monkeypatch.setattr(paths, "USERS_ROOT", tmp_path / "users")
    monkeypatch.setattr(paths, "ADMIN_WORKSPACE_ROOT", tmp_path / "data")
    monkeypatch.setattr(paths, "_path_services", {})
    monkeypatch.setattr(
        identity,
        "get_user_by_id",
        lambda account: ("student", record) if account == "student" else None,
    )
    monkeypatch.setattr(auth, "AUTH_ENABLED", True)
    monkeypatch.setattr(store_module, "get_plan_store", lambda: store)
    calls = []

    async def run(job):
        payer = current_billing_identity()
        assert payer.account_id == "student" and not payer.is_admin
        calls.append((job.id, payer.operation_id))
        return "ok", None

    monkeypatch.setattr(executor, "_execute_chat_job", run)
    job = CronJob(
        "job",
        "提醒",
        "保存的内容",
        CronSchedule("every", every_seconds=60),
        CronOwner("chat", user_id="student", session_id="session"),
        state=CronJobState(dispatch_operation_id="cron-job-due", dispatch_due_at_ms=123),
    )
    return job, store, record, calls


@pytest.mark.asyncio
async def test_dispatch_repeat_after_restart_replays_same_saved_outcome(dispatch):
    job, store, record, calls = dispatch
    assert await executor.execute_job(job) == ("ok", None)
    assert await executor.execute_job(deepcopy(job)) == ("ok", None)
    assert calls == [("job", "cron-job-due")]
    assert store.settlement("cron-job-due", "student")["state"] == "settled"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "mutation", ["missing_account", "missing_operation", "disabled", "role_changed"]
)
async def test_unavailable_saved_actor_or_dispatch_refuses_before_effect(dispatch, mutation):
    job, store, record, calls = dispatch
    if mutation == "missing_account":
        job.owner.user_id = ""
    elif mutation == "missing_operation":
        job.state.dispatch_operation_id = None
    elif mutation == "disabled":
        record["disabled"] = True
    else:
        record["role"] = "admin"
    status, error = await executor.execute_job(job)
    assert status == "skipped" and error.startswith("billing:")
    assert calls == []


@pytest.mark.asyncio
async def test_unknown_prior_dispatch_does_not_resend_and_changed_body_cannot_reuse_id(dispatch):
    job, store, record, calls = dispatch
    identity = BillingIdentity("student", job.state.dispatch_operation_id, "old-worker", "cron")
    store.begin_execution(
        identity,
        {"job_id": job.id, "due_at_ms": 123, "message": job.message, "owner": vars(job.owner)},
    )
    status, error = await executor.execute_job(job)
    assert status == "skipped" and "reconciliation" in error
    job.message = "altered"
    assert await executor.execute_job(job) == ("skipped", "billing: operation_conflict")
    assert calls == []


@pytest.mark.asyncio
@pytest.mark.parametrize("partial_source", ["stream", "exception"])
async def test_failed_cron_keeps_visible_partial_in_original_session(
    dispatch, tmp_path, monkeypatch, partial_source
):
    from deeptutor.core.stream import StreamEvent, StreamEventType
    from deeptutor.multi_user import model_access
    from deeptutor.runtime import turn_engine
    from deeptutor.services import session
    from deeptutor.services.model_selection import runtime
    from deeptutor.services.plans.access import PlanAccessError
    from deeptutor.services.session.sqlite_store import SQLiteSessionStore

    job, ledger, record, calls = dispatch
    chat = SQLiteSessionStore(tmp_path / "chat.db")
    created = await chat.ensure_session(job.owner.session_id)
    job.owner.session_id = created["id"]
    monkeypatch.setattr(session, "get_sqlite_session_store", lambda: chat)
    monkeypatch.setattr(model_access, "apply_allowed_llm_selection", lambda selection: selection)
    monkeypatch.setattr(runtime, "activate_llm_selection", lambda selection: (None, None))
    monkeypatch.setattr(runtime, "reset_llm_selection", lambda token: None)
    monkeypatch.setattr(executor, "_execute_chat_job", _REAL_CHAT_JOB)

    class Engine:
        async def execute(self, context):
            calls.append(context.session_id)
            if partial_source == "stream":
                yield StreamEvent(
                    type=StreamEventType.CONTENT,
                    content="Visible unfinished answer",
                    source="chat",
                )
            error = PlanAccessError("ledger_unavailable", "controlled settlement failure")
            if partial_source == "exception":
                error.partial_text = "Visible unfinished answer"
            raise error

    monkeypatch.setattr(turn_engine, "get_turn_engine", lambda: Engine())
    assert await executor.execute_job(job) == ("skipped", "billing: ledger_unavailable")
    messages = await chat.get_messages(job.owner.session_id)
    answer = next(row for row in messages if row["role"] == "assistant")
    assert (
        answer["content"] == "Visible unfinished answer" and answer["metadata"]["partial"] is True
    )
    saved = ledger.operation(job.state.dispatch_operation_id, "student")
    assert saved["status"] == "unknown" and saved["partial_result"]["content"] == answer["content"]
    await executor.execute_job(job)
    assert calls == [job.owner.session_id]
