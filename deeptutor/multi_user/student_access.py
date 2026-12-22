"""Student accounts: the invite-only paid-beta preset and its server-side limits.

A ``student`` account is an ordinary ``user`` whose preset says "chat only".
The browser hides everything else (the allowlist student shell), but the browser
is not the boundary — this module is. It enforces, on the server:

* **Modes.** Only plain chat, deep solve and deep question; never a reading,
  mastery or other workspace mode.
* **Turn payload.** Tools, knowledge bases, web search, partners and non-image
  attachments are stripped before a turn is admitted, whatever the client sent.
* **Built-in tools.** ``enabled_tools`` only gates the user-toggleable tools;
  the always-on built-ins (``web_fetch``, ``github``, ``cron``, memory and
  learning tools) bypass it. ``student_builtin_tools`` is the matching
  whitelist for that layer. The workspace surface (files, notes, the export
  card) bypasses even that whitelist, so ``student_turn_tool_limits`` names
  it for the pipelines that compose their own tool list.
* **API surface.** Default-deny, reusing the learning-account "chat" surface
  plus the plan, settings and own-photo reads a chat page needs, minus voice
  and workspace self-management, minus the settings page's own routes (UI
  preferences, drafts, page layout, typography) and minus the learning hub
  that shares that surface (mastery paths, calendar, task board, question
  notebook).

Admins and every other preset are untouched: each helper answers "not a
student" before doing anything.
"""

from __future__ import annotations

from typing import Any

from .context import get_current_user_or_none

STUDENT_PRESET = "student"

#: Modes a student can start: 问答 (chat), 解题 (deep_solve), 出题 (deep_question).
STUDENT_CAPABILITIES: frozenset[str] = frozenset({"chat", "deep_solve", "deep_question"})

#: Built-in auto-mounted tools a student turn may mount. ``ask_user`` is the
#: clarification card every chat surface keeps; everything else that rides on
#: every turn (``web_fetch``, ``github``, ``cron``, ``write_memory``,
#: ``learning_*``) is not part of the student product.
STUDENT_BUILTIN_TOOLS: tuple[str, ...] = ("ask_user",)

#: Tools that mount on a chat turn whatever the built-in whitelist says: the
#: workspace surface (the user's files and notes) and its export-authorization
#: card. A student has no files page, no notebook and no card to approve an
#: export, so a turn that offered them would write files nobody can open.
#: Kept in step with ``WORKSPACE_BASELINE_TOOLS`` (+ ``workspace_export``) by a
#: test, so this module need not import the agents package.
STUDENT_SUPPRESSED_TOOLS: tuple[str, ...] = (
    "workspace_list",
    "workspace_read",
    "workspace_search",
    "workspace_present",
    "write_note",
    "search_notes",
    "workspace_export",
)

#: ``UnifiedContext.metadata`` flag the turn executor sets on a student's turn,
#: so the pipelines can tell it apart without looking the account up again.
STUDENT_TURN_FLAG = "student_account"

#: Image attachments only: photographing a problem or a wrong answer is the
#: main way students talk to the tutor (2026-12-04), and documents would
#: bring unbounded text into a metered prompt.
STUDENT_ATTACHMENT_TYPES: frozenset[str] = frozenset({"image"})

#: Routes inside the learning "chat" surface that a student still may not call.
#: Voice runs on deployment-wide speech providers that no plan meters,
#: workspace self-management is the account owner's concern, and the
#: predicted-next-message hint is a model call after every reply that a
#: student's points should not pay for.
#:
#: 设置页自己的几条接口也在这里：界面偏好、设置草稿、页面布局、正文字号行距。
#: 官方把它们和聊天一起放进学习账号的 "chat" 面，学生却没有设置页：界面语言在建账号时
#: 就写好了（``seed_student_defaults``），页面布局固定（前端的 ``STUDENT_PAGE_CUSTOMIZATION``），
#: 字号行距没有入口。这几条留着只会让学生能往自己的账号目录里写东西，读出来的也永远是默认值。
#: 聊天页自己要读的两条设置（模型选项 ``/api/settings/llm-options``、附件限制
#: ``/api/settings/chat-attachments``）不在此列。登录时读语言用的 ``GET /api/settings/ui``
#: 是公开路由，不经过这道守卫，也不受影响。
STUDENT_DENIED_ROUTES: frozenset[tuple[str, str]] = frozenset(
    {
        ("POST", "/api/voice/stt"),
        ("POST", "/api/voice/tts"),
        ("GET", "/api/sessions/{session_id}/ask-hint"),
        ("PUT", "/api/settings/workspace"),
        ("POST", "/api/settings/workspace/validate"),
        ("POST", "/api/settings/workspace/registrations"),
        ("PATCH", "/api/settings/workspace/registrations/{workspace_id}"),
        ("PUT", "/api/settings/ui"),
        ("PUT", "/api/settings/draft"),
        ("DELETE", "/api/settings/draft"),
        ("GET", "/api/settings/display"),
        ("GET", "/api/settings/page-customization"),
        ("PUT", "/api/settings/page-customization/chat"),
        ("PUT", "/api/settings/page-customization/learning"),
    }
)

