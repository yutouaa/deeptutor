"""原生人民币价目校验、真实绑定及整数派生；不读取供应商价格或凭据。"""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
import math
import re
from typing import Any
from urllib.parse import parse_qsl, urlsplit
from zoneinfo import ZoneInfo

from .points import POINT_SCALE, USAGE_CATEGORIES, parse_points

CATEGORIES = tuple(sorted(USAGE_CATEGORIES))
_RFC3339 = r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})"
_SECRET_KEYS = {
    "key",
    "apikey",
    "authorization",
    "password",
    "secret",
    "token",
    "accesstoken",
    "refreshtoken",
    "credentials",
    "headers",
    "extraheaders",
    "cookie",
}


def parse_decimal_6(value: str) -> int:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,18}(?:\.[0-9]{1,6})?", value):
        raise ValueError("单价须为最多18位整数、6位小数的ASCII十进制字符串")
    return parse_points(value)


def parse_conversion(value: str) -> int:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,18}", value) or int(value) <= 0:
        raise ValueError("points_per_cny须为1至18位ASCII正整数字符串")
    return int(value)


def _price(value: str) -> str:
    amount = parse_decimal_6(value)
    return f"{amount // POINT_SCALE}.{amount % POINT_SCALE:06d}"


def _time(value: Any) -> datetime:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            raise ValueError("时间必须带时区")
        return value.astimezone(timezone.utc)
    if not isinstance(value, str) or not re.fullmatch(_RFC3339, value):
        raise ValueError("时间须为带时区RFC3339")
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


def _url(value: Any) -> None:
    if not isinstance(value, str):
        raise ValueError("来源须为无凭据HTTP(S) URL")
    parsed = urlsplit(value)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.hostname
        or parsed.username
        or parsed.password
    ):
        raise ValueError("来源须为无凭据HTTP(S) URL")
    if any(
        re.sub(r"[^a-z]", "", key.lower()) in _SECRET_KEYS for key, _ in parse_qsl(parsed.query)
    ):
        raise ValueError("URL不得包含凭据")


def _secrets(value: Any) -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                raise ValueError("JSON键须为字符串")
            if re.sub(r"[^a-z]", "", key.lower()) in _SECRET_KEYS:
                raise ValueError("价目不得包含秘密字段")
            _secrets(item)
    elif isinstance(value, list):
        for item in value:
            _secrets(item)
    elif isinstance(value, str):
        if value.startswith(("sk-", "Bearer ")):
            raise ValueError("价目不得包含凭据")
        if "://" in value:
            parsed = urlsplit(value)
            if parsed.username or parsed.password:
                raise ValueError("价目不得包含带凭据URL")
            if any(
                re.sub(r"[^a-z]", "", key.lower()) in _SECRET_KEYS
                for key, _ in parse_qsl(parsed.query)
            ):
                raise ValueError("价目URL不得包含凭据")
    elif isinstance(value, float) and not math.isfinite(value):
        raise ValueError("JSON不得含非有限值")


def _pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("JSON含重复键")
        result[key] = value
    return result


def binding_key(profile_id: str, model_id: str) -> str:
    return json.dumps([profile_id, model_id], ensure_ascii=False, separators=(",", ":"))


