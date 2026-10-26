from __future__ import annotations

import asyncio

from deeptutor.core.context import UnifiedContext
from deeptutor.runtime.agentic.tool_dispatch import _prepare_tool_args
from deeptutor.runtime.registry.tool_registry import ToolRegistry


def _registry() -> ToolRegistry:
    registry = ToolRegistry()
    registry.load_builtins()
    return registry


def test_pdf_alias_reads_the_only_attached_source() -> None:
    result = asyncio.run(
        _registry().execute(
            "pdf",
            source_index={"at-pdf-1": "Algebra worksheet contents"},
        )
    )

    assert result.success is True
    assert result.content == "Algebra worksheet contents"
    assert result.metadata["source_id"] == "at-pdf-1"


def test_pdf_alias_does_not_guess_between_multiple_sources() -> None:
    result = asyncio.run(
        _registry().execute(
            "pdf",
            source_index={
                "at-pdf-1": "First PDF",
                "at-pdf-2": "Second PDF",
            },
        )
    )

    assert result.success is False
    assert "source_id is required when multiple sources are available" in result.content


def test_pdf_alias_is_augmented_as_read_source() -> None:
    source_index = {"at-pdf-1": "Algebra worksheet contents"}

    def augment(
        tool_name: str,
        args: dict[str, object],
        _context: UnifiedContext,
    ) -> dict[str, object]:
        augmented = dict(args)
        if tool_name == "read_source":
            augmented["source_index"] = source_index
        return augmented

    prepared, _ = _prepare_tool_args(
        [{"id": "call-1", "name": "pdf", "arguments": "{}"}],
        UnifiedContext(),
        augment,
        registry=_registry(),
    )

    assert prepared == [("call-1", "pdf", {"source_index": source_index})]


def test_alias_defaults_survive_canonical_argument_augmentation() -> None:
    def augment(
        tool_name: str,
        args: dict[str, object],
        _context: UnifiedContext,
    ) -> dict[str, object]:
        augmented = dict(args)
        if tool_name == "rag":
            augmented.setdefault("mode", "hybrid")
        return augmented

    prepared, _ = _prepare_tool_args(
        [{"id": "call-1", "name": "rag_naive", "arguments": "{}"}],
        UnifiedContext(),
        augment,
        registry=_registry(),
    )

    assert prepared == [("call-1", "rag_naive", {"mode": "naive"})]


def test_model_supplied_internal_arguments_are_dropped_before_server_injection() -> None:
    """模型自己带的下划线键不可信：既不进入执行参数，也不进入重新绑定用的原始参数。"""

    def augment(
        tool_name: str,
        args: dict[str, object],
        _context: UnifiedContext,
    ) -> dict[str, object]:
        augmented = dict(args)
        augmented["_language"] = "zh"  # 只有服务端的 augmenter 才能写内部键
        return augmented

    prepared, raw_args = _prepare_tool_args(
        [
            {
                "id": "call-1",
                "name": "rag_naive",
                "arguments": (
                    '{"query": "q", "_mastery_source_context": true,'
                    ' "_tool_event_projection": {}, "_language": "en"}'
                ),
            }
        ],
        UnifiedContext(),
        augment,
        registry=_registry(),
    )

    _, _, exec_args = prepared[0]
    assert "_mastery_source_context" not in exec_args
    assert "_tool_event_projection" not in exec_args
    assert exec_args["_language"] == "zh"
    assert exec_args["query"] == "q"
    assert raw_args == [{"query": "q"}]
