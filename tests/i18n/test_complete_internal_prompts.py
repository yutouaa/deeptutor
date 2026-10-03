from __future__ import annotations

import copy

import pytest

from deeptutor.core.tool_protocol import BaseTool, ToolDefinition, ToolParameter
from deeptutor.i18n.tool_schema_i18n import localize_openai_schema
from deeptutor.runtime.registry.tool_registry import ToolRegistry
from deeptutor.tools.brainstorm import _SYSTEM_PROMPT_EN as BRAINSTORM_EN
from deeptutor.tools.brainstorm import _SYSTEM_PROMPT_ZH as BRAINSTORM_ZH
from deeptutor.tools.builtin import BrainstormTool, ReasonTool
from deeptutor.tools.reason import _SYSTEM_PROMPT_EN as REASON_EN
from deeptutor.tools.reason import _SYSTEM_PROMPT_ZH as REASON_ZH
from deeptutor.tools.reason import reason


class _SchemaTool(BaseTool):
    def get_definition(self) -> ToolDefinition:
        return ToolDefinition(
            name="custom_tool",
            description="Do a custom operation.",
            parameters=[
                ToolParameter(
                    name="value",
                    type="string",
                    description="The value to process.",
                )
            ],
        )

    async def execute(self, **kwargs):
        raise NotImplementedError


def _strip_descriptions(value):
    if isinstance(value, dict):
        return {
            key: _strip_descriptions(item)
            for key, item in value.items()
            if key != "description"
        }
    if isinstance(value, list):
        return [_strip_descriptions(item) for item in value]
    return value


def _all_descriptions(value):
    if isinstance(value, dict):
        result = []
        if isinstance(value.get("description"), str):
            result.append(value["description"])
        for item in value.values():
            result.extend(_all_descriptions(item))
        return result
    if isinstance(value, list):
        result = []
        for item in value:
            result.extend(_all_descriptions(item))
        return result
    return []


def test_reason_prompt_never_requests_private_chain_of_thought() -> None:
    assert "Show your reasoning chain explicitly" not in REASON_EN
    assert "私有思维链" in REASON_ZH
    assert "chain-of-thought" in REASON_EN
    assert "简洁结论" in REASON_ZH
    assert "# Brainstorm" in BRAINSTORM_EN
    assert "# 头脑风暴" in BRAINSTORM_ZH


def test_registry_schema_localization_preserves_protocol_and_hints() -> None:
    registry = ToolRegistry()
    registry.register(ReasonTool())
    registry.register(BrainstormTool())
    registry.register(_SchemaTool())

    english = registry.build_openai_schemas(
        ["reason", "brainstorm", "custom_tool"], language="en"
    )
    chinese = registry.build_openai_schemas(
        ["reason", "brainstorm", "custom_tool"], language="zh-CN"
    )
    assert [_strip_descriptions(item) for item in english] == [
        _strip_descriptions(item) for item in chinese
    ]
    assert all(any("\u4e00" <= char <= "\u9fff" for char in text) for schema in chinese for text in _all_descriptions(schema))

    hints = dict(registry.get_prompt_hints(["custom_tool"], language="zh"))
    assert any("\u4e00" <= char <= "\u9fff" for char in hints["custom_tool"].short_description)


def test_localizer_does_not_mutate_provider_schema() -> None:
    schema = {
        "type": "function",
        "function": {
            "name": "mcp_example_lookup",
            "description": "Provider lookup",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string", "description": "Search text"}},
                "required": ["query"],
            },
        },
    }
    original = copy.deepcopy(schema)
    localized = localize_openai_schema(schema, "zh")
    assert schema == original
    assert _strip_descriptions(localized) == _strip_descriptions(original)
    assert localized["function"]["name"] == "mcp_example_lookup"


def test_localizer_reaches_array_items_and_nested_objects() -> None:
    schema = {
        "type": "function",
        "function": {
            "name": "mastery_quiz",
            "description": "Quiz",
            "parameters": {
                "type": "object",
                "properties": {
                    "questions": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "prompt": {
                                    "type": "string",
                                    "description": "Question prompt",
                                },
                                "options": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "label": {
                                                "type": "string",
                                                "description": "Option label",
                                            }
                                        },
                                    },
                                },
                            },
                        },
                    }
                },
            },
        },
    }
    localized = localize_openai_schema(schema, "zh")
    descriptions = _all_descriptions(localized)
    assert descriptions
    assert all(any("\u4e00" <= char <= "\u9fff" for char in text) for text in descriptions)


@pytest.mark.asyncio
async def test_reason_selects_prompt_language_without_real_model(monkeypatch) -> None:
    import deeptutor.services.config as service_config
    import deeptutor.services.llm as llm_service
    import deeptutor.services.llm.config as llm_config

    calls = []

    async def fake_stream(**kwargs):
        calls.append(kwargs)
        yield "结论"

    monkeypatch.setattr(llm_config, "get_llm_config", lambda: (_ for _ in ()).throw(ValueError()))
    monkeypatch.setattr(service_config, "get_agent_params", lambda _name: {})
    monkeypatch.setattr(llm_service, "stream", fake_stream)

    result = await reason("求解 x", context="题目", model="test-model", language="zh")
    assert result["answer"] == "结论"
    assert calls[0]["system_prompt"].startswith("你是专门的深度推理引擎")
    assert "## 上下文" in calls[0]["prompt"]
    assert "## 推理重点" in calls[0]["prompt"]
