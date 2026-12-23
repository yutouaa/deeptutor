"""Task-local turn accounting at the LLM transport boundaries.

No prompts, credentials or responses are retained. Parallel child tasks share
one collector; different turns/users get different ContextVar bindings.
"""

from __future__ import annotations

import asyncio
from collections import deque
import contextlib
from contextvars import ContextVar
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
import inspect
import logging
import re
import time
from typing import Any
from urllib.parse import urlsplit
import uuid

from .usage_estimation import estimate_prompt_tokens
from .usage_frame import usage_breakdown

# 固定版本的硬界来自官方模型契约；不可用用户填写的 context_window 或字符估算替代。
# https://developers.openai.com/api/docs/models/gpt-4o
# https://developers.openai.com/api/docs/models/gpt-4o-mini
# https://platform.claude.com/docs/en/models/sonnet-4-5/overview
# Azure 的 wire model 是可重绑定的 deployment 名称；当前没有可信 deployment→版本
# 映射，不能证明发送前的硬上界，因此没有公开/学生 meter。管理员仅作独立维护审计。
_PLAN_METERS = {
    "openai_text_v1": ("openai", {"gpt-4o-2024-08-06", "gpt-4o-mini-2024-07-18"}, 128000, 16384),
    "anthropic_text_v1": ("anthropic", {"claude-sonnet-4-5-20250929"}, 200000, 64000),
}
# 中转站计量器（new-api、sub2api、官方直连等任意 https 的 OpenAI 兼容对话接口）：
# 域名和模型名不固定，输入上界取管理员在模型目录里声明的 context_window，价格由管理员逐绑定录入。
# 证据标准是“运营者声明 + 运行时兜底”：实际用量超出声明值就停用该绑定并挂起待核对，
# 所以保存进套餐的 meter_id 带绑定后缀（relay_chat_v1:<profile_id>:<model_id>），一家出错不牵连别家。
# 只计量关闭思考的请求：思维链是否受 max_tokens 约束，各家说法不一。
_RELAY_METER = "relay_chat_v1"
# 这几个状态码是“等超时了”，不是“明确拒绝”：上游可能已经生成并计费，预占不能释放。
_OUTCOME_UNKNOWN_STATUSES = frozenset({408, 499, 504, 524})
_THINKING_OFF = {"thinking": {"type": "disabled"}}
# 现有请求构造在 reasoning_effort=none 时会发出的 extra_body：DeepSeek/豆包风格与千问风格。
_THINKING_OFF_BODIES = (_THINKING_OFF, {"enable_thinking": False})


def _is_relay_meter(meter_id: str) -> bool:
    return (meter_id or "").partition(":")[0] == _RELAY_METER


def _relay_row(config: Any, binding: str, meter_id: str) -> tuple:
    from .config import _is_openai_compatible

    scope = meter_id.partition(":")[2]
    profile_id, model_id = getattr(config, "profile_id", ""), getattr(config, "model_id", "")
    if scope and scope != f"{profile_id}:{model_id}":
        raise _plan_error("unmetered_path", "This relay meter belongs to another model binding")
    if (
        binding == "azure_openai"
        or not _is_openai_compatible(binding, getattr(config, "api_format", "auto") or "auto")
        or getattr(config, "wire_api", None) == "responses"
    ):
        raise _plan_error("unmetered_path", "The relay meter needs an OpenAI-compatible chat API")
    window = getattr(config, "context_window", None)
    if type(window) is not int or window <= 0:
        raise _plan_error("unmetered_path", "Declare this model's context window to sell it")
    return ("relay", {getattr(config, "model", "")}, window, window)


_CATEGORIES = ("input", "output", "cache_read", "cache_write", "reasoning")
_SAFE_HEADERS = {
    "authorization",
    "api-key",
    "x-api-key",
    "anthropic-version",
    "openai-organization",
    "openai-project",
    "x-session-affinity",
    "x-request-id",
}


def public_plan_meters() -> list[dict[str, Any]]:
    return [
        {
            "meter_id": name,
            "provider": row[0],
            "models": sorted(row[1]),
            "input_limit": row[2],
            "output_limit": row[3],
        }
        for name, row in _PLAN_METERS.items()
    ] + [
        {
            "meter_id": _RELAY_METER,
            "provider": "openai_compatible",
            "models": [],
            "input_limit": None,
            "output_limit": None,
        }
    ]


def _plan_error(code: str, message: str) -> Exception:
    from deeptutor.services.plans.access import PlanAccessError

    return PlanAccessError(code, message)


def require_unmetered_admin(path: str) -> None:
    from deeptutor.services.plans.access import (
        current_billing_identity,
        require_billing_account_active,
    )

    identity = current_billing_identity()
    if identity is None:
        raise _plan_error("billing_identity_missing", "A trusted billing identity is required")
    require_billing_account_active(identity)
    if not identity.is_admin:
        raise _plan_error(
            "unmetered_path", f"This transport has no reliable physical-attempt meter: {path}"
        )


def _catalog_binding(profile_id: str, model_id: str) -> Any:
    from deeptutor.multi_user.model_access import admin_catalog, is_owner_bound
    from deeptutor.services.config.provider_links import resolve_profile_provider
    from deeptutor.services.config.provider_runtime import resolve_llm_runtime_config

    if not profile_id or not model_id:
        raise _plan_error("unmetered_path", "A catalog profile and model are required")
    try:
        catalog = admin_catalog()
        profile = next(
            (
                p
                for p in catalog.get("services", {}).get("llm", {}).get("profiles", [])
                if p.get("id") == profile_id
            ),
            None,
        )
        model = (
            next((m for m in profile.get("models", []) if m.get("id") == model_id), None)
            if profile
            else None
        )
        if profile is None or model is None:
            raise _plan_error("unmetered_path", "The catalog model is unavailable")
        if is_owner_bound(resolve_profile_provider(catalog, "llm", profile, model)):
            raise _plan_error(
                "unmetered_path", "A private subscription profile cannot be sold to students"
            )
        return resolve_llm_runtime_config(
            catalog=catalog, llm_selection={"profile_id": profile_id, "model_id": model_id}
        )
    except (ValueError, KeyError) as exc:
        raise _plan_error("unmetered_path", "The catalog model is unavailable") from exc


def _validate_endpoint(endpoint: str, backend: str) -> None:
    parsed = urlsplit(endpoint or "")
    host = parsed.hostname or ""
    if (
        parsed.scheme != "https"
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or (backend != "relay" and parsed.port not in (None, 443))
    ):
        raise _plan_error("unmetered_path", "The endpoint is outside the fixed meter contract")
    if backend == "relay" and host:
        return
    path = parsed.path.rstrip("/")
    valid = (
        (backend == "openai" and host == "api.openai.com" and path == "/v1")
        or (
            backend == "azure_openai"
            and host.endswith(".openai.azure.com")
            and host.count(".") == 3
            and path in {"", "/openai/v1"}
        )
        or (backend == "anthropic" and host == "api.anthropic.com" and path in {"", "/v1"})
    )
    if not valid:
        raise _plan_error("unmetered_path", "This gateway or endpoint has no reliable meter")


def _validate_meter_binding(config: Any, meter_id: str) -> tuple:
    binding = getattr(config, "provider_name", None) or getattr(config, "binding", "")
    if _is_relay_meter(meter_id):
        row = _relay_row(config, binding, meter_id)
    else:
        row = _PLAN_METERS.get(meter_id)
        if row is None:
            raise _plan_error("unmetered_path", "Unknown meter version")
        if binding != row[0] or getattr(config, "model", "") not in row[1]:
            raise _plan_error("unmetered_path", "The model is outside the fixed meter contract")
    backend = row[0]
    _validate_endpoint(getattr(config, "effective_url", None) or config.base_url or "", backend)
    if getattr(config, "reasoning_effort", None) not in (None, "", "none", "off", "disabled"):
        raise _plan_error("unmetered_path", "Thinking requires a separate reliable meter")
    if _thinks_by_default(config) and getattr(config, "reasoning_effort", None) != "none":
        # DeepSeek 默认开启思考；只有显式 none 才会发出 thinking=disabled。
        raise _plan_error(
            "unmetered_path", "Set this DeepSeek model's reasoning effort to none to sell it"
        )
    if backend == "azure_openai" and getattr(config, "api_version", None) == "preview":
        raise _plan_error("unmetered_path", "Preview Azure parameters have no fixed meter")
    _validate_headers(getattr(config, "extra_headers", None) or {})
    return row


def _thinks_by_default(config: Any) -> bool:
    binding = getattr(config, "provider_name", None) or getattr(config, "binding", "")
    return "deepseek" in f"{binding} {getattr(config, 'model', '')}".lower()


def validate_plan_meter(
    profile_id: str, model_id: str, meter_id: str, *, rates: dict[str, int] | None = None
) -> str:
    """API 保存边界核实当前管理员目录的实际 vendor、endpoint 和模型；返回要存进套餐的 meter_id。"""
    backend = _validate_meter_binding(_catalog_binding(profile_id, model_id), meter_id)[0]
    if rates is not None:
        _validate_rates(rates, "anthropic" if backend == "anthropic" else "chat")
    return f"{_RELAY_METER}:{profile_id}:{model_id}" if meter_id == _RELAY_METER else meter_id