def normalize_document(document: str | dict) -> tuple[dict, list[dict]]:
    """无目录纯解析；未知条件保留为草稿，畸形/秘密输入直接拒绝。"""
    if isinstance(document, str):
        if len(document.encode("utf-8")) > 1_048_576:
            raise ValueError("JSON不得超过1MiB")
        try:
            data = json.loads(
                document,
                object_pairs_hook=_pairs,
                parse_constant=lambda _: (_ for _ in ()).throw(ValueError("非法JSON数值")),
            )
        except (json.JSONDecodeError, RecursionError) as exc:
            raise ValueError("无效JSON") from exc
    elif isinstance(document, dict):
        try:
            raw = json.dumps(document, ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError, RecursionError) as exc:
            raise ValueError("无效JSON对象") from exc
        if len(raw.encode("utf-8")) > 1_048_576:
            raise ValueError("JSON不得超过1MiB")
        data = deepcopy(document)
    else:
        raise ValueError("document须为JSON对象或文本")
    if (
        not isinstance(data, dict)
        or type(data.get("schema_version")) is not int
        or data["schema_version"] != 1
    ):
        raise ValueError("仅支持schema_version=1")
    if data.get("currency") != "CNY" or data.get("unit") != "1M_tokens":
        raise ValueError("仅支持原生CNY/1M_tokens")
    entries = data.get("entries")
    if (
        not isinstance(entries, list)
        or not 1 <= len(entries) <= 1000
        or any(not isinstance(e, dict) for e in entries)
    ):
        raise ValueError("entries须为1至1000行对象")
    try:
        _secrets(data)
    except RecursionError as exc:
        raise ValueError("JSON嵌套过深") from exc
    blockers: list[dict] = []

    def block(path, reason):
        blockers.append({"path": path, "reason": reason})

    def fields(value, allowed, path):
        for key in sorted(set(value) - set(allowed)):
            block(f"{path}.{key}", "首版无法表达的条件，保留草稿")

    def categories(value, path):
        if not isinstance(value, dict):
            block(path, "必须逐类声明五类互斥计费状态")
            return
        fields(value, CATEGORIES, path)
        for category in CATEGORIES:
            row = value.get(category)
            sub = f"{path}.{category}"
            if not isinstance(row, dict):
                block(sub, "缺少类别状态")
                continue
            status = row.get("status")
            allowed = {"status", "reason"}
            if status == "priced":
                allowed.add("price_cny")
                if row.get("price_cny") is None:
                    block(sub, "priced类别缺少价格")
                else:
                    row["price_cny"] = _price(row["price_cny"])
            elif status in ("included", "not_applicable"):
                allowed.add("contract_evidence")
                if (
                    not isinstance(row.get("contract_evidence"), str)
                    or not row["contract_evidence"].strip()
                ):
                    block(sub, "非独立收费状态缺合同依据")
                if status == "included":
                    allowed.add("included_in")
                    if row.get("included_in") not in CATEGORIES or row["included_in"] == category:
                        block(sub, "included_in须指向其他计费类别")
            else:
                block(sub, "未知计费类别或价格")
            fields(row, allowed, sub)
        for category in CATEGORIES:
            seen = set()
            target = category
            while isinstance(value.get(target), dict) and value[target].get("status") == "included":
                if target in seen:
                    block(f"{path}.{category}", "包含关系不可循环")
                    break
                seen.add(target)
                target = value[target].get("included_in")
                if not isinstance(target, str):
                    break
            if seen and (
                not isinstance(value.get(target), dict) or value[target].get("status") != "priced"
            ):
                block(f"{path}.{category}", "包含关系须最终归入priced类别")

    fields(data, {"schema_version", "currency", "unit", "entries"}, "document")
    identities = set()
    for index, entry in enumerate(entries):
        path = f"entries[{index}]"
        fields(
            entry,
            {
                "provider_name",
                "profile_id",
                "model_id",
                "supplier_model",
                "source_url",
                "checked_at",
                "effective_from",
                "effective_until",
                "billing_time_basis",
                "billing_time_basis_source",
                "pricing",
            },
            path,
        )
        for field in (
            "provider_name",
            "profile_id",
            "model_id",
            "supplier_model",
            "source_url",
            "checked_at",
            "effective_from",
            "billing_time_basis_source",
        ):
            if not isinstance(entry.get(field), str) or not entry[field].strip():
                block(f"{path}.{field}", "缺少必填身份或来源")
        identity = (entry.get("profile_id"), entry.get("model_id"))
        if all(isinstance(item, str) and item for item in identity):
            if identity in identities:
                raise ValueError("重复profile_id/model_id绑定行")
            identities.add(identity)
        if entry.get("source_url"):
            try:
                _url(entry["source_url"])
            except ValueError:
                block(f"{path}.source_url", "来源URL无效或含凭据")
        for field in ("checked_at", "effective_from", "effective_until"):
            if entry.get(field) is not None:
                try:
                    entry[field] = _time(entry[field]).isoformat().replace("+00:00", "Z")
                except ValueError:
                    block(f"{path}.{field}", "时间须为带时区RFC3339")
        try:
            if entry.get("effective_until") and _time(entry["effective_until"]) <= _time(
                entry.get("effective_from")
            ):
                block(path, "effective_until须晚于effective_from")
        except ValueError:
            pass
        if entry.get("billing_time_basis") not in (
            "request_start",
            "request_end",
            "provider_billed",
            "unknown",
        ):
            block(f"{path}.billing_time_basis", "不支持的计费时点依据")
        pricing = entry.get("pricing")
        if not isinstance(pricing, dict):
            block(f"{path}.pricing", "缺少可表达价格")
            continue
        kind = pricing.get("kind")
        if kind == "flat":
            fields(pricing, {"kind", "categories"}, f"{path}.pricing")
            categories(pricing.get("categories"), f"{path}.pricing.categories")
        elif kind == "daily_bands":
            fields(pricing, {"kind", "timezone", "bands"}, f"{path}.pricing")
            if pricing.get("timezone") not in ("UTC", "Asia/Shanghai"):
                block(f"{path}.pricing.timezone", "首版只支持UTC/Asia/Shanghai")
            bands = pricing.get("bands")
            if not isinstance(bands, list) or not bands:
                block(f"{path}.pricing.bands", "缺少全天时段")
                continue
            intervals = []
            for number, band in enumerate(bands):
                sub = f"{path}.pricing.bands[{number}]"
                if not isinstance(band, dict):
                    block(sub, "时段须为对象")
                    continue
                fields(band, {"start", "end", "categories"}, sub)
                try:
                    start, end = _minute(band.get("start")), _minute(band.get("end"), end=True)
                    if start >= end:
                        raise ValueError("空时段")
                    intervals.append((start, end))
                except ValueError:
                    block(sub, "时段须为合法HH:mm半开区间，结束可为24:00")
                categories(band.get("categories"), f"{sub}.categories")
            intervals.sort()
            if (
                not intervals
                or intervals[0][0] != 0
                or intervals[-1][1] != 1440
                or any(a[1] != b[0] for a, b in zip(intervals, intervals[1:]))
            ):
                block(f"{path}.pricing.bands", "时段须无重叠且完整覆盖全天")
            if len(intervals) == len(bands):
                bands.sort(key=lambda row: row["start"])
        else:
            block(f"{path}.pricing.kind", "未知阶梯/模态等条件不可压平")
    return data, blockers


