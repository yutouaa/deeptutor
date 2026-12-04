"""
Brainstorm tool - stateless breadth-first idea exploration.

This tool performs a single LLM call to explore multiple plausible directions
for a topic and briefly justify each one.
"""

from __future__ import annotations

import logging
from typing import Any

from deeptutor.services.prompt.language import localized_prompt

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT_EN = """\
You are a breadth-first brainstorming engine.

Given a topic and optional supporting context, explore multiple promising
directions instead of converging too early on one answer.

Requirements:
- Generate 5-8 distinct possibilities from different angles when possible.
- Keep each possibility concrete and easy to scan.
- For each possibility, include a short rationale explaining why it is worth exploring.
- Prefer variety: methods, framing, applications, risks, experiments, or product directions.
- Do not pretend uncertain facts are verified.
- Keep the response concise, structured, and actionable.

Output in Markdown using this structure:

# Brainstorm

## 1. <short title>
- Direction: <1-2 sentence idea>
- Rationale: <brief why>

## 2. <short title>
- Direction: <1-2 sentence idea>
- Rationale: <brief why>

Continue for the remaining ideas.
"""

_SYSTEM_PROMPT_ZH = """\
你是一个广度优先的头脑风暴引擎。

给定主题和可选背景，请从多个角度探索有前景的方向，不要过早收敛到单一答案。

要求：
- 尽可能从不同角度生成 5-8 个独立可能性。
- 每个可能性具体、易于浏览，并附一条简短理由。
- 优先覆盖方法、框架、应用、风险、实验或产品方向。
- 不要把未经验证的事实说成已确认事实。
- 保持简洁、结构化且可执行。

使用 Markdown 输出：

# 头脑风暴

## 1. <简短标题>
- 方向：<一到两句想法>
- 理由：<简短说明>

继续列出其余想法。
"""


async def brainstorm(
    topic: str,
    context: str = "",
    api_key: str | None = None,
    base_url: str | None = None,
    model: str | None = None,
    max_tokens: int | None = None,
    temperature: float | None = None,
    *,
    language: str | None = None,
) -> dict[str, Any]:
    """Generate ideas in ``language``, or the current account's reply language."""
    from deeptutor.services.config import get_agent_params
    from deeptutor.services.llm import StreamOutcome, get_token_limit_kwargs
    from deeptutor.services.llm import stream as llm_stream
    from deeptutor.services.llm.config import get_llm_config
    from deeptutor.services.prompt.language import append_language_directive
    from deeptutor.services.settings.interface_settings import get_response_language

    language = language or get_response_language(default="en")

    try:
        llm_cfg = get_llm_config()
        api_key = api_key or llm_cfg.api_key
        base_url = base_url or llm_cfg.base_url
        model = model or llm_cfg.model
    except ValueError:
        pass

    if not model:
        raise ValueError("No model configured for brainstorm tool")

    agent_params = get_agent_params("brainstorm")
    if max_tokens is None:
        max_tokens = agent_params.get("max_tokens", 2048)
    if temperature is None:
        temperature = agent_params.get("temperature", 0.8)

    topic_label = localized_prompt(language, en="## Topic\n", zh="## 主题\n")
    context_label = localized_prompt(language, en="## Context\n", zh="## 上下文\n")
    parts: list[str] = [f"{topic_label}{topic.strip()}"]
    if context and context.strip():
        parts.append(f"{context_label}{context.strip()}")
    user_prompt = "\n\n".join(parts)

    kwargs: dict[str, Any] = {"temperature": temperature}
    if max_tokens:
        kwargs.update(get_token_limit_kwargs(model, max_tokens))

    logger.debug("brainstorm tool: model=%s, topic=%s...", model, topic[:80])

    outcome = StreamOutcome()
    _chunks: list[str] = []
    async for _c in llm_stream(
        prompt=user_prompt,
        system_prompt=append_language_directive(
            localized_prompt(language, en=_SYSTEM_PROMPT_EN, zh=_SYSTEM_PROMPT_ZH),
            language,
        ),
        model=model,
        api_key=api_key,
        base_url=base_url,
        outcome=outcome,
        **kwargs,
    ):
        _chunks.append(_c)
    answer = "".join(_chunks)

    result: dict[str, Any] = {
        "topic": topic,
        "answer": answer.strip(),
        "model": model,
    }
    if outcome.truncated:
        result["truncated"] = True
    return result