def _validate_rates(rates: dict[str, int], kind: str) -> None:
    if set(rates) != set(_CATEGORIES) or any(type(v) is not int or v < 0 for v in rates.values()):
        raise _plan_error("unmetered_path", "All disjoint token categories need integer rates")
    if rates["reasoning"] or kind != "anthropic" and rates["cache_write"]:
        raise _plan_error(
            "unmetered_path", "This meter cannot sell reasoning or unsupported cache writes"
        )


def _validate_headers(headers: Any) -> None:
    if not isinstance(headers, dict) or any(
        str(key).lower() not in _SAFE_HEADERS for key in headers
    ):
        raise _plan_error("unmetered_path", "Unknown header semantics are not metered")


_TEXT_ONLY_KINDS = frozenset(
    {
        "object",
        "array",
        "string",
        "integer",
        "number",
        "boolean",
        "null",
        "text",
        "input_text",
        "output_text",
        "message",
        "function",
        "function_call",
        "function_call_output",
        "tool_use",
        "tool_result",
        "ephemeral",
        "auto",
        "any",
        "tool",
        "json_schema",
        "json_object",
    }
)
_NON_TEXT_KINDS = frozenset(
    {
        "image",
        "image_url",
        "input_image",
        "input_file",
        "file",
        "audio",
        "input_audio",
        "document",
        "thinking",
        "redacted_thinking",
        "reasoning",
        "computer_call",
    }
)


# 学生拍照传题（2026-12-04 yu 决定要支持图片上传）：中转站计量器只放行**内联 base64 图片**。
# 图片的 token 已包含在输入里，输入上界仍是声明的 context_window，预占公式不变；
# 实际用量超出声明值时由运行时兜底停用该绑定（和纯文本请求一样）。
# 仍然拒绝：外链 URL（内容不可控）、非 png/jpeg/webp/gif（svg 等）、非用户消息里的图片、其他计量器。
# 张数和总字节只是为了保护服务器和上游，不是计费边界；上限留足余量，因为同一会话里之前发过的图
# 每一轮都会随最后一条用户消息再带上一次。
RELAY_IMAGE_MAX_COUNT = 8
RELAY_IMAGE_MAX_BYTES = 20 * 1024 * 1024
_RELAY_IMAGE_URL = re.compile(r"data:image/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}")
_RELAY_IMAGE_DETAIL = frozenset({"auto", "low", "high"})


def _inline_image_size(part: dict[str, Any]) -> int:
    """Validate one OpenAI ``image_url`` part; return its data-URL length."""
    image = part.get("image_url")
    if set(part) - {"type", "image_url"} or not isinstance(image, dict):
        raise _plan_error("unmetered_path", "This image part has an unknown shape")
    if set(image) - {"url", "detail"} or image.get("detail", "auto") not in _RELAY_IMAGE_DETAIL:
        raise _plan_error("unmetered_path", "This image part has unknown options")
    url = image.get("url")
    if not isinstance(url, str) or _RELAY_IMAGE_URL.fullmatch(url) is None:
        raise _plan_error(
            "unmetered_path", "Only inline base64 png, jpeg, webp or gif images can be metered"
        )
    return len(url)


def _without_relay_images(body: dict[str, Any]) -> dict[str, Any]:
    """Return *body* with validated inline images in user messages removed.

    What is left is scanned by :func:`_text_only` like any other request, so
    an image anywhere else (a tool result, a system message, a stray key) is
    still refused.
    """
    messages = body.get("messages")
    if not isinstance(messages, list):
        return body
    count = size = 0
    cleaned: list[Any] = []
    for message in messages:
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, list) or message.get("role") != "user":
            cleaned.append(message)
            continue
        kept = []
        for part in content:
            if isinstance(part, dict) and part.get("type") == "image_url":
                count += 1
                size += _inline_image_size(part)
                continue
            kept.append(part)
        cleaned.append({**message, "content": kept})
    if count > RELAY_IMAGE_MAX_COUNT or size > RELAY_IMAGE_MAX_BYTES:
        raise _plan_error(
            "image_limit",
            f"这个对话里的图片太多或太大（一次最多 {RELAY_IMAGE_MAX_COUNT} 张、合计 "
            f"{RELAY_IMAGE_MAX_BYTES // (1024 * 1024)} MB，之前发过的图片也算在内）。"
            "请新建一个对话，再发图片。",
        )
    return {**body, "messages": cleaned} if count else body


def _text_only(value: Any, *, anthropic: bool = False) -> None:
    if isinstance(value, dict):
        raw_kind = value.get("type")
        # JSON Schema 允许 type 是列表（可空字段为 ["string", "null"]），列表不可哈希，
        # 不能直接放进集合判断；逐个字符串元素检查，非字符串元素忽略。
        kinds = (
            [raw_kind]
            if isinstance(raw_kind, str)
            else [item for item in raw_kind if isinstance(item, str)]
            if isinstance(raw_kind, list)
            else []
        )
        if any(kind not in _TEXT_ONLY_KINDS for kind in kinds):
            raise _plan_error("unmetered_path", "Unknown content or tool parameter semantics")
        if any(kind in _NON_TEXT_KINDS for kind in kinds):
            raise _plan_error("unmetered_path", "This non-text input has no reliable meter")
        if any(
            key in value
            for key in ("image_url", "file_id", "file_data", "audio", "encrypted_content")
        ):
            raise _plan_error("unmetered_path", "This input has unbounded external content")
        if "cache_control" in value:
            cache = value["cache_control"]
            if (
                not anthropic
                or not isinstance(cache, dict)
                or cache not in ({"type": "ephemeral"}, {"type": "ephemeral", "ttl": "5m"})
            ):
                raise _plan_error("unmetered_path", "This cache mode has no reliable meter")
        for item in value.values():
            _text_only(item, anthropic=anthropic)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _text_only(item, anthropic=anthropic)


def plan_request_bound(
    config: Any, meter_id: str, kind: str, body: dict, rates: dict[str, int]
) -> int:
    """最终 wire 请求硬上界，整数 units；整次请求只向上取整一次。"""
    backend, _, input_limit, output_limit = _validate_meter_binding(config, meter_id)
    if kind not in (
        {"chat"}
        if backend == "relay"
        else {"chat", "responses"}
        if backend == "openai"
        else {"responses"}
        if backend == "azure_openai"
        else {"anthropic"}
    ):
        raise _plan_error("unmetered_path", "The wire API is outside this meter")
    common = {
        "model",
        "temperature",
        "top_p",
        "tools",
        "tool_choice",
        "stream",
        "extra_headers",
        "timeout",
    }
    allowed = common | (
        {
            "messages",
            "max_tokens",
            "max_completion_tokens",
            "stream_options",
            "n",
            "stop",
            "seed",
            "logit_bias",
            "frequency_penalty",
            "presence_penalty",
            "response_format",
            "parallel_tool_calls",
            "user",
            "store",
            "metadata",
        }
        if kind == "chat"
        else {
            "input",
            "instructions",
            "max_output_tokens",
            "store",
            "parallel_tool_calls",
            "text",
            "metadata",
            "truncation",
            # 官方 v1.7.5 起按会话发送：只影响缓存路由，命中量仍按 usage 里的 cached_tokens 结算
            "prompt_cache_key",
        }
        if kind == "responses"
        else {
            "messages",
            "system",
            "max_tokens",
            "stop_sequences",
            "metadata",
            "top_k",
            "extra_body",
        }
    )
    # 关闭思考在线上有两种写法：DeepSeek 绑定发 extra_body.thinking，custom/openai 绑定发
    # reasoning_effort=none（两种都经公司网关实测有效）。除此之外不接受任何思考参数。
    thinking_off = {"extra_body", "reasoning_effort"} if backend == "relay" else set()
    if set(body) - allowed - thinking_off or body.get("model") != config.model:
        raise _plan_error("unmetered_path", "Unknown or overridden final wire parameters")
    if thinking_off and (
        body.get("extra_body", _THINKING_OFF) not in _THINKING_OFF_BODIES
        or body.get("reasoning_effort", "none") != "none"
    ):
        raise _plan_error("unmetered_path", "Unknown relay body overrides")
    if thinking_off and _thinks_by_default(config) and not thinking_off & set(body):
        raise _plan_error("unmetered_path", "DeepSeek thinking must be disabled on the wire")
    _validate_headers(body.get("extra_headers") or {})
    if kind == "chat" and body.get("n", 1) != 1:
        raise _plan_error("unmetered_path", "Multiple outputs require a separate meter")
    if kind == "anthropic" and set(body.get("extra_body") or {}) - {"temperature"}:
        raise _plan_error("unmetered_path", "Unknown Anthropic body overrides")
    if kind == "responses" and body.get("truncation", "disabled") != "disabled":
        raise _plan_error("unmetered_path", "Automatic context truncation has no fixed meter")
    cap_keys = (
        ("max_tokens", "max_completion_tokens")
        if kind == "chat"
        else ("max_output_tokens",)
        if kind == "responses"
        else ("max_tokens",)
    )
    caps = [body[k] for k in cap_keys if k in body]
    if len(caps) != 1 or type(caps[0]) is not int or not 0 < caps[0] <= output_limit:
        raise _plan_error("unmetered_path", "A finite final output token cap is required")
    for tool in body.get("tools") or []:
        if not isinstance(tool, dict) or tool.get("type") not in (
            (None,) if kind == "anthropic" else ("function",)
        ):
            raise _plan_error("unmetered_path", "Hosted tools require a separate reliable meter")
    # extra_body 已在上面做过精确匹配，其中的 type=disabled 不是内容类型。
    scanned = {key: value for key, value in body.items() if key not in thinking_off}
    if backend == "relay" and kind == "chat":
        scanned = _without_relay_images(scanned)
    _text_only(scanned, anthropic=kind == "anthropic")
    _validate_rates(rates, kind)
    # 输入可能命中或写入缓存，预占所有适用类别中的最高费率。
    input_rate = max(
        rates["input"], rates["cache_read"], rates["cache_write"] if kind == "anthropic" else 0
    )
    return (input_limit * input_rate + caps[0] * rates["output"] + 999999) // 1000000