def _minute(value: Any, *, end: bool = False) -> int:
    if end and value == "24:00":
        return 1440
    if not isinstance(value, str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", value):
        raise ValueError("无效时段")
    hour, minute = map(int, value.split(":"))
    return hour * 60 + minute


def binding_proof(
    config: Any,
    *,
    connection_ref: str = "",
    wire_api: str | None = None,
    meter_id: str | None = None,
) -> dict:
    """只冻结计价身份；凭据/header不进入内容或指纹。"""
    endpoint = getattr(config, "effective_url", None) or getattr(config, "base_url", None) or ""
    parsed = urlsplit(endpoint)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("无法证明无凭据实际端点")
    endpoint = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}{parsed.path.rstrip('/')}"
    provider = getattr(config, "provider_name", None) or getattr(config, "binding", "")
    configured = getattr(config, "wire_api", None) or "auto"
    allowed = (
        ["chat", "responses"]
        if provider in {"openai", "azure_openai"}
        else ["anthropic"]
        if getattr(config, "api_format", None) == "anthropic" or provider == "anthropic"
        else ["chat" if configured in {"auto", "chat_completions"} else configured]
    )
    proof = {
        "profile_id": getattr(config, "profile_id", ""),
        "model_id": getattr(config, "model_id", ""),
        "provider_name": provider,
        "supplier_model": getattr(config, "model", ""),
        "connection_ref": connection_ref,
        "binding": getattr(config, "binding", ""),
        "allowed_wire_apis": sorted(allowed),
        "api_version": getattr(config, "api_version", None),
        "endpoint_fingerprint": hashlib.sha256(endpoint.encode()).hexdigest(),
    }
    if not all(
        proof[field] for field in ("profile_id", "model_id", "provider_name", "supplier_model")
    ):
        raise ValueError("缺少真实目录绑定")
    if wire_api is not None:
        wire_api = "chat" if wire_api == "chat_completions" else wire_api
        if wire_api not in allowed:
            raise ValueError("实际wire不属于价格绑定")
        proof["wire_api"] = wire_api
    if meter_id is not None:
        proof["meter_id"] = meter_id
    return proof


