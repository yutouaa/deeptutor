"""Run a due cron job for its owner (chat session or partner conversation)."""

from __future__ import annotations

import asyncio
import logging
import sys
from typing import Any
import uuid

from deeptutor.services.cron.service import CronJob

logger = logging.getLogger(__name__)


async def execute_job(job: CronJob) -> tuple[str, str | None]:
    """Returns ``(status, error)`` — status is ok/error/skipped."""
    from deeptutor.multi_user.identity import get_user_by_id
    from deeptutor.multi_user.models import CurrentUser
    from deeptutor.multi_user.paths import scope_for_user, user_context
    from deeptutor.services.auth import AUTH_ENABLED
    from deeptutor.services.plans.access import BillingIdentity, PlanAccessError, billing_scope
    from deeptutor.services.plans.store import get_plan_store

    if not job.owner.user_id or not job.state.dispatch_operation_id:
        return "skipped", "billing: trusted account or saved dispatch operation is missing"
    found = get_user_by_id(job.owner.user_id)
    local = job.owner.user_id == "local-admin" and job.owner.is_admin and not AUTH_ENABLED
    if not local and (
        not found
        or found[1].get("disabled")
        or (found[1].get("role") == "admin") != job.owner.is_admin
    ):
        return "skipped", "billing: saved account is no longer available"
    user = CurrentUser(
        job.owner.user_id,
        found[0] if found else "local",
        "admin" if job.owner.is_admin else "user",
        scope_for_user(job.owner.user_id, is_admin=job.owner.is_admin),
    )
    identity = BillingIdentity(
        user.id, job.state.dispatch_operation_id, uuid.uuid4().hex, "cron", user.is_admin
    )
    ledger = get_plan_store()
    try:
        with user_context(user), billing_scope(identity):
            claim = await asyncio.to_thread(
                ledger.begin_execution,
                identity,
                {
                    "job_id": job.id,
                    "due_at_ms": job.state.dispatch_due_at_ms,
                    "message": job.message,
                    "owner": vars(job.owner),
                },
            )
            if not claim["created"]:
                saved = claim
                if "result" in saved:
                    return tuple(saved["result"]["outcome"])
                return (
                    "skipped",
                    "billing: original dispatch requires reconciliation; it will not be resent",
                )
            result = await (
                _execute_partner_job(job) if job.owner.kind == "partner" else _execute_chat_job(job)
            )
            await asyncio.to_thread(
                ledger.update_execution, identity, result={"outcome": list(result)}
            )
            await asyncio.to_thread(
                ledger.finish_execution, identity, "settled" if result[0] == "ok" else "failed"
            )
            return result
    except PlanAccessError as exc:
        return "skipped", f"billing: {exc.code}"


def _reminder_prompt(job: CronJob) -> str:
    return (
        "The scheduled time has arrived. Deliver this reminder to the user now, "
        "as a brief and natural message in their language. Speak directly to them; "
        "do not narrate scheduler status or mention internal job ids.\n\n"
        f"Reminder: {job.message}"
    )


def _notification_text(text: str, *, limit: int = 240) -> str:
    compact = " ".join(str(text or "").split())
    if len(compact) <= limit:
        return compact
    return compact[: limit - 1].rstrip() + "…"


async def _maybe_send_desktop_notification(job: CronJob, text: str) -> None:
    """Best-effort local desktop notification for interactive reminders.

    DeepTutor still persists/delivers through its normal chat or partner
    channel. This is only a convenience for local macOS runs; failures are
    deliberately non-fatal because launchd/headless servers often cannot
    show notifications.
    """
    if sys.platform != "darwin":
        return
    if not text.strip():
        return
    if job.owner.kind == "partner" and (job.owner.channel or "web") != "web":
        return

    title = f"DeepTutor: {job.name or 'Reminder'}"
    body = _notification_text(text)
    try:
        proc = await asyncio.create_subprocess_exec(
            "osascript",
            "-e",
            "on run argv",
            "-e",
            "display notification (item 1 of argv) with title (item 2 of argv)",
            "-e",
            "end run",
            body,
            title,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=5)
        if proc.returncode:
            logger.debug("macOS notification failed: %s", stderr.decode(errors="ignore"))
    except Exception:
        logger.debug("macOS notification failed", exc_info=True)


async def _execute_partner_job(job: CronJob) -> tuple[str, str | None]:
    """Run the partner turn and publish the reply through the original channel."""
    from deeptutor.modules.catalog import require_module

    require_module("partners")
    from deeptutor.modules.catalog import require_module

    require_module("partners")
    from deeptutor.partners.bus.events import InboundMessage
    from deeptutor.services.partners import get_partner_manager

    instance = get_partner_manager().get_partner(job.owner.partner_id)
    if not instance or not instance.running or not instance.runner:
        return "skipped", "partner not running"

    metadata = dict(job.owner.channel_meta or {})
    metadata["_cron_job_id"] = job.id
    msg = InboundMessage(
        channel=job.owner.channel or "web",
        sender_id="cron",
        chat_id=job.owner.chat_id or "cron",
        content=_reminder_prompt(job),
        metadata=metadata,
        session_key_override=job.owner.session_key or None,
    )
    delivery_meta: dict[str, Any] = dict(job.owner.channel_meta or {})
    try:
        final = await instance.runner.process_message(msg, delivery_meta=delivery_meta)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Partner cron job %s failed", job.id)
        return "error", f"{type(exc).__name__}: {exc}"

    final = final.strip()
    if not final:
        return "error", "turn produced no answer"

    if not delivery_meta.get("_streamed"):
        from deeptutor.partners.bus.events import OutboundMessage

        delivery_meta["_cron_job_id"] = job.id
        await instance.runner.bus.publish_outbound(
            OutboundMessage(
                channel=msg.channel,
                chat_id=msg.chat_id,
                content=final,
                metadata=delivery_meta,
            )
        )
    await _maybe_send_desktop_notification(job, final)
    return "ok", None