def _raw(value: Any, key: str, default: Any = None) -> Any:
    return value.get(key, default) if isinstance(value, dict) else getattr(value, key, default)


def _field_names(value: Any) -> set[str]:
    """Return fields exposed by provider mappings/models without coercing values."""
    if value is None:
        return set()
    if isinstance(value, dict):
        return set(value)
    dump = getattr(value, "model_dump", None)
    if callable(dump):
        try:
            dumped = dump()
        except Exception:
            dumped = None
        if isinstance(dumped, dict):
            return set(dumped)
    attrs = getattr(value, "__dict__", None)
    return set(attrs) if isinstance(attrs, dict) else set()


def _reject_noncanonical_usage_fields(usage: Any, kind: str) -> None:
    """Reject aliases whose semantics are not part of the frozen wire contract."""
    fields = _field_names(usage)
    if kind == "anthropic":
        aliases = {
            "prompt_cache_hit_tokens",
            "prompt_cache_miss_tokens",
            "cached_tokens",
            "cached_content_token_count",
            "cache_write_input_tokens",
            "reasoning_tokens",
        }
        detail_names = ("cache_creation",)
    else:
        aliases = {
            "cache_read_input_tokens",
            "cache_creation_input_tokens",
            "cache_write_input_tokens",
            "prompt_cache_hit_tokens",
            "prompt_cache_miss_tokens",
            "cached_tokens",
            "cached_content_token_count",
            "reasoning_tokens",
        }
        aliases |= (
            {"input_tokens", "output_tokens"}
            if kind == "chat"
            else {"prompt_tokens", "completion_tokens"}
        )
        detail_names = (
            ("prompt_tokens_details", "completion_tokens_details")
            if kind == "chat"
            else ("input_tokens_details", "output_tokens_details")
        )
    found = fields & aliases
    if found:
        raise ValueError(f"Non-canonical raw usage fields: {', '.join(sorted(found))}")
    # A nested alias is still ambiguous even when it happens to match the canonical value.
    nested_aliases = {
        "cache_read_input_tokens",
        "cache_creation_input_tokens",
        "cache_write_input_tokens",
        "prompt_cache_hit_tokens",
        "prompt_cache_miss_tokens",
        "cached_content_token_count",
    }
    for detail_name in detail_names:
        nested = _field_names(_raw(usage, detail_name))
        forbidden = set(nested_aliases)
        if detail_name in {"prompt_tokens_details", "input_tokens_details"}:
            forbidden.add("reasoning_tokens")
        else:
            forbidden.add("cached_tokens")
        if nested & forbidden:
            raise ValueError(f"Non-canonical nested raw usage fields: {detail_name}")


class _ThinkingNotDisabled(ValueError):
    """请求已经要求关闭思考，上游仍然返回了思维链用量。"""


def _relay_usage(usage: Any) -> dict[str, int]:
    """中转站的 OpenAI 兼容用量：明细字段可以缺省，但出现的必须是非负整数且彼此自洽。

    兼容三种常见写法：只有 prompt/completion；带 prompt_tokens_details.cached_tokens；
    DeepSeek 原生的顶层 prompt_cache_hit_tokens / prompt_cache_miss_tokens。
    """

    def count(obj: Any, key: str, default: int | None = None) -> int:
        value = _raw(obj, key)
        value = default if value is None else value
        if type(value) is not int or value < 0:
            raise ValueError(f"Missing or invalid raw usage: {key}")
        return value

    prompt, output = count(usage, "prompt_tokens"), count(usage, "completion_tokens")
    details = _raw(usage, "prompt_tokens_details")
    hit = count(usage, "prompt_cache_hit_tokens", 0)
    cached = count(details, "cached_tokens", hit)
    if _raw(usage, "prompt_cache_hit_tokens") is not None and hit != cached:
        raise ValueError("Inconsistent cached token usage")
    if count(usage, "prompt_cache_miss_tokens", prompt - cached) != prompt - cached:
        raise ValueError("Inconsistent cache hit/miss usage")
    if count(usage, "total_tokens", prompt + output) != prompt + output:
        raise ValueError("Inconsistent total raw usage")
    output_details = _raw(usage, "completion_tokens_details")
    if count(output_details, "reasoning_tokens", 0) or count(usage, "reasoning_tokens", 0):
        raise _ThinkingNotDisabled("Unexpected hidden reasoning usage")
    # 没有缓存写入、音频、服务端工具的费率；出现非零值就不能按文本价结算。
    unpriced = [
        (usage, "cache_creation_input_tokens"),
        # new-api 的写法（公司网关实测返回这几个字段）。
        (usage, "claude_cache_creation_5_m_tokens"),
        (usage, "claude_cache_creation_1_h_tokens"),
        (details, "cache_write_tokens"),
        (details, "cache_creation_tokens"),
        (details, "audio_tokens"),
        (output_details, "audio_tokens"),
    ]
    tool_use = _raw(usage, "server_tool_use")
    unpriced += [(tool_use, name) for name in _field_names(tool_use)]
    if any(_raw(obj, key) for obj, key in unpriced):
        raise ValueError("Unexpected unpriced usage category")
    return {
        **dict.fromkeys(_CATEGORIES, 0),
        "input": prompt - cached,
        "output": output,
        "cache_read": cached,
    }


def normalize_plan_usage(usage: Any, kind: str, *, relay: bool = False) -> dict[str, int]:
    """仅接受 provider 原始整数计量；不调用诊断估算、裁剪或默认补零。"""
    if relay:
        return _relay_usage(usage)
    _reject_noncanonical_usage_fields(usage, kind)

    def count(obj: Any, key: str, default: Any = None) -> int:
        value = _raw(obj, key, default)
        if type(value) is not int or value < 0:
            raise ValueError(f"Missing or invalid raw usage: {key}")
        return value

    counts = dict.fromkeys(_CATEGORIES, 0)
    if kind == "anthropic":
        counts["input"] = count(usage, "input_tokens")
        counts["output"] = count(usage, "output_tokens")
        counts["cache_read"] = count(usage, "cache_read_input_tokens")
        counts["cache_write"] = count(usage, "cache_creation_input_tokens")
        cache = _raw(usage, "cache_creation")
        if cache is not None:
            if count(cache, "ephemeral_1h_input_tokens", 0) != 0:
                raise ValueError("Unexpected 1h cache usage")
            if count(cache, "ephemeral_5m_input_tokens") != counts["cache_write"]:
                raise ValueError("Inconsistent cache creation usage")
        if _raw(usage, "server_tool_use") not in (None, {}):
            raise ValueError("Unexpected server tool usage")
    else:
        input_key, output_key = (
            ("prompt_tokens", "completion_tokens")
            if kind == "chat"
            else ("input_tokens", "output_tokens")
        )
        prompt = count(usage, input_key)
        counts["output"] = count(usage, output_key)
        details = _raw(usage, "prompt_tokens_details" if kind == "chat" else "input_tokens_details")
        counts["cache_read"] = count(details, "cached_tokens")
        if counts["cache_read"] > prompt:
            raise ValueError("Cache input exceeds total input")
        counts["input"] = prompt - counts["cache_read"]
        output_details = _raw(
            usage, "completion_tokens_details" if kind == "chat" else "output_tokens_details"
        )
        if count(output_details, "reasoning_tokens", 0) != 0:
            raise ValueError("Unexpected hidden reasoning usage")
        for key in ("audio_tokens", "accepted_prediction_tokens", "rejected_prediction_tokens"):
            if count(output_details, key, 0) != 0:
                raise ValueError("Unexpected output token category")
        if count(details, "audio_tokens", 0) != 0:
            raise ValueError("Unexpected audio input usage")
        if count(usage, "total_tokens") != prompt + counts["output"]:
            raise ValueError("Inconsistent total raw usage")
    return counts


