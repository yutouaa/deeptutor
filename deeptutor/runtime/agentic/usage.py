"""Token-usage accumulator shared across LLM calls within a single turn."""

from __future__ import annotations

from collections.abc import Mapping
import logging
from typing import Any

from deeptutor.services.llm.usage_frame import token_counts, usage_mapping

logger = logging.getLogger(__name__)


class UsageTracker:
    """Accumulate prompt/completion tokens across many streaming LLM calls.

    Two ingestion paths:

    * :meth:`add_from_response` — read OpenAI ``CompletionUsage`` (or the
      streaming ``usage`` chunk) when the provider returns it.
    * :meth:`add_estimated` — fall back to a coarse ``chars / 3.5`` estimate
      for providers that don't emit ``usage`` (used by chat's answer-now path).

    Cash estimates require an explicit native CNY quote for each call; the
    constructor's model is display context, never a price for aggregate tokens.
    """

    def __init__(self, *, model: str | None = None) -> None:
        self.prompt_tokens: int = 0
        self.completion_tokens: int = 0
        self.total_tokens: int = 0
        self.calls: int = 0
        self.model: str | None = model
        self.total_cost_cny: str | None = "0"
        from deeptutor.services.llm.metrics import current_usage

        self._collector = current_usage.get()
        self._cost_start = len(self._collector.calls) if self._collector is not None else 0

    def add_from_response(
        self,
        response_or_usage: Any,
        *,
        provider: str | None = None,
        model: str | None = None,
        price_cny: Mapping[str, Any] | None = None,
        billable_tokens: Mapping[str, int] | None = None,
    ) -> None:
        raw_usage = getattr(response_or_usage, "usage", None) or response_or_usage
        frame = usage_mapping(raw_usage)
        counts = token_counts(raw_usage)
        measured = all(
            type(frame.get(key)) is int and frame[key] >= 0
            for key in ("prompt_tokens", "completion_tokens")
        )
        if measured and "total_tokens" in frame:
            measured = (
                type(frame["total_tokens"]) is int
                and frame["total_tokens"] == frame["prompt_tokens"] + frame["completion_tokens"]
            )
        # A reported zero call is different from a missing usage report.
        if not counts and measured:
            counts = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
        if not counts:
            self.total_cost_cny = None
            return
        self.prompt_tokens += counts["prompt_tokens"]
        self.completion_tokens += counts["completion_tokens"]
        self.total_tokens += counts["total_tokens"]
        self.calls += 1
        from deeptutor.logging.stats.llm_stats import calculate_cost_cny, sum_costs_cny

        cost_cny = (
            calculate_cost_cny(
                provider=provider,
                model=model,
                prompt_tokens=counts["prompt_tokens"],
                completion_tokens=counts["completion_tokens"],
                price_cny=price_cny,
                billable_tokens=billable_tokens,
            )
            if measured
            else None
        )
        self.total_cost_cny = sum_costs_cny((self.total_cost_cny, cost_cny))

    def add_estimated(self, *, input_chars: int, output_chars: int) -> None:
        est_input = int(input_chars / 3.5)
        est_output = int(output_chars / 3.5)
        self.prompt_tokens += est_input
        self.completion_tokens += est_output
        self.total_tokens += est_input + est_output
        self.calls += 1
        self.total_cost_cny = None

    def add_usage(
        self,
        *,
        agent_name: str = "",
        stage: str = "",
        model: str = "",
        system_prompt: str = "",
        user_prompt: str = "",
        response_text: str = "",
    ) -> None:
        """Adapter for :class:`~deeptutor.agents.base_agent.BaseAgent`.

        ``BaseAgent._track_tokens`` looks for an external tracker exposing
        ``add_usage(...)``; this method lets a :class:`UsageTracker` be
        passed as the ``token_tracker`` constructor argument so a
        capability pipeline can aggregate cost across all of its
        BaseAgent-derived sub-agents in one place.

        We fall back to a character-based estimate because BaseAgent
        only hands us the prompt/response text (the raw provider usage
        object is not available at that layer).
        """
        if model and not self.model:
            self.model = model
        input_chars = len(system_prompt or "") + len(user_prompt or "")
        output_chars = len(response_text or "")
        if input_chars or output_chars:
            self.add_estimated(input_chars=input_chars, output_chars=output_chars)
        else:
            self.total_cost_cny = None

    def summary(self) -> dict[str, Any] | None:
        if self.calls == 0:
            return None
        from deeptutor.logging.stats.llm_stats import project_cost_summary, sum_costs_cny

        physical = self._collector.calls[self._cost_start :] if self._collector is not None else []
        # The physical observer replaces estimated cash; it is never added to it.
        cost_cny = (
            sum_costs_cny(call.get("cost_cny") for call in physical)
            if physical
            else self.total_cost_cny
        )
        return project_cost_summary(
            {
                "total_cost_cny": cost_cny,
                "total_tokens": self.total_tokens,
                "total_calls": self.calls,
                "prompt_tokens": self.prompt_tokens,
                "completion_tokens": self.completion_tokens,
            }
        )


def message_content_chars(message: dict[str, Any]) -> int:
    """Best-effort character count of one chat message, for usage estimates."""
    content = message.get("content")
    if isinstance(content, str):
        return len(content)
    if isinstance(content, list):
        total = 0
        for part in content:
            if isinstance(part, dict):
                total += len(str(part.get("text") or ""))
            elif isinstance(part, str):
                total += len(part)
        return total
    if content is None:
        return 0
    return len(str(content))


def record_streamed_usage(
    tracker: UsageTracker | None,
    usage_frame: Any,
    *,
    input_chars: int = 0,
    output_chars: int = 0,
) -> None:
    """Record one completed stream's usage exactly once.

    Providers (esp. Gemini's OpenAI-compat API) may attach ``usage`` to more
    than one stream chunk — callers keep only the *latest* frame and hand it
    here after the stream ends, so ``total_calls``/tokens are never inflated
    N× for a single completion. When no frame arrived, falls back to the
    coarse char-based estimate (pass zero chars to skip the fallback).
    Accounting must never break a completed stream, so failures are
    swallowed and debug-logged.
    """
    if tracker is None:
        return
    try:
        if usage_frame is not None:
            tracker.add_from_response(usage_frame)
        elif input_chars or output_chars:
            tracker.add_estimated(input_chars=input_chars, output_chars=output_chars)
        else:
            tracker.total_cost_cny = None
    except Exception:
        tracker.total_cost_cny = None
        logger.debug("stream usage recording failed", exc_info=True)