#: 学习中心自己的四组接口：掌握路径、日历、任务看板、错题本。官方把它们和聊天
#: 一起放在学习账号的 "chat" 面里（见 ``auth.py`` 的 ``_learning_surface_for_path``），
#: 但学生产品里没有这些页面，也不该有这些数据。按路由模板的前缀整组拒绝，而不是
#: 一条条列：官方每个版本都会在这些前缀下加新路由（v1.7.6 就加了
#: ``PUT /api/mastery-paths/topics/{path_id}/sources``），逐条列会让新路由默认放行。
STUDENT_DENIED_PREFIXES: tuple[str, ...] = (
    "/api/mastery-paths",
    "/api/calendar",
    "/api/task-board",
    "/api/question-notebook",
    "/api/dashboard/learning-library/mastery",
)

#: 上面被整组拒绝的前缀里，学生唯一保留的三条：出题卡片靠它们记住学生自己的作答
#: （读取已有作答、提交时写入、补写追问会话和 AI 判题结果），手机切到别的应用再回来
#: 刷新页面时，做到一半的练习不会丢。三条都只读写当前账号自己的错题本记录，不调用模型，
#: 不产生计费。错题本页面、分类、统计、练习队列等其余接口仍然拒绝。
STUDENT_QUIZ_ANSWER_ROUTES: frozenset[tuple[str, str]] = frozenset(
    {
        ("GET", "/api/question-notebook/entries/lookup/by-question"),
        ("POST", "/api/question-notebook/entries/upsert"),
        ("PATCH", "/api/question-notebook/entries/{entry_id}"),
    }
)

#: 学生自己的错题本页（``/mistakes``）再多用两条：列出自己的错题、删掉一条。「已掌握」走上面
#: 已放行的 ``PATCH``，收藏讲解和出题卡片走上面的 ``POST``。这两条只读写当前账号自己的聊天库，
#: 不调用模型，不产生计费；分类、统计、练习队列、批量归类这些官方错题库的功能仍然拒绝，
#: 学生页只用到这两条。
STUDENT_MISTAKE_BOOK_ROUTES: frozenset[tuple[str, str]] = frozenset(
    {
        ("GET", "/api/question-notebook/entries"),
        ("DELETE", "/api/question-notebook/entries/{entry_id}"),
    }
)

#: Read-only routes outside the "chat" surface that the student chat page needs
#: to draw itself: which modes exist, how large an attachment may be, and the
#: student's own photo shown back in the conversation (the attachment store is
#: the account's own content workspace, so another student's file is a 404).
STUDENT_EXTRA_ROUTES: frozenset[tuple[str, str]] = frozenset(
    {
        ("GET", "/api/capabilities/registered"),
        ("GET", "/api/settings/chat-attachments"),
        ("GET", "/files/attachments/{session_id}/{attachment_id}/{filename:path}"),
        # 自己的微信机器人：绑定、状态、解绑。处理函数自己再确认是学生账号，管理员走 /admin。
        ("GET", "/api/wechat/me"),
        ("POST", "/api/wechat/bind"),
        ("GET", "/api/wechat/bind/{session_id}"),
        ("POST", "/api/wechat/bind/{session_id}/verify"),
        ("DELETE", "/api/wechat/bind/{session_id}"),
        ("DELETE", "/api/wechat/bots/{bot_id}"),
    }
)

#: Default languages seeded into a new student account (UI and model reply).
STUDENT_DEFAULT_LANGUAGE = "zh"


def preset_for_user_id(user_id: str) -> str:
    """Stored preset of an account, ``standard`` when unknown (partners, local admin)."""
    if not user_id:
        return "standard"
    from .identity import get_user_by_id

    found = get_user_by_id(user_id)
    if found is None:
        return "standard"
    return str(found[1].get("preset") or "standard")


def is_student_user_id(user_id: str, *, is_admin: bool = False) -> bool:
    """Whether *user_id* is a student account. Admins never are."""
    if is_admin or not user_id:
        return False
    return preset_for_user_id(user_id) == STUDENT_PRESET


def current_user_is_student() -> bool:
    user = get_current_user_or_none()
    if user is None:
        return False
    return is_student_user_id(user.id, is_admin=user.is_admin)


def is_student_turn(context: Any) -> bool:
    """Whether a turn context was built for a student account."""
    metadata = getattr(context, "metadata", None)
    return isinstance(metadata, dict) and bool(metadata.get(STUDENT_TURN_FLAG))


def student_turn_tool_limits(context: Any) -> tuple[set[str] | None, tuple[str, ...]]:
    """``(built-in whitelist, suppressed tools)`` for a pipeline that composes tools itself.

    ``(None, ())`` — no limits — for every turn but a student's.
    """
    if not is_student_turn(context):
        return None, ()
    whitelist = getattr(context, "allowed_builtin_tools", None)
    return (set(whitelist) if whitelist is not None else None), STUDENT_SUPPRESSED_TOOLS