async def _execute_chat_job(job: CronJob) -> tuple[str, str | None]:
    """Run one chat turn in the owner's scope and append the exchange to the
    originating session, so the result is waiting in their chat history."""
    from deeptutor.core.context import UnifiedContext
    from deeptutor.core.stream import StreamEventType
    from deeptutor.multi_user.models import CurrentUser
    from deeptutor.multi_user.paths import local_admin_user, scope_for_user, user_context
    from deeptutor.runtime.turn_engine import get_turn_engine
    from deeptutor.services.plans.access import current_billing_identity
    from deeptutor.services.session import get_sqlite_session_store
    from deeptutor.services.session._turn_runtime_shared import (
        _assemble_persisted_answer,
        _retracted_round_call_id,
        _should_capture_assistant_content,
    )
    from deeptutor.services.workspace.context import resolve_workspace_scope, workspace_context
    from deeptutor.services.workspace.models import WorkspaceError

    if job.owner.is_admin:
        user = local_admin_user()
    else:
        user = CurrentUser(
            id=job.owner.user_id,
            username=job.owner.user_id,
            role="user",
            scope=scope_for_user(job.owner.user_id, is_admin=False),
        )

    prompt = _reminder_prompt(job)
    with user_context(user):
        try:
            scope = resolve_workspace_scope(job.owner.workspace_id)
        except WorkspaceError:
            return "error", "workspace no longer exists"
        with workspace_context(scope):
            store = get_sqlite_session_store()
            session = await store.get_session(job.owner.session_id)
            if session is None:
                return "error", "session no longer exists"
            from deeptutor.multi_user.model_access import apply_allowed_llm_selection
            from deeptutor.services.model_selection.runtime import (
                activate_llm_selection,
                reset_llm_selection,
            )

            selection = apply_allowed_llm_selection(
                (session.get("preferences") or {}).get("llm_selection")
            )
            _, llm_token = activate_llm_selection(selection)

            history = await store.get_messages_for_context(job.owner.session_id)
            context = UnifiedContext(
                session_id=job.owner.session_id,
                user_message=prompt,
                conversation_history=[
                    {"role": m.get("role"), "content": m.get("content")}
                    for m in history
                    if m.get("role") in {"user", "assistant"} and m.get("content")
                ],
                active_capability="chat",
                language=job.owner.language or "en",
                metadata={
                    "turn_id": f"cron-{job.id}-{uuid.uuid4().hex[:8]}",
                    "source": "cron",
                    "cron_job_id": job.id,
                },
            )

            final_text = ""
            errors: list[str] = []
            segments: list[tuple[str | None, str]] = []
            retracted: set[str] = set()
            failure = None
            try:
                async for event in get_turn_engine().execute(context):
                    meta: dict[str, Any] = event.metadata or {}
                    if event.type == StreamEventType.RESULT and event.source == "chat":
                        final_text = str(meta.get("response") or "")
                    elif event.type == StreamEventType.ERROR and event.content:
                        errors.append(event.content)
                    if _should_capture_assistant_content(event):
                        segments.append((meta.get("call_id"), event.content))
                    call_id = _retracted_round_call_id(event)
                    if call_id:
                        retracted.add(call_id)
            except Exception as exc:
                failure = exc
                errors.append(str(exc))
                if not segments and getattr(exc, "partial_text", ""):
                    segments.append((None, exc.partial_text))
            finally:
                reset_llm_selection(llm_token)

            unfinished = bool(failure or errors or not final_text.strip())
            final_text = final_text or _assemble_persisted_answer(segments, retracted)
            if not final_text.strip():
                if failure:
                    raise failure
                return "error", (errors[-1] if errors else "turn produced no answer")

            billing = current_billing_identity()
            metadata = {
                "cron_job_id": job.id,
                "partial": unfinished,
                **({"operation_id": billing.operation_id} if billing else {}),
            }
            await store.add_message(
                session_id=job.owner.session_id,
                role="user",
                content=prompt,
                capability="chat",
                metadata=metadata,
            )
            await store.add_message(
                session_id=job.owner.session_id,
                role="assistant",
                content=final_text,
                capability="chat",
                metadata=metadata,
            )
            if unfinished:
                if billing:
                    from deeptutor.services.plans.store import get_plan_store

                    await asyncio.to_thread(
                        get_plan_store().update_execution,
                        billing,
                        partial_result={
                            "session_id": job.owner.session_id,
                            "content": final_text,
                            "unfinished": True,
                        },
                    )
                if failure:
                    raise failure
                return "error", (errors[-1] if errors else "turn produced no final answer")
            await _maybe_send_desktop_notification(job, final_text)
        return "ok", None


__all__ = ["execute_job"]
