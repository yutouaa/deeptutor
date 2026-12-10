"""A student's chat turn mounts ``ask_user`` and nothing else.

``allowed_builtin_tools`` already holds back the always-on built-ins, but the
workspace surface (files, notes, the export-authorization card) mounts whatever
that whitelist says. The student app has no page for any of them, so a turn that
offered them would write files nobody can open and park on a card nobody sees.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest

from deeptutor.agents.chat.agentic_pipeline import AgenticChatPipeline
from deeptutor.core.context import TurnRuntimeContext, UnifiedContext, WorkspaceRuntimeContext
from deeptutor.multi_user.student_access import STUDENT_TURN_FLAG


@pytest.fixture(autouse=True)
def _isolated_runtime(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[None]:
    from deeptutor.multi_user import paths as account_paths
    from deeptutor.multi_user.context import reset_current_user, set_current_user
    from deeptutor.services.path_service import PathService

    monkeypatch.setenv("DEEPTUTOR_HOME", str(tmp_path))
    paths = PathService(workspace_root=tmp_path / "data")
    monkeypatch.setattr(PathService, "_instance", paths)
    paths.ensure_all_directories()
    monkeypatch.setattr(account_paths, "ADMIN_WORKSPACE_ROOT", tmp_path / "data")
    token = set_current_user(account_paths.local_admin_user())
    monkeypatch.setattr(
        "deeptutor.agents.loop.pipeline.get_llm_config",
        lambda: SimpleNamespace(
            binding="openai",
            model="gpt-test",
            api_key="k",
            base_url="u",
            api_version=None,
            extra_headers={},
            reasoning_effort=None,
        ),
    )
    monkeypatch.setattr("deeptutor.agents.loop.pipeline.user_has_notebooks", lambda: True)
    monkeypatch.setattr("deeptutor.agents.loop.pipeline.user_has_question_bank", lambda: True)
    yield
    reset_current_user(token)


def _context(*, student: bool) -> UnifiedContext:
    return UnifiedContext(
        session_id="student-tools",
        user_message="1+1 等于几？",
        language="zh",
        allowed_builtin_tools=["ask_user"] if student else None,
        metadata={STUDENT_TURN_FLAG: True} if student else {},
        runtime=TurnRuntimeContext(
            workspace=WorkspaceRuntimeContext(
                workspace_id="ws",
                root="/private/root",
                output_dir="/private/root/outputs/chat/s/t",
                logical_output_dir="outputs/chat/s/t",
            )
        ),
    )


async def _composed(context: UnifiedContext) -> tuple[AgenticChatPipeline, list[str]]:
    pipeline = AgenticChatPipeline(language="zh")
    await pipeline._prepare_deferred_tools(context)
    pipeline._exec_enabled = False
    return pipeline, pipeline._compose_enabled_tools(context)


@pytest.mark.asyncio
async def test_a_student_turn_mounts_ask_user_alone() -> None:
    _pipeline, names = await _composed(_context(student=True))

    assert names == ["ask_user"]


@pytest.mark.asyncio
async def test_a_student_solve_turn_adds_only_the_solve_spine() -> None:
    from deeptutor.capabilities.solve.tools import SOLVE_TOOL_NAMES

    context = _context(student=True)
    context.metadata["solve_mode"] = True
    _pipeline, names = await _composed(context)

    assert set(names) == {*SOLVE_TOOL_NAMES, "ask_user"}


@pytest.mark.asyncio
async def test_other_accounts_keep_the_workspace_surface() -> None:
    _pipeline, names = await _composed(_context(student=False))

    assert {"workspace_list", "workspace_read", "write_note", "workspace_export"} <= set(names)


@pytest.mark.asyncio
async def test_a_student_prompt_does_not_teach_the_workspace() -> None:
    student_pipeline, _ = await _composed(_context(student=True))
    other_pipeline, _ = await _composed(_context(student=False))

    assert student_pipeline._workspace_system_note(_context(student=True)) == ""
    assert "workspace_present" in other_pipeline._workspace_system_note(_context(student=False))