def _has_complete_plan_usage(response: Any, kind: str, *, relay: bool = False) -> bool:
    """Only a provider usage frame accepted by the strict normalizer is final."""
    usage = _raw(response, "usage")
    if usage is None:
        return False
    if relay:
        # 有的中转站每个流式块都带累计 usage；只有收尾块（无 choices 或带 finish_reason）才是最终值。
        choices = _raw(response, "choices") or []
        if choices and not any(_raw(choice, "finish_reason") for choice in choices):
            return False
    try:
        normalize_plan_usage(usage, kind, relay=relay)
    except _ThinkingNotDisabled:
        return True  # 收尾用量是完整的，只是带了思维链：交给 complete() 停用这个绑定
    except (ValueError, TypeError, AttributeError):
        return False
    return True


def _plan_partial_text(response: Any, kind: str) -> str:
    """仅提取 SDK 正文字段供失败保存；不附带配置、usage 或原始 response。"""
    parts = []
    if kind == "chat":
        choices = _raw(response, "choices")
        if isinstance(choices, (list, tuple)):
            for choice in choices:
                text = _raw(_raw(choice, "message"), "content")
                if isinstance(text, str):
                    parts.append(text)
    elif kind in {"responses", "anthropic"}:
        blocks = _raw(response, "output" if kind == "responses" else "content")
        if isinstance(blocks, (list, tuple)):
            for block in blocks:
                if kind == "responses":
                    if _raw(block, "type") != "message":
                        continue
                    content = _raw(block, "content")
                    if not isinstance(content, (list, tuple)):
                        continue
                else:
                    content = [block]
                for item in content:
                    if _raw(item, "type") == ("output_text" if kind == "responses" else "text"):
                        text = _raw(item, "text")
                        if isinstance(text, str):
                            parts.append(text)
    return "".join(parts)


@dataclass
class PlanAttempt:
    identity: Any
    store: Any
    attempt_id: str
    fence: str | int | None
    config: Any
    kind: str
    meter_id: str
    output_cap: int | None = None
    rates: dict[str, int] | None = None
    upper_bound_units: int | None = None
    finished: bool = False
    cost_context: dict | None = None

    def pending(self, reason: str) -> None:
        if self.finished:
            return
        if self.identity.is_admin:
            self.store.audit_admin_attempt(
                self.identity,
                attempt_id=self.attempt_id,
                profile_id=getattr(self.config, "profile_id", ""),
                model_id=getattr(self.config, "model_id", ""),
                meter_id=self.meter_id,
                usage=None,
                error=reason,
            )
        else:
            self.store.pending(self.attempt_id, self.fence, reason)
        self.finished = True

    def pending_on_error(self, error: BaseException, reason: str) -> None:
        try:
            self.pending(reason)
        except BaseException as reconciliation_error:
            # 发送/结算原错必须继续传播；二次故障不转成功，也不释放可能已发的占用。
            error.reconciliation_error = reconciliation_error

    def rejected(self, error: BaseException, status: int) -> None:
        """供应商返回了 HTTP 错误状态：释放预占；释放不了就照旧挂起。"""
        if self.finished:
            return
        if self.identity.is_admin:
            self.pending(f"provider_rejected_http_{status}")
            return
        try:
            self.store.release_rejected(self.attempt_id, self.fence, status)
            self.finished = True
        except BaseException:
            self.pending_on_error(error, "provider_dispatch_failed")

    def waive(self) -> None:
        """这次提问已经转给别家：这次不收学生的点数，占用当场还回去。

        不改 ``finished``：还在后台读的那条流读到最终用量后照样会来 ``complete``，那时只记成本。
        还不了就照旧按原来的规则结算或挂起，不能挡住下一家回答。
        """
        if self.identity.is_admin:
            return
        try:
            self.store.waive_attempt(self.attempt_id, self.fence)
        except Exception:
            logging.getLogger(__name__).warning(
                "Could not waive the abandoned attempt %s", self.attempt_id, exc_info=True
            )

    def complete(self, response: Any) -> None:
        if self.finished:
            return
        try:
            relay = _is_relay_meter(self.meter_id)
            model = _raw(response, "model")
            # 中转站常把别名改写成实际版本名（实测 deepseek-v4-flash → deepseek-v4.1-flash-1017），
            # 价格绑定的是请求时的目录模型，所以不比对响应里的名字。
            if not self.identity.is_admin and not relay and model != self.config.model:
                raise ValueError("Unexpected or missing response model")
            usage = normalize_plan_usage(_raw(response, "usage"), self.kind, relay=relay)
        except _ThinkingNotDisabled:
            # 这个绑定关不掉思考，继续卖只会每次调用都冻结一份预占：停用它，只挂起这一次。
            if not self.identity.is_admin:
                self.store.disable_meter(self.meter_id, "thinking_not_disabled")
            self.pending("thinking_not_disabled")
            return
        except (ValueError, TypeError, AttributeError):
            self.pending("raw_usage_unavailable")
            return
        request_id, response_id = _raw(response, "_request_id"), _raw(response, "id")
        evidence = {
            "reliable": True,
            "source": "provider_raw_usage",
            "meter_id": self.meter_id,
            "wire_api": self.kind,
            "provider_request_id": request_id if type(request_id) is str and request_id else None,
            "provider_response_id": response_id
            if type(response_id) is str and response_id
            else None,
        }
        if not self.identity.is_admin:
            from deeptutor.services.plans.points import charge_units

            if charge_units(usage, self.rates) > self.upper_bound_units:
                # 由账本原子保留占用并停用 meter，不能先将已验证 usage 降格为估算。
                self.store.save_server_receipt(self.attempt_id, self.fence, usage, evidence)
                self.store.settle(self.attempt_id, self.fence, usage, evidence)
            input_limit = self.config.context_window if relay else _PLAN_METERS[self.meter_id][2]
            if (
                sum(usage[k] for k in ("input", "cache_read", "cache_write")) > input_limit
                or usage["output"] > self.output_cap
            ):
                self.store.disable_meter(self.meter_id, "raw_token_contract_exceeded")
                self.pending("raw_token_contract_exceeded")
                return
        if self.identity.is_admin:
            self.store.audit_admin_attempt(
                self.identity,
                attempt_id=self.attempt_id,
                profile_id=getattr(self.config, "profile_id", ""),
                model_id=getattr(self.config, "model_id", ""),
                meter_id=self.meter_id,
                usage=usage,
                error=None,
            )
        else:
            self.store.save_server_receipt(self.attempt_id, self.fence, usage, evidence)
            self.store.settle(self.attempt_id, self.fence, usage, evidence)
        self.finished = True


def _bound_config(config: Any) -> Any:
    """补上目录绑定 id。智能体循环的客户端配置不带 id：和这一轮选定的模型逐项一致才认，否则拒绝。"""
    from .config import get_llm_config

    if getattr(config, "profile_id", "") and getattr(config, "model_id", ""):
        return config
    scoped = get_llm_config()
    scoped_keys = scoped.api_key if isinstance(scoped.api_key, list) else [scoped.api_key]
    configured_key = getattr(config, "api_key", None)
    if (
        config.model != scoped.model
        or (getattr(config, "base_url", None) or "")
        != (scoped.effective_url or scoped.base_url or "")
        or getattr(config, "binding", "") != scoped.binding
        or configured_key != scoped.api_key
        and configured_key not in scoped_keys
        or (getattr(config, "extra_headers", None) or {}) != (scoped.extra_headers or {})
        or getattr(config, "api_version", None) != scoped.api_version
    ):
        raise _plan_error("unmetered_path", "An unbound model override is not allowed")
    return scoped


