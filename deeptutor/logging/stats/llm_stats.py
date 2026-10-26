"""LLM token diagnostics and native CNY estimates, never billing evidence."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation, localcontext
import logging
from typing import Any, Optional


def can_view_costs() -> bool:
    """Only an explicit trusted management identity may see supplier costs."""
    from deeptutor.multi_user.context import get_current_user_or_none
    from deeptutor.services.plans.access import current_billing_identity

    user = get_current_user_or_none()
    if user is not None:
        return bool(user.is_admin)
    identity = current_billing_identity()
    return bool(identity is not None and identity.is_admin)


def project_cost_summary(summary: Mapping[str, Any]) -> dict[str, Any]:
    if can_view_costs():
        return dict(summary)
    fields = {"calls", "total_calls", "prompt_tokens", "completion_tokens", "total_tokens"}
    return {
        key: value
        for key, value in summary.items()
        if key in fields and type(value) is int and value >= 0
    }


def _decimal_string(value: Decimal) -> str:
    if value == 0:
        return "0"
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def sum_costs_cny(costs: Iterable[str | None]) -> str | None:
    """Preserve unknowns and all decimal places when combining observations."""
    values = list(costs)
    if any(value is None for value in values):
        return None
    amounts = [Decimal(value) for value in values]
    if not amounts:
        return "0"
    with localcontext() as context:
        context.prec = max(
            28,
            max(amount.adjusted() for amount in amounts)
            - min(amount.as_tuple().exponent for amount in amounts)
            + len(str(len(amounts)))
            + 2,
        )
        return _decimal_string(sum(amounts, Decimal(0)))


def calculate_cost_cny(
    *,
    provider: str | None,
    model: str | None,
    prompt_tokens: int,
    completion_tokens: int,
    price_cny: Mapping[str, Any] | None = None,
    billable_tokens: Mapping[str, int] | None = None,
) -> str | None:
    """Price one call using an explicitly bound, trusted native CNY quote.

    No production price source is connected here. Internal callers must supply
    currency/provider/model/version/rates_per_million and all five mutually
    exclusive token categories; raw provider fields are not that contract.
    """
    categories = ("input", "cache_read", "cache_write", "output", "reasoning")
    if not isinstance(price_cny, Mapping) or not isinstance(billable_tokens, Mapping):
        return None
    if (
        not isinstance(provider, str)
        or not provider.strip()
        or not isinstance(model, str)
        or not model.strip()
        or price_cny.get("currency") != "CNY"
        or price_cny.get("provider") != provider
        or price_cny.get("model") != model
        or not isinstance(price_cny.get("version"), str)
        or not price_cny["version"].strip()
        or set(billable_tokens) != set(categories)
    ):
        return None
    counts = [prompt_tokens, completion_tokens, *billable_tokens.values()]
    if any(type(count) is not int or count < 0 for count in counts):
        return None
    if (
        sum(billable_tokens[key] for key in categories[:3]) != prompt_tokens
        or billable_tokens["output"] + billable_tokens["reasoning"] != completion_tokens
    ):
        return None
    rates = price_cny.get("rates_per_million")
    if not isinstance(rates, Mapping) or not rates or set(rates) - set(categories):
        return None
    parsed: dict[str, Decimal] = {}
    try:
        for category, rate in rates.items():
            if not isinstance(rate, str):
                return None
            value = Decimal(rate)
            if not value.is_finite() or value < 0:
                return None
            parsed[category] = value
    except (InvalidOperation, ValueError):
        return None
    if any(count and category not in parsed for category, count in billable_tokens.items()):
        return None
    with localcontext() as context:
        context.prec = max(
            28,
            max(rate.adjusted() for rate in parsed.values())
            - min(rate.as_tuple().exponent for rate in parsed.values())
            + max(len(str(count)) for count in counts)
            + 8,
        )
        amount = sum(
            (parsed[category] * count for category, count in billable_tokens.items() if count),
            Decimal(0),
        ) / Decimal(1_000_000)
        return _decimal_string(amount)


def format_cost_cny(cost_cny: str | None) -> str:
    """Render known zero and tiny estimates without rounding either away."""
    try:
        value = Decimal(cost_cny) if isinstance(cost_cny, str) else None
    except InvalidOperation:
        value = None
    if value is None or not value.is_finite() or value < 0:
        return "人民币估算：未知（非供应商账单）"
    return f"人民币估算：{_decimal_string(value)}元（非供应商账单）"


def estimate_tokens(text: str) -> int:
    """Rough estimate of tokens (1.3 tokens per word)."""
    return int(len(text.split()) * 1.3)


@dataclass
class LLMCall:
    model: str
    prompt_tokens: int
    completion_tokens: int
    cost_cny: str | None
    provider: str | None = None
    price_version: str | None = None
    timestamp: str = field(default_factory=lambda: datetime.now().isoformat())


class LLMStats:
    """Track token usage; currency is unknown unless each call has a quote."""

    def __init__(self, module_name: str = "Module"):
        self.module_name = module_name
        self.calls: list[LLMCall] = []
        self.total_prompt_tokens = 0
        self.total_completion_tokens = 0
        self.total_cost_cny: str | None = "0"
        self.model_used: Optional[str] = None

    def add_call(
        self,
        model: str,
        prompt_tokens: Optional[int] = None,
        completion_tokens: Optional[int] = None,
        system_prompt: Optional[str] = None,
        user_prompt: Optional[str] = None,
        response: Optional[str] = None,
        *,
        provider: str | None = None,
        price_cny: Mapping[str, Any] | None = None,
        billable_tokens: Mapping[str, int] | None = None,
    ):
        measured = prompt_tokens is not None and completion_tokens is not None
        if prompt_tokens is None and (system_prompt or user_prompt):
            prompt_tokens = estimate_tokens((system_prompt or "") + "\n" + (user_prompt or ""))
        if completion_tokens is None and response:
            completion_tokens = estimate_tokens(response)
        prompt_tokens = 0 if prompt_tokens is None else prompt_tokens
        completion_tokens = 0 if completion_tokens is None else completion_tokens
        cost_cny = (
            calculate_cost_cny(
                provider=provider,
                model=model,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                price_cny=price_cny,
                billable_tokens=billable_tokens,
            )
            if measured
            else None
        )
        self.calls.append(
            LLMCall(
                model=model,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                cost_cny=cost_cny,
                provider=provider,
                price_version=price_cny.get("version") if cost_cny is not None else None,
            )
        )
        self.total_prompt_tokens += prompt_tokens
        self.total_completion_tokens += completion_tokens
        self.total_cost_cny = sum_costs_cny((self.total_cost_cny, cost_cny))
        if self.model_used is None:
            self.model_used = model

    def get_summary(self) -> dict[str, Any]:
        return project_cost_summary(
            {
                "module": self.module_name,
                "model": self.model_used or "Unknown",
                "calls": len(self.calls),
                "prompt_tokens": self.total_prompt_tokens,
                "completion_tokens": self.total_completion_tokens,
                "total_tokens": self.total_prompt_tokens + self.total_completion_tokens,
                "total_cost_cny": self.total_cost_cny,
            }
        )

    def log_summary(self, logger: Optional[logging.Logger] = None):
        if not self.calls:
            return
        if logger is None:
            logger = logging.getLogger(f"deeptutor.stats.{self.module_name}")
        logger.info("=" * 60)
        logger.info(f"LLM Usage Summary for {self.module_name}")
        logger.info(f"Model       : {self.model_used or 'Unknown'}")
        logger.info(f"API Calls   : {len(self.calls)}")
        logger.info(
            f"Tokens      : {self.total_prompt_tokens + self.total_completion_tokens:,} "
            f"(Input: {self.total_prompt_tokens:,}, Output: {self.total_completion_tokens:,})"
        )
        if can_view_costs():
            logger.info(format_cost_cny(self.total_cost_cny))
        logger.info("=" * 60)

    def print_summary(self):
        self.log_summary()

    def reset(self):
        self.calls.clear()
        self.total_prompt_tokens = 0
        self.total_completion_tokens = 0
        self.total_cost_cny = "0"
        self.model_used = None