def binding_for_model(profile_id: str, model_id: str) -> dict:
    from deeptutor.multi_user.model_access import admin_catalog
    from deeptutor.services.llm.metrics import _catalog_binding

    config = _catalog_binding(profile_id, model_id)
    catalog = admin_catalog()
    profile = next(
        (
            p
            for p in catalog.get("services", {}).get("llm", {}).get("profiles", [])
            if p.get("id") == profile_id
        ),
        None,
    )
    model = next((m for m in (profile or {}).get("models", []) if m.get("id") == model_id), None)
    if profile is None or model is None:
        raise ValueError("当前目录绑定不可用")
    reference = (
        model.get("provider_ref")
        or profile.get("provider_ref")
        or (
            {"connection_id": profile["connection_id"]}
            if profile.get("connection_id")
            else {"service": "llm", "profile_id": profile_id}
        )
    )
    reference = {
        key: reference[key]
        for key in ("connection_id", "service", "profile_id")
        if key in reference
    }
    return binding_proof(
        config, connection_ref=json.dumps(reference, sort_keys=True, separators=(",", ":"))
    )


def assert_binding(
    proof: dict, config: Any, *, wire_api: str | None = None, body_model: str | None = None
) -> None:
    if not isinstance(proof, dict):
        raise ValueError("缺少冻结价格绑定")
    current = binding_for_model(proof.get("profile_id", ""), proof.get("model_id", ""))
    base = {key: value for key, value in proof.items() if key not in {"wire_api", "meter_id"}}
    if base != current:
        raise ValueError("目录计价绑定已变化，请建立新价格版本")
    actual = binding_proof(config, connection_ref=current["connection_ref"])
    if actual != current or body_model is not None and body_model != current["supplier_model"]:
        raise ValueError("实际请求与冻结价格绑定不符")
    wire_api = "chat" if wire_api == "chat_completions" else wire_api
    if wire_api is not None and (
        wire_api not in current["allowed_wire_apis"] or proof.get("wire_api", wire_api) != wire_api
    ):
        raise ValueError("实际wire与冻结计量语义不符")


def bind_document(normalized: dict) -> tuple[dict, list[dict]]:
    proofs, blockers = {}, []
    for index, entry in enumerate(normalized["entries"]):
        try:
            if any(
                not isinstance(entry.get(key), str) or not entry[key].strip()
                for key in ("profile_id", "model_id", "provider_name", "supplier_model")
            ):
                raise ValueError("缺少完整绑定身份")
            proof = binding_for_model(entry.get("profile_id", ""), entry.get("model_id", ""))
            if any(entry.get(key) != proof[key] for key in ("provider_name", "supplier_model")):
                raise ValueError("供应商/实际API型号与当前目录不符")
            proofs[binding_key(entry["profile_id"], entry["model_id"])] = proof
        except (ValueError, RuntimeError, KeyError, PermissionError):
            blockers.append({"path": f"entries[{index}]", "reason": "真实供应商/型号映射无法确认"})
    return proofs, blockers


def _ready_entry(entry: dict) -> list[dict]:
    document = {
        "schema_version": 1,
        "currency": "CNY",
        "unit": "1M_tokens",
        "entries": [
            {
                key: value
                for key, value in entry.items()
                if key not in {"price_version", "cost_price_version", "binding_proof"}
            }
        ],
    }
    _, blockers = normalize_document(document)
    if blockers:
        raise ValueError("价格行含未知或不可表达条件")
    pricing = entry["pricing"]
    return (
        [pricing["categories"]]
        if pricing["kind"] == "flat"
        else [row["categories"] for row in pricing["bands"]]
    )