def begin_plan_attempt(config: Any, kind: str, body: dict, endpoint: str) -> PlanAttempt:
    from deeptutor.services.plans.access import (
        PlanAccessError,
        current_billing_identity,
        require_billing_account_active,
    )
    from deeptutor.services.plans.store import get_plan_store

    from .config import get_llm_config

    identity = current_billing_identity()
    if identity is None:
        raise _plan_error(
            "billing_identity_missing", "A trusted billing identity is required before sending"
        )
    require_billing_account_active(identity)
    config = config or get_llm_config()
    store = get_plan_store()
    if identity.is_admin:
        return PlanAttempt(
            identity,
            store,
            uuid.uuid4().hex,
            None,
            config,
            kind,
            "admin_unmetered",
            cost_context=_freeze_cost_quote(store, config, kind, endpoint, body),
        )
    config = _bound_config(config)
    # 重读目录可阻断旧连接池/历史任务保留的凭据或 endpoint；payer 不来自凭据 owner。
    current = _catalog_binding(config.profile_id, config.model_id)
    if current.model != config.model or (current.effective_url or "").rstrip("/") != (
        getattr(config, "effective_url", None) or config.base_url or ""
    ).rstrip("/"):
        raise _plan_error("admission_changed", "The catalog binding changed before sending")
    configured_key = getattr(config, "api_key", None)
    keys = current.api_key if isinstance(current.api_key, list) else [current.api_key]
    if (
        (configured_key != current.api_key and configured_key not in keys)
        or getattr(config, "extra_headers", None) != current.extra_headers
        and bool(getattr(config, "extra_headers", None) or current.extra_headers)
        or getattr(config, "binding", "") != current.binding
    ):
        raise _plan_error(
            "admission_changed", "The catalog credentials or provider changed before sending"
        )
    for _ in range(3):
        rate = store.model_rate(identity.account_id, config.profile_id, config.model_id)
        _assert_frozen_binding(rate, current, kind, body, endpoint)
        meter_id = rate["meter_id"]
        backend = _validate_meter_binding(current, meter_id)[0]
        _validate_endpoint(endpoint, backend)
        selected = urlsplit(current.effective_url or current.base_url or "")
        if urlsplit(endpoint).hostname != selected.hostname:
            raise _plan_error(
                "admission_changed", "The actual SDK endpoint differs from the catalog"
            )
        upper = plan_request_bound(current, meter_id, kind, body, rate["rates"])
        try:
            hold = store.reserve_attempt(
                identity,
                config.profile_id,
                config.model_id,
                upper,
                meter_id,
                expected_rate=rate,
                wire_api=kind,
            )
        except PlanAccessError as exc:
            if exc.code == "admission_changed":
                continue
            raise
        try:
            cost_context = _freeze_cost_quote(store, current, kind, endpoint, body)
            latest = _catalog_binding(config.profile_id, config.model_id)
            _assert_frozen_binding(rate, latest, kind, body, endpoint)
            _assert_frozen_binding(rate, config, kind, body, endpoint)
            store.mark_sent(hold["attempt_id"], hold["fence"])
        except PlanAccessError as exc:
            # Only our still-reserved fence can be released without provider evidence.
            try:
                store.release_unsent(hold["attempt_id"], hold["fence"])
            except PlanAccessError as release_error:
                if release_error.code != "attempt_possibly_sent":
                    raise
                raise exc
            if exc.code == "admission_changed":
                continue
            raise
        except BaseException:
            # 读目录失败等非账本异常同样不能留下“已预占却永远不会发送”的占用。
            # 已经 dispatching 的 attempt 释放会被拒绝（保持待核对），这里只尽力而为。
            with contextlib.suppress(Exception):
                store.release_unsent(hold["attempt_id"], hold["fence"])
            raise
        cap = (
            body.get("max_output_tokens")
            if kind == "responses"
            else body.get("max_completion_tokens", body.get("max_tokens"))
        )
        return PlanAttempt(
            identity,
            store,
            hold["attempt_id"],
            hold["fence"],
            current,
            kind,
            meter_id,
            output_cap=cap,
            rates=hold["rate"]["rates"],
            upper_bound_units=hold["upper_bound_units"],
            cost_context=cost_context,
        )
    raise _plan_error("admission_changed", "Admission changed repeatedly before sending")


def _assert_frozen_binding(rate: dict, config: Any, kind: str, body: dict, endpoint: str) -> None:
    from deeptutor.services.plans.pricing import assert_binding

    try:
        assert_binding(
            rate.get("binding_proof"), config, wire_api=kind, body_model=body.get("model")
        )
        if endpoint.rstrip("/") != (
            getattr(config, "effective_url", None) or config.base_url or ""
        ).rstrip("/"):
            raise ValueError("The actual SDK endpoint changed")
    except (ValueError, TypeError, AttributeError) as exc:
        raise _plan_error(
            "admission_changed", "The saved price binding no longer matches this model"
        ) from exc


def _freeze_cost_quote(
    store: Any, config: Any, kind: str, endpoint: str, body: dict
) -> dict | None:
    """Freeze a saved cash source without using or changing student point rates."""
    if body.get("model") != getattr(config, "model", None):
        return None
    if endpoint.rstrip("/") != (
        getattr(config, "effective_url", None) or getattr(config, "base_url", None) or ""
    ).rstrip("/"):
        return None
    try:
        quote = deepcopy(store.cost_quote(config, wire_api=kind, at=datetime.now(timezone.utc)))
        if quote is not None and isinstance(quote.get("started_at"), datetime):
            quote["started_at"] = quote["started_at"].astimezone(timezone.utc).isoformat()
        return quote
    except Exception:
        logging.getLogger(__name__).debug("Native CNY cash quote unavailable", exc_info=True)
        return None


# 用户点停止、断开或提前退出读取时，provider 往往还会在流末尾发出最终 usage 帧。
# 不立即放弃底层流，而是在有界时限内继续读完，按实际用量精确结算；
# 读不到（超时、断流、协议异常）才保持 pending，规格仍然禁止无证据释放。
_STREAM_DRAIN_SECONDS = 120.0
_DRAIN_TASKS: set[asyncio.Task] = set()


def _has_output(chunk: Any) -> bool:
    """这一帧里有没有真正的输出；只报角色的开头帧、空帧、只带用量的帧都不算。"""
    for choice in _raw(chunk, "choices") or []:
        delta = _raw(choice, "delta")
        if _raw(choice, "finish_reason") or any(
            _raw(delta, key)
            for key in ("content", "tool_calls", "reasoning_content", "reasoning", "refusal")
        ):
            return True
    return False


class PlanMeteredStream:
    def __init__(self, stream: Any, attempt: PlanAttempt):
        self.stream, self.attempt, self.iterator = stream, attempt, None
        self._ahead: deque[Any] = deque()  # 等第一个字时先读过的帧，原样留给消费者
        self.error: BaseException | None = None
        self.cash_meter = active_measurement.get()
        self._ended = False
        self._draining = False
        self._upstream_closed = False

    def __getattr__(self, name: str) -> Any:
        return getattr(self.stream, name)

    def __aiter__(self) -> Any:
        return self

    def _observe(self, chunk: Any) -> None:
        """消费者与后台排空共用：记录现金用量，并在拿到最终 usage 时结算。"""
        raw_response = _raw(chunk, "response") if self.attempt.kind == "responses" else chunk
        if self.cash_meter is not None and _raw(raw_response, "usage") is not None:
            self.cash_meter.observe_cash_usage(_raw(raw_response, "usage"))
        if self.attempt.kind == "responses":
            if (
                _raw(chunk, "type")
                in {"response.completed", "response.incomplete", "response.failed"}
                and not self.attempt.finished
                and _has_complete_plan_usage(raw_response, self.attempt.kind)
            ):
                self.attempt.complete(_raw(chunk, "response"))
        elif not self.attempt.finished and _has_complete_plan_usage(
            raw_response,
            self.attempt.kind,
            relay=_is_relay_meter(getattr(self.attempt, "meter_id", "")),
        ):
            self.attempt.complete(chunk)

    async def wait_first_output(self, seconds: float | None) -> None:
        """读到第一段真正的输出为止。到时限还没有就放弃这条流：后台接着读到最终用量，好知道花了多少。"""
        limit = asyncio.timeout(seconds)
        try:
            async with limit:
                while not self._ahead or not _has_output(self._ahead[-1]):
                    self._ahead.append(await self._next())
        except StopAsyncIteration:
            return  # 整条流都没有输出：照旧交给消费者处理
        except BaseException as exc:
            stalled = isinstance(exc, TimeoutError) and limit.expired()
            if stalled:
                self.cash_meter = None  # 这次逻辑调用接下来由别家回答，迟到的用量不能算到它头上
            with contextlib.suppress(Exception):
                await self.close()
            if stalled:
                from .routing import FirstOutputTimeout

                raise FirstOutputTimeout("The relay accepted the request but sent nothing") from exc
            raise

    async def __anext__(self) -> Any:
        if self._draining or not self._ahead:
            return await self._next()
        return self._ahead.popleft()

    async def _next(self) -> Any:
        if self._draining or self._ended:
            raise StopAsyncIteration
        try:
            if self.iterator is None:
                self.iterator = self.stream.__aiter__()
            # 读下一帧放进独立任务并 shield：消费者被取消时，底层读取不会被一起打断，
            # 交给后台排空继续读到最终 usage。
            fetch = asyncio.ensure_future(self.iterator.__anext__())
            try:
                chunk = await asyncio.shield(fetch)
            except asyncio.CancelledError:
                self._begin_drain(fetch)
                raise
            self._observe(chunk)
            return chunk
        except StopAsyncIteration:
            self._ended = True
            self.attempt.pending("stream_ended_without_raw_usage")
            raise
        except asyncio.CancelledError:
            raise
        except BaseException as exc:
            self.error = exc
            self.attempt.pending_on_error(exc, "stream_interrupted")
            raise

    def _begin_drain(self, fetch: "asyncio.Future | None") -> None:
        if self._draining:
            return
        if self.attempt.finished or self._ended:
            if fetch is not None and not fetch.done():
                fetch.cancel()
            return
        self._draining = True
        task = asyncio.ensure_future(self._drain(fetch))
        _DRAIN_TASKS.add(task)
        task.add_done_callback(_DRAIN_TASKS.discard)

    async def _drain(self, fetch: "asyncio.Future | None") -> None:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + _STREAM_DRAIN_SECONDS
        reason = "stream_closed_without_raw_usage"
        try:
            while not self.attempt.finished:
                remaining = deadline - loop.time()
                if remaining <= 0:
                    reason = "stream_drain_timeout"
                    break
                if fetch is None:
                    if self.iterator is None:
                        self.iterator = self.stream.__aiter__()
                    fetch = asyncio.ensure_future(self.iterator.__anext__())
                try:
                    chunk = await asyncio.wait_for(fetch, remaining)
                except StopAsyncIteration:
                    self._ended = True
                    reason = "stream_ended_without_raw_usage"
                    break
                except asyncio.TimeoutError:
                    reason = "stream_drain_timeout"
                    break
                finally:
                    if fetch is not None and fetch.done():
                        fetch = None
                self._observe(chunk)
        except asyncio.CancelledError:
            self.attempt.pending("stream_drain_cancelled")
            raise
        except BaseException as exc:
            self.attempt.pending_on_error(exc, "stream_drain_failed")
        finally:
            if not self.attempt.finished:
                self.attempt.pending(reason)
            with contextlib.suppress(Exception):
                await self._close_upstream()

    async def _close_upstream(self) -> None:
        if self._upstream_closed:
            return
        self._upstream_closed = True
        close = getattr(self.stream, "close", None) or getattr(self.stream, "aclose", None)
        if close:
            result = close()
            if inspect.isawaitable(result):
                await result

    @staticmethod
    def _task_is_being_cancelled() -> bool:
        task = asyncio.current_task()
        return task is not None and task.cancelling() > 0

    async def close(self) -> None:
        if self._draining:
            return
        if (
            not self.attempt.finished
            and not self._ended
            and (
                isinstance(self.error, asyncio.CancelledError)
                or (self.error is None and self._task_is_being_cancelled())
            )
        ):
            # 用户取消：排空到最终 usage，而不是立刻冻结整块上界。
            # 消费者主动 close 或上游报错仍立即 pending，不替它继续付费生成。
            self._begin_drain(None)
            if self._draining:
                return
        if self.error is not None:
            self.attempt.pending_on_error(self.error, "stream_closed_without_raw_usage")
        else:
            self.attempt.pending("stream_closed_without_raw_usage")
        await self._close_upstream()

    async def aclose(self) -> None:
        await self.close()

    async def __aenter__(self) -> Any:
        return self

    async def __aexit__(self, *args: Any) -> None:
        if len(args) > 1 and isinstance(args[1], BaseException):
            self.error = args[1]
        await self.close()


