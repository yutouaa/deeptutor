"""Exact fixed-point arithmetic; diagnostic token estimates never enter this ledger."""

from __future__ import annotations

import re

POINT_SCALE = 1_000_000
USAGE_CATEGORIES = frozenset({"input", "output", "cache_read", "cache_write", "reasoning"})


def parse_points(value: str) -> int:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]+(?:\.[0-9]{1,6})?", value):
        raise ValueError("Points must be a non-negative decimal string with at most six places")
    whole, _, fraction = value.partition(".")
    return int(whole) * POINT_SCALE + int(fraction.ljust(6, "0") or "0")


def charge_units(usage: dict[str, int], rates: dict[str, int]) -> int:
    if not usage or not set(usage).issubset(USAGE_CATEGORIES) or set(usage) != set(rates):
        raise ValueError("Usage categories must exactly match the frozen meter rates")
    if any(type(n) is not int or n < 0 for n in (*usage.values(), *rates.values())):
        raise ValueError("Usage and rates must be non-negative integers")
    return (sum(usage[k] * rates[k] for k in usage) + POINT_SCALE - 1) // POINT_SCALE


def public_units(value):
    """Keep unbounded ledger integers exact across the JavaScript boundary."""
    if isinstance(value, list):
        return [public_units(item) for item in value]
    if isinstance(value, dict):
        return {
            ("rates_units" if key == "rates" else key): (
                {k: str(v) for k, v in item.items()}
                if key in {"rates", "rates_units"}
                else str(item)
                if key.endswith("_units") and type(item) is int
                else public_units(item)
            )
            for key, item in value.items()
        }
    return value