def student_builtin_tools() -> list[str] | None:
    """``UnifiedContext.allowed_builtin_tools`` for the current turn.

    ``None`` (no gating) for everyone but students.
    """
    if not current_user_is_student():
        return None
    return list(STUDENT_BUILTIN_TOOLS)


def _is_image_attachment(item: Any) -> bool:
    if not isinstance(item, dict):
        return False
    if str(item.get("type") or "") not in STUDENT_ATTACHMENT_TYPES:
        return False
    mime = str(item.get("mime_type") or "").strip().lower()
    return not mime or mime.startswith("image/")


def apply_student_policy(payload: dict[str, Any], *, workspace_mode: str = "") -> dict[str, Any]:
    """Tighten a turn payload for a student account.

    Raises ``PermissionError`` for a mode or workspace a student cannot use;
    returns the payload unchanged for everyone else.
    """
    if not current_user_is_student():
        return payload

    capability = str(payload.get("capability") or "chat")
    if capability not in STUDENT_CAPABILITIES:
        raise PermissionError("该账号暂不支持这个功能，请回到问答、解题或出题。")
    if str(workspace_mode or "").strip():
        raise PermissionError("该账号暂不支持这个功能，请回到问答、解题或出题。")

    attachments = payload.get("attachments")
    kept = [item for item in attachments if _is_image_attachment(item)] if attachments else []
    if attachments and len(kept) != len(attachments):
        raise PermissionError("目前只支持上传图片，请拍照或选择图片。")

    return {
        **payload,
        # A student never inherits a tool surface from a stale session or a
        # crafted payload.
        "tools": [],
        "enabled_tools": [],
        "knowledge_bases": [],
        "kb_name": "",
        "enable_rag": False,
        "enable_web_search": False,
        "partner_id": None,
        "bot_id": None,
        # 官方的「请伙伴帮忙」「伙伴小组讨论」「换别人来答」：学生没有伙伴，一律不带。
        "consult_partner_id": None,
        "partner_discussion_group_id": None,
        "answer_by": "",
        "subagent_consult_budget": None,
        "attachments": kept,
    }


def seed_student_defaults(user_id: str) -> None:
    """Write the new student's own ``interface.json``: Chinese UI and replies.

    Written straight into the account's workspace (the admin creating the
    account is the caller, so the request-scoped settings path would be the
    admin's). Existing keys are kept.
    """
    from deeptutor.services.settings.interface_settings import atomic_update

    from .paths import ensure_scope_workspace, get_path_service_for_scope, scope_for_user

    scope = scope_for_user(user_id, is_admin=False)
    ensure_scope_workspace(scope)
    settings_file = get_path_service_for_scope(scope).get_settings_file("interface")
    atomic_update(
        settings_file,
        lambda stored: {
            **stored,
            "language": STUDENT_DEFAULT_LANGUAGE,
            "response_language": STUDENT_DEFAULT_LANGUAGE,
        },
    )


def student_route_allowed(surface: str, method: str, route_path: str | None) -> bool:
    """Whether a student may call a route that maps to learning *surface*.

    ``surface`` comes from the learning-account surface map; only its ``chat``
    surface is a student surface, and a few chat routes are carved out.
    """
    key = (method.upper(), route_path or "")
    if (
        key in STUDENT_EXTRA_ROUTES
        or key in STUDENT_QUIZ_ANSWER_ROUTES
        or key in STUDENT_MISTAKE_BOOK_ROUTES
    ):
        return True
    if surface != "chat":
        return False
    # 按路由模板匹配前缀（要整段匹配，``/api/calendar-x`` 不算 ``/api/calendar``）。
    template = key[1]
    if any(
        template == prefix or template.startswith(f"{prefix}/")
        for prefix in STUDENT_DENIED_PREFIXES
    ):
        return False
    return key not in STUDENT_DENIED_ROUTES


__all__ = [
    "STUDENT_ATTACHMENT_TYPES",
    "STUDENT_BUILTIN_TOOLS",
    "STUDENT_CAPABILITIES",
    "STUDENT_DEFAULT_LANGUAGE",
    "STUDENT_DENIED_PREFIXES",
    "STUDENT_DENIED_ROUTES",
    "STUDENT_EXTRA_ROUTES",
    "STUDENT_MISTAKE_BOOK_ROUTES",
    "STUDENT_PRESET",
    "STUDENT_QUIZ_ANSWER_ROUTES",
    "STUDENT_SUPPRESSED_TOOLS",
    "STUDENT_TURN_FLAG",
    "apply_student_policy",
    "current_user_is_student",
    "is_student_turn",
    "is_student_user_id",
    "preset_for_user_id",
    "seed_student_defaults",
    "student_builtin_tools",
    "student_route_allowed",
    "student_turn_tool_limits",
]