async def plan_physical_call(
    create: Any, *, config: Any, kind: str, endpoint: str, body: dict
) -> Any:
    """一次逻辑调用：先发给选中的绑定，可换家的失败就换路由组里的下一家。"""
    from deeptutor.services.plans.access import current_billing_identity

    from . import routing

    identity = current_billing_identity()
    if identity is not None and not identity.is_admin and config is not None:
        # 路由要靠绑定 id 找同组的别家：聊天、解题、出题的客户端配置都不带 id，先补上再选。
        config = _bound_config(config)
    first_error: BaseException | None = None
    abandoned: list[PlanAttempt] = []
    for candidate in routing.candidates(
        create, config=config, kind=kind, endpoint=endpoint, body=body
    ):
        # 轮到下一家了，上一家那次就不收学生的；没有下一家可问时不走到这里，照旧结算或挂起。
        for attempt in abandoned:
            attempt.waive()
        abandoned = []
        started = time.monotonic()
        # 能换家的流式请求要等到第一个字才算这一家答上了：接了请求却不出字，和连不上一样换下一家。
        watched = candidate.route is not None and bool(body.get("stream"))
        limit = candidate.first_output_limit if watched else None
        try:
            result = await _plan_physical_attempt(
                candidate.create,
                config=candidate.config,
                kind=kind,
                endpoint=candidate.endpoint,
                body=candidate.body,
                open_limit=limit,
                sent=abandoned,
            )
            if watched:
                spent = time.monotonic() - started
                await result.wait_first_output(None if limit is None else limit - spent)
        except BaseException as exc:
            failure = routing.classify_failure(exc)
            if failure is None:
                raise
            routing.record_failure(candidate.key, failure, exc)
            first_error = first_error or exc
            continue
        routing.record_success(candidate, time.monotonic() - started, first_output=watched)
        return result
    raise first_error


async def _open_within(opening: asyncio.Task, attempt: PlanAttempt, seconds: float) -> Any:
    """等响应头，最多等 ``seconds`` 秒；到时限不掐断请求，交给后台等它的结果再结算。"""
    from .routing import FirstOutputTimeout

    try:
        done, _ = await asyncio.wait({opening}, timeout=seconds)
    except asyncio.CancelledError:
        opening.cancel()
        await asyncio.wait({opening})
        raise
    if done:
        return opening.result()
    task = asyncio.ensure_future(_settle_late_opening(opening, attempt))
    _DRAIN_TASKS.add(task)
    task.add_done_callback(_DRAIN_TASKS.discard)
    raise FirstOutputTimeout("The relay accepted the request but sent nothing")


async def _settle_late_opening(opening: asyncio.Task, attempt: PlanAttempt) -> None:
    """已经换家的那次请求：对方后来答上了就读到最终用量，记下花了多少（不收学生的，见 ``waive``）。"""
    try:
        response = await asyncio.wait_for(opening, _STREAM_DRAIN_SECONDS)
    except BaseException as exc:
        _dispatch_failed(attempt, exc)
        if isinstance(exc, asyncio.CancelledError):
            raise
        return
    stream = PlanMeteredStream(response, attempt)
    stream.cash_meter = None
    stream._begin_drain(None)


async def _plan_physical_attempt(
    create: Any,
    *,
    config: Any,
    kind: str,
    endpoint: str,
    body: dict,
    open_limit: float | None = None,
    sent: list[PlanAttempt],
) -> Any:
    """发给一家。占好点数、准备发出的那次记进 ``sent``，换家时由调用方决定它收不收费。"""
    from .routing import FirstOutputTimeout

    attempt = begin_plan_attempt(config, kind, body, endpoint)
    sent.append(attempt)
    meter = active_measurement.get()
    if meter is not None:
        meter.bind_cash(attempt.cost_context, kind=kind, config=attempt.config)
    response = None
    try:
        if open_limit is None:
            response = await create(**body)
        else:
            opening = asyncio.ensure_future(create(**body))
            response = await _open_within(opening, attempt, open_limit)
        if body.get("stream"):
            return PlanMeteredStream(response, attempt)
        if meter is not None:
            meter.observe_cash_usage(_raw(response, "usage"))
        attempt.complete(response)
        return response
    except BaseException as exc:
        if response is not None and not body.get("stream"):
            text = _plan_partial_text(response, kind)
            if text:
                exc.partial_text = text
        if response is not None:
            attempt.pending_on_error(exc, "settlement_failed")
        elif not isinstance(exc, FirstOutputTimeout):  # 那种还在后台等结果，由它结算
            _dispatch_failed(attempt, exc)
        raise


def _dispatch_failed(attempt: "PlanAttempt", exc: BaseException) -> None:
    """请求没拿到响应就失败了：对方用错误状态码明确拒绝时释放预占，其余（超时、断连）挂起。"""
    status = getattr(exc, "status_code", None)
    if isinstance(status, int) and 400 <= status < 600 and status not in _OUTCOME_UNKNOWN_STATUSES:
        # 没有生成内容：释放预占，不让学生额度被占住。
        attempt.rejected(exc, status)
    else:
        attempt.pending_on_error(exc, "provider_dispatch_failed")


def instrument_plan_client(
    client: Any, *, config: Any, kind: str = "chat", endpoint: str = ""
) -> Any:
    """只包真正 SDK create；key rotation 的每个底层 client 各有一个发送边界。"""
    resource = client.responses if kind == "responses" else client.chat.completions
    create = resource.create
    if getattr(create, "_plan_metered", False):
        return client

    async def create_metered(**body: Any) -> Any:
        resolved = config() if callable(config) else config
        return await plan_physical_call(
            create, config=resolved, kind=kind, endpoint=endpoint or str(client.base_url), body=body
        )

    create_metered._plan_metered = True
    resource.create = create_metered
    return client


class _ShieldedIter:
    """Anthropic 事件迭代：每次读取放进独立任务并 shield，被取消时交给后台排空继续读。"""

    def __init__(self, owner: "PlanAnthropicStream"):
        self.owner = owner
        self.inner = owner.stream.__aiter__()

    def __aiter__(self) -> "_ShieldedIter":
        return self

    async def __anext__(self) -> Any:
        fetch = asyncio.ensure_future(self.inner.__anext__())
        try:
            return await asyncio.shield(fetch)
        except asyncio.CancelledError:
            self.owner._inflight = fetch
            raise