def derive_model(entry: dict, points_per_cny: str) -> dict:
    multiplier = parse_conversion(points_per_cny)
    groups = _ready_entry(entry)
    rates, maximum = {}, {}
    for category in CATEGORIES:
        rows = [group[category] for group in groups]
        if (
            len(
                {
                    json.dumps({k: v for k, v in row.items() if k != "price_cny"}, sort_keys=True)
                    for row in rows
                }
            )
            != 1
        ):
            raise ValueError("跨时段类别合同不一致")
        maximum[category] = max(
            parse_decimal_6(row["price_cny"]) if row["status"] == "priced" else 0 for row in rows
        )
        rates[category] = maximum[category] * multiplier
    if not any(rates.values()):
        raise ValueError("全零价格不能生成当前收费模型")
    return {
        "rates": rates,
        "basis": {
            "maximum_micro_cny_per_million": maximum,
            "points_per_cny": str(multiplier),
            "categories": deepcopy(groups[0]),
            "pricing": deepcopy(entry["pricing"]),
        },
    }


def cash_quote(
    entry: dict,
    *,
    started_at: Any,
    ended_at: Any = None,
    provider_billed_at: Any = None,
    usage: dict | None = None,
) -> dict:
    """返回逐调用冻结估算；未知保持null，不默认N、不把点数当现金。"""
    quote = {
        "currency": "CNY",
        "cost_cny": None,
        "estimated": True,
        "price_cny": None,
        "categories": None,
        "reason": None,
    }
    try:
        _ready_entry(entry)
        start = _time(started_at)
        if ended_at is not None and _time(ended_at) < start:
            raise ValueError("结束时点早于开始")
        basis = entry["billing_time_basis"]
        chosen = {
            "request_start": started_at,
            "request_end": ended_at,
            "provider_billed": provider_billed_at,
        }.get(basis)
        stamp = _time(chosen)
        if stamp < _time(entry["effective_from"]) or (
            entry.get("effective_until") and stamp >= _time(entry["effective_until"])
        ):
            raise ValueError("调用时点不在价格有效范围")
        pricing = entry["pricing"]
        categories = pricing.get("categories")
        band = None
        if pricing["kind"] == "daily_bands":
            local = stamp.astimezone(ZoneInfo(pricing["timezone"]))
            minute = local.hour * 60 + local.minute
            band = next(
                row
                for row in pricing["bands"]
                if _minute(row["start"]) <= minute < _minute(row["end"], end=True)
            )
            categories = band["categories"]
        rates = {
            key: row["price_cny"] if row["status"] == "priced" else "0.000000"
            for key, row in categories.items()
        }
        version = entry.get("cost_price_version") or entry.get("price_version")
        if not isinstance(version, str) or not version:
            raise ValueError("缺少已保存价格版本")
        quote.update(
            {
                "price_cny": {
                    "currency": "CNY",
                    "provider": entry["provider_name"],
                    "model": entry["supplier_model"],
                    "version": version,
                    "rates_per_million": rates,
                },
                "categories": deepcopy(categories),
                "billing_at": stamp.isoformat(),
                "billing_time_basis": basis,
                "band": deepcopy(band),
            }
        )
        if usage is not None:
            if set(usage) != set(CATEGORIES) or any(
                type(n) is not int or n < 0 for n in usage.values()
            ):
                raise ValueError("现金估算需要五类互斥整数用量")
            if any(usage[key] and categories[key]["status"] != "priced" for key in CATEGORIES):
                raise ValueError("非独立收费类别必须在互斥用量中为0")
            numerator = sum(usage[key] * parse_decimal_6(rates[key]) for key in CATEGORIES)
            whole, fraction = divmod(numerator, POINT_SCALE * POINT_SCALE)
            quote["cost_cny"] = f"{whole}.{fraction:012d}".rstrip("0").rstrip(".")
    except (ValueError, KeyError, TypeError, StopIteration):
        quote.update(
            {"cost_cny": None, "price_cny": None, "reason": "价格/计费时点/互斥用量依据未知"}
        )
    return quote