class PlanAnthropicStream:
    """Anthropic stream 在 manager enter 时出网，在 final_message 上结算。"""

    def __init__(self, manager: Any, *, config: Any, body: dict, endpoint: str):
        self.manager, self.config, self.body, self.endpoint = manager, config, body, endpoint
        self.attempt: PlanAttempt | None = None
        self.stream: Any = None
        self.cash_meter: Any = None
        self._iter: _ShieldedIter | None = None
        self._inflight: "asyncio.Future | None" = None
        self._draining = False

    async def __aenter__(self) -> Any:
        self.attempt = begin_plan_attempt(self.config, "anthropic", self.body, self.endpoint)
        self.cash_meter = active_measurement.get()
        if self.cash_meter is not None:
            self.cash_meter.bind_cash(
                self.attempt.cost_context, kind="anthropic", config=self.attempt.config
            )
        try:
            self.stream = await self.manager.__aenter__()
            return self
        except BaseException as exc:
            _dispatch_failed(self.attempt, exc)
            raise

    def __getattr__(self, name: str) -> Any:
        return getattr(self.stream, name)

    def __aiter__(self) -> Any:
        if self._iter is None:
            self._iter = _ShieldedIter(self)
        return self._iter

    async def get_final_message(self) -> Any:
        try:
            response = await self.stream.get_final_message()
            if self.cash_meter is not None:
                self.cash_meter.observe_cash_usage(_raw(response, "usage"))
            self.attempt.complete(response)
            return response
        except asyncio.CancelledError:
            self._begin_drain()
            raise
        except BaseException as exc:
            self.attempt.pending_on_error(exc, "stream_interrupted")
            raise

    def _begin_drain(self) -> None:
        if self._draining or self.attempt is None or self.attempt.finished or self.stream is None:
            return
        self._draining = True
        task = asyncio.ensure_future(self._drain())
        _DRAIN_TASKS.add(task)
        task.add_done_callback(_DRAIN_TASKS.discard)

    async def _drain(self) -> None:
        """用户取消后继续读完事件并取最终消息；失败才保持 pending。"""

        async def finish() -> Any:
            inner = self._iter.inner if self._iter is not None else self.stream.__aiter__()
            pending = self._inflight
            while True:
                if pending is None:
                    pending = asyncio.ensure_future(inner.__anext__())
                try:
                    await pending
                except StopAsyncIteration:
                    break
                pending = None
            return await self.stream.get_final_message()

        reason = "stream_closed_without_raw_usage"
        try:
            response = await asyncio.wait_for(finish(), _STREAM_DRAIN_SECONDS)
            if self.cash_meter is not None:
                self.cash_meter.observe_cash_usage(_raw(response, "usage"))
            self.attempt.complete(response)
        except asyncio.TimeoutError:
            reason = "stream_drain_timeout"
        except asyncio.CancelledError:
            self.attempt.pending("stream_drain_cancelled")
            raise
        except BaseException as exc:
            self.attempt.pending_on_error(exc, "stream_drain_failed")
        finally:
            if not self.attempt.finished:
                self.attempt.pending(reason)
            with contextlib.suppress(Exception):
                await self.manager.__aexit__(None, None, None)

    async def __aexit__(self, *args: Any) -> Any:
        exc = args[1] if len(args) > 1 else None
        if (
            isinstance(exc, asyncio.CancelledError)
            and self.attempt is not None
            and not self.attempt.finished
            and self.stream is not None
        ):
            # 用户取消：由后台排空接管并在结束后关闭连接；异常继续向上传播。
            self._begin_drain()
            if self._draining:
                return None
        if isinstance(exc, BaseException):
            self.attempt.pending_on_error(exc, "stream_closed_without_raw_usage")
        else:
            self.attempt.pending("stream_closed_without_raw_usage")
        return await self.manager.__aexit__(*args)


class TurnUsage:
    def __init__(self, *, session_id: str = "", turn_id: str = "", source: str = "") -> None:
        self.session_id = session_id
        self.turn_id = turn_id or uuid.uuid4().hex
        self.source = source
        self.calls: list[dict[str, Any]] = []

    def summary(self) -> dict[str, Any] | None:
        if not self.calls:
            return None
        calls = self.calls
        totals = {
            key: sum(c.get(key, 0) or 0 for c in calls)
            for key in (
                "prompt_tokens",
                "completion_tokens",
                "total_tokens",
                "cache_read_input_tokens",
                "cache_creation_input_tokens",
                "reasoning_tokens",
                "duration_seconds",
            )
        }
        cache_calls = [c for c in calls if c.get("cache_read_input_tokens") is not None]
        cache_input = sum(c["prompt_tokens"] for c in cache_calls)
        timed = [c for c in calls if c.get("ttft_seconds") is not None]
        generated = [c for c in calls if c.get("generation_seconds") and not c["estimated"]]
        generation_seconds = sum(c["generation_seconds"] for c in generated)
        result = {
            **totals,
            "total_calls": len(calls),
            "cache_reported_calls": len(cache_calls),
            "cache_input_tokens": cache_input,
            "cache_hit_rate": (
                totals["cache_read_input_tokens"] / cache_input if cache_input else None
            ),
            "ttft_seconds": (sum(c["ttft_seconds"] for c in timed) / len(timed) if timed else None),
            "ttft_calls": len(timed),
            "generation_seconds": generation_seconds,
            "timed_completion_tokens": sum(c["completion_tokens"] for c in generated),
            "tokens_per_second": (
                sum(c["completion_tokens"] for c in generated) / generation_seconds
                if generation_seconds
                else None
            ),
            "estimated_calls": sum(c["estimated"] for c in calls),
            "call_details": list(calls),
        }
        from deeptutor.logging.stats.llm_stats import can_view_costs, sum_costs_cny

        if can_view_costs():
            result["total_cost_cny"] = sum_costs_cny(call.get("cost_cny") for call in calls)
        return project_usage_summary(result)


def project_usage_summary(summary: dict) -> dict:
    from deeptutor.logging.stats.llm_stats import can_view_costs

    from .usage_ledger import _CALL_FIELDS

    if can_view_costs():
        return deepcopy(summary)
    allowed = _CALL_FIELDS | {
        "total_calls",
        "cache_reported_calls",
        "cache_input_tokens",
        "ttft_calls",
        "timed_completion_tokens",
        "estimated_calls",
        "call_details",
    }
    result = {
        key: value
        for key, value in summary.items()
        if key in allowed
        and (key == "call_details" or value is None or type(value) in (str, int, float, bool))
    }
    if isinstance(result.get("call_details"), list):
        result["call_details"] = [
            {
                key: value
                for key, value in call.items()
                if key in _CALL_FIELDS and (value is None or type(value) in (str, int, float, bool))
            }
            for call in result["call_details"]
            if isinstance(call, dict)
        ]
    return result


current_usage: ContextVar[TurnUsage | None] = ContextVar("llm_turn_usage", default=None)
# Prevent native adapter and factory instrumentation from counting the same call twice.
measurement_active: ContextVar[bool] = ContextVar("llm_measurement_active", default=False)
active_measurement: ContextVar[CallMeasurement | None] = ContextVar(
    "llm_active_measurement", default=None
)
call_observer: ContextVar[list[dict] | None] = ContextVar("llm_call_observer", default=None)


def _cash_usage(raw_usage: Any, kind: str, categories: dict) -> dict[str, int]:
    """Cash-only disjoint usage; strict point normalization stays independent."""

    def count(obj, key, *, required=True):
        value = _raw(obj, key)
        if value is None and not required:
            return 0
        if type(value) is not int or value < 0:
            raise ValueError("Missing or invalid cash usage")
        return value

    def detail(category, candidates, *, independent=False):
        values = [value for value in candidates if value is not None]
        if not values:
            if independent or categories[category]["status"] == "priced":
                raise ValueError("Missing applicable cash token category")
            return 0
        if any(type(value) is not int or value < 0 or value != values[0] for value in values):
            raise ValueError("Contradictory cash token categories")
        return values[0]

    native = kind == "anthropic"
    prompt_key, output_key = (
        ("input_tokens", "output_tokens")
        if kind != "chat"
        else ("prompt_tokens", "completion_tokens")
    )
    prompt, output = count(raw_usage, prompt_key), count(raw_usage, output_key)
    pd = _raw(raw_usage, "input_tokens_details" if kind == "responses" else "prompt_tokens_details")
    od = _raw(
        raw_usage, "output_tokens_details" if kind == "responses" else "completion_tokens_details"
    )
    read = detail(
        "cache_read",
        [
            _raw(pd, "cached_tokens"),
            _raw(raw_usage, "cached_tokens"),
            _raw(raw_usage, "cache_read_input_tokens"),
            _raw(raw_usage, "prompt_cache_hit_tokens"),
        ],
        independent=native,
    )
    write = detail(
        "cache_write", [_raw(raw_usage, "cache_creation_input_tokens")], independent=native
    )
    reasoning = detail(
        "reasoning", [_raw(od, "reasoning_tokens"), _raw(raw_usage, "reasoning_tokens")]
    )
    if reasoning > output or not native and read + write > prompt:
        raise ValueError("Cash token subset exceeds its total")
    if not native and _raw(raw_usage, "total_tokens") is not None:
        if count(raw_usage, "total_tokens") != prompt + output:
            raise ValueError("Inconsistent total cash usage")
    for details in (pd, od):
        for key in ("audio_tokens", "accepted_prediction_tokens", "rejected_prediction_tokens"):
            if count(details, key, required=False):
                raise ValueError("Unpriced cash usage category")
    usage = {
        "input": prompt if native else prompt - read - write,
        "cache_read": read,
        "cache_write": write,
        "output": output - reasoning,
        "reasoning": reasoning,
    }
    for category in _CATEGORIES:
        contract = categories[category]
        status = contract["status"]
        if status == "not_applicable" and usage[category]:
            raise ValueError("Unexpected non-applicable cash category")
        if status == "included":
            target = contract.get("included_in")
            if (category, target) not in {
                ("reasoning", "output"),
                ("cache_read", "input"),
                ("cache_write", "input"),
            }:
                raise ValueError("Unsupported cash inclusion contract")
            usage[target] += usage[category]
            usage[category] = 0
        elif status not in {"priced", "not_applicable"}:
            raise ValueError("Unknown cash category contract")
    return usage


class CallMeasurement:
    def __init__(self, *, model: str = "", provider: str = "", messages: Any = None):
        self.enabled = not measurement_active.get()
        self.collector = current_usage.get() if self.enabled else None
        self.observer = call_observer.get() if self.enabled else None
        self.call_id = uuid.uuid4().hex
        self.started_at = time.time()
        self.ledger = None
        if self.enabled:
            from .usage_ledger import ledger_path

            try:
                self.ledger = ledger_path()
            except Exception:
                logging.getLogger(__name__).exception("Unable to resolve usage ledger")
        self.model, self.provider = model, provider
        self.started = time.perf_counter()
        self.first: float | None = None
        self.last: float | None = None
        self.output_chars = 0
        # Estimate only when the API does not report usage; never persist message text.
        self.estimated_prompt_tokens = estimate_prompt_tokens(messages) if self.enabled else 0
        self.usage: Any = None
        self.finished = False
        self.cost_context: dict | None = None
        self.cash_kind: str | None = None
        self.physical_calls = 0
        self.cash_raw_usage: Any = None
        self._has_physical_usage = False

    def bind_cash(self, context: dict | None, *, kind: str, config: Any) -> None:
        self.physical_calls += 1
        self.cost_context = deepcopy(context) if self.physical_calls == 1 else None
        self.cash_kind = kind
        self.model = getattr(config, "model", self.model)
        self.provider = getattr(config, "provider_name", None) or getattr(
            config, "binding", self.provider
        )

    def observe_cash_usage(self, raw_usage: Any) -> None:
        self.cash_raw_usage = raw_usage
        self._has_physical_usage = True

    def delta(self, value: Any) -> None:
        if not value:
            return
        now = time.perf_counter()
        if self.first is None:
            self.first = now
        self.last = now
        self.output_chars += len(str(value))

    def chunk(self, chunk: Any) -> None:
        if not self._has_physical_usage and _raw(chunk, "usage") is not None:
            self.cash_raw_usage = _raw(chunk, "usage")
        if usage := usage_breakdown(getattr(chunk, "usage", None)):
            self.usage = usage
        for choice in getattr(chunk, "choices", []) or []:
            delta = getattr(choice, "delta", None)
            if delta is not None:
                self.delta(getattr(delta, "content", None))
                self.delta(
                    getattr(delta, "reasoning_content", None) or getattr(delta, "reasoning", None)
                )
                for tool in getattr(delta, "tool_calls", []) or []:
                    self.delta(getattr(getattr(tool, "function", None), "arguments", None))

    def finish(self, response: Any = None, *, status: str = "completed") -> None:
        if self.finished or not self.enabled:
            return
        self.finished = True
        if response is not None:
            self.usage = getattr(response, "usage", None) or self.usage
            if not self._has_physical_usage:
                self.cash_raw_usage = _raw(response, "usage")
        counts = usage_breakdown(self.usage)
        estimated = not bool(counts)
        if estimated:
            response_text = getattr(response, "content", "") or ""
            if not response_text:
                for choice in getattr(response, "choices", []) or []:
                    message = getattr(choice, "message", None)
                    response_text += str(getattr(message, "content", "") or "")
                    response_text += str(getattr(message, "reasoning_content", "") or "")
            output = self.output_chars or len(response_text)
            counts = {
                "prompt_tokens": self.estimated_prompt_tokens,
                "completion_tokens": int(output / 3.5),
            }
            counts["total_tokens"] = sum(counts.values())
        duration = time.perf_counter() - self.started
        # Use last model delta, excluding usage-only trailers and UI rendering.
        generation = self.last - self.first if self.first is not None and self.last else 0
        record = {
            "call_id": self.call_id,
            **counts,
            "model": self.model,
            "provider": self.provider,
            "status": status,
            "estimated": estimated,
            "duration_seconds": duration,
            "ttft_seconds": self.first - self.started if self.first is not None else None,
            "generation_seconds": generation if generation > 0 else None,
            "tokens_per_second": (
                counts["completion_tokens"] / generation
                if generation > 0 and not estimated
                else None
            ),
            "cache_hit_rate": (
                counts["cache_read_input_tokens"] / counts["prompt_tokens"]
                if "cache_read_input_tokens" in counts and counts["prompt_tokens"]
                else None
            ),
        }
        record["cost_cny"] = None
        if self.cost_context is not None and status == "completed":
            from deeptutor.services.plans.pricing import cash_quote

            entry = self.cost_context["entry"]
            args = {
                "started_at": self.cost_context["started_at"],
                "ended_at": datetime.now(timezone.utc),
            }
            quote = cash_quote(entry, **args)
            cash_usage = None
            try:
                cash_usage = _cash_usage(self.cash_raw_usage, self.cash_kind, quote["categories"])
                quote = cash_quote(entry, usage=cash_usage, **args)
            except (ValueError, TypeError, KeyError):
                pass
            record["cost_cny"] = quote["cost_cny"]
            record["cost_quote"] = {
                **deepcopy(self.cost_context),
                "estimate": quote,
                "billable_tokens": cash_usage,
            }
        if self.collector is not None:
            self.collector.calls.append(record)
        if self.observer is not None:
            self.observer.append(record)
        if self.ledger is not None:
            from .usage_ledger import record_call

            try:
                record_call(
                    self.ledger,
                    record,
                    started_at=self.started_at,
                    session_id=self.collector.session_id if self.collector else "",
                    turn_id=self.collector.turn_id if self.collector else "",
                    source=self.collector.source if self.collector else "",
                )
            except Exception:
                logging.getLogger(__name__).exception("Unable to persist LLM usage")


async def measure_provider_call(call: Any, *, provider: str = "", **kwargs: Any) -> Any:
    """Measure each provider attempt, before callbacks are buffered by the factory."""
    meter = CallMeasurement(
        model=kwargs.get("model") or "", provider=provider, messages=kwargs.get("messages")
    )
    for key in ("on_content_delta", "on_reasoning_delta", "on_tool_args_delta"):
        callback = kwargs.get(key)
        if callback is not None:

            def wrap(original: Any) -> Any:
                async def measured(*args: Any, **kw: Any) -> Any:
                    meter.delta(args[-1] if args else None)
                    return await original(*args, **kw)

                return measured

            kwargs[key] = wrap(callback)
    token = measurement_active.set(True)
    active = active_measurement.set(meter) if meter.enabled else None
    try:
        response = await call(**kwargs)
        meter.finish(
            response, status="failed" if response.finish_reason == "error" else "completed"
        )
        return response
    except BaseException:
        meter.finish(status="interrupted")
        raise
    finally:
        if active is not None:
            active_measurement.reset(active)
        measurement_active.reset(token)


class MeasuredStream:
    def __init__(self, stream: Any, meter: CallMeasurement):
        self.stream, self.meter = stream, meter
        self.iterator: Any = None

    def __getattr__(self, name: str) -> Any:
        return getattr(self.stream, name)

    def __aiter__(self) -> Any:
        return self

    async def __anext__(self) -> Any:
        token = measurement_active.set(True)
        try:
            if self.iterator is None:
                self.iterator = self.stream.__aiter__()
            chunk = await self.iterator.__anext__()
            self.meter.chunk(chunk)
            return chunk
        except StopAsyncIteration:
            self.meter.finish()
            raise
        except BaseException:
            self.meter.finish(status="interrupted")
            raise
        finally:
            measurement_active.reset(token)

    async def close(self) -> None:
        self.meter.finish(status="interrupted")
        close = getattr(self.stream, "close", None) or getattr(self.stream, "aclose", None)
        if close:
            await close()

    async def aclose(self) -> None:
        await self.close()

    async def __aenter__(self) -> Any:
        return self

    async def __aexit__(self, *args: Any) -> None:
        await self.close()


def instrument_client(client: Any, *, model: str = "", provider: str = "") -> Any:
    create = client.chat.completions.create

    async def measured_create(**kwargs: Any) -> Any:
        meter = CallMeasurement(
            model=kwargs.get("model") or model, provider=provider, messages=kwargs.get("messages")
        )
        token = measurement_active.set(True)
        active = active_measurement.set(meter) if meter.enabled else None
        try:
            result = await create(**kwargs)
            if kwargs.get("stream"):
                return MeasuredStream(result, meter)
            meter.finish(result)
            return result
        except BaseException:
            meter.finish(status="failed")
            raise
        finally:
            if active is not None:
                active_measurement.reset(active)
            measurement_active.reset(token)

    client.chat.completions.create = measured_create
    return client
