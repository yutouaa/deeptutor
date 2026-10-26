from copy import deepcopy
import json
from uuid import uuid4

import pytest

from deeptutor.services.plans.store import PlanStore


def install_price_catalog(monkeypatch, configs=None, *, referenced=True):
    """仅替换目录事实；原价格派生、绑定校验和严格meter均真实执行。"""
    from deeptutor.multi_user import model_access
    from deeptutor.services.llm import metrics
    from deeptutor.services.llm.config import LLMConfig
    from deeptutor.services.plans.access import PlanAccessError

    if configs is None:
        configs = {
            name: LLMConfig(
                profile_id=profile,
                model_id=model,
                model="gpt-4o-mini-2024-07-18",
                api_key="offline-fixture-key",
                provider_name="openai",
                binding="openai",
                base_url="https://api.openai.com/v1",
            )
            for name, profile, model in (("default", "p", "m"), ("recovery", "fixture", "fixture"))
        }
    profiles = {}
    connections = []
    for config in configs.values():
        if config.profile_id not in profiles:
            connection = f"offline-connection-{config.profile_id}"
            profiles[config.profile_id] = {
                "id": config.profile_id,
                "binding": config.binding,
                "base_url": config.base_url,
                "models": [],
            }
            if referenced:
                profiles[config.profile_id]["provider_ref"] = {"connection_id": connection}
            connections.append(
                {"id": connection, "binding": config.binding, "base_url": config.base_url}
            )
        profiles[config.profile_id]["models"].append({"id": config.model_id, "model": config.model})
    catalog = {
        "services": {"llm": {"profiles": list(profiles.values())}},
        "connections": connections,
    }

    def binding(profile_id, model_id):
        config = next(
            (c for c in configs.values() if (c.profile_id, c.model_id) == (profile_id, model_id)),
            None,
        )
        if config is None:
            raise PlanAccessError("unmetered_path", "离线fixture目录无此绑定")
        return config

    monkeypatch.setattr(metrics, "_catalog_binding", binding)
    monkeypatch.setattr(model_access, "admin_catalog", lambda: catalog)
    return configs, catalog


def meter_usage(**counts):
    return {
        **dict.fromkeys(("input", "output", "cache_read", "cache_write", "reasoning"), 0),
        **counts,
    }


def make_priced_payload(store, actor, payload, *, points_per_cny="1", save_as="ready"):
    """把旧测试金额意图经真实保存/预览转换为正式TemplateSave提交快照。"""
    from deeptutor.services.llm.metrics import _catalog_binding

    if payload.get("kind") == "addon" or payload.get("pricing_ref"):
        return deepcopy(payload)
    original = deepcopy(payload)
    cache = getattr(store, "_offline_fixture_submissions", {})
    key = (actor, json.dumps(original, sort_keys=True), points_per_cny, save_as)
    if key in cache:
        return deepcopy(cache[key])
    entries = []
    for model in payload.get("models", []):
        config = _catalog_binding(model["profile_id"], model["model_id"])
        rates = {**dict.fromkeys(meter_usage(), "0"), **model.get("rates", {})}
        categories = {
            category: {"status": "priced", "price_cny": value} for category, value in rates.items()
        }
        if rates["reasoning"] == "0":
            categories["reasoning"] = {
                "status": "included",
                "included_in": "output",
                "contract_evidence": "离线fixture推理已含于输出",
            }
        if config.provider_name != "anthropic" and rates["cache_write"] == "0":
            categories["cache_write"] = {
                "status": "not_applicable",
                "contract_evidence": "离线fixture协议不收独立缓存写入费",
            }
        entries.append(
            {
                "provider_name": config.provider_name,
                "profile_id": model["profile_id"],
                "model_id": model["model_id"],
                "supplier_model": config.model,
                "source_url": "https://offline-fixture.invalid/native-cny",
                "checked_at": "1970-01-01T00:00:00Z",
                "effective_from": "1970-01-01T00:00:00Z",
                "effective_until": None,
                "billing_time_basis": "request_start",
                "billing_time_basis_source": "仅隔离fixture的明确合同",
                "pricing": {"kind": "flat", "categories": categories},
            }
        )
    state = store.pricing_state()
    request = {
        "base_price_version": state["latest_price_version"],
        "expected_revision": state["price_revision"],
        "document": json.dumps(
            {"schema_version": 1, "currency": "CNY", "unit": "1M_tokens", "entries": entries}
        ),
    }
    preview = store.pricing_preview(request)
    assert not preview["blockers"], preview["blockers"]
    price = store.save_price_version(
        actor,
        {
            **request,
            "operation_id": f"fixture-price-{uuid4().hex}",
            "preview_digest": preview["preview_digest"],
            "save_as": save_as,
        },
    )
    conversion = store.save_conversion(
        actor,
        {
            "operation_id": f"fixture-conversion-{uuid4().hex}",
            "base_conversion_version": state["current_conversion_version"],
            "expected_revision": state["conversion_revision"],
            "points_per_cny": points_per_cny,
        },
    )
    reference = {
        "price_version": price["version"],
        "conversion_version": conversion["version"],
        "expected_price_revision": price["revision"],
        "expected_conversion_revision": conversion["revision"],
    }
    identities = [
        {key: model[key] for key in ("profile_id", "model_id")}
        for model in payload.get("models", [])
    ]
    rates = store.rates_preview({**reference, "models": identities})
    assert not rates["blockers"], rates["blockers"]
    converted = {
        **deepcopy(payload),
        "models": identities,
        "pricing_ref": {**reference, "rate_preview_digest": rates["rate_preview_digest"]},
    }
    cache[key] = deepcopy(converted)
    store._offline_fixture_submissions = cache
    return converted


@pytest.fixture(autouse=True)
def offline_price_catalog(monkeypatch):
    return install_price_catalog(monkeypatch)


@pytest.fixture
def clock():
    return [1_800_000_000.0]


@pytest.fixture
def plan_store(tmp_path, clock):
    return PlanStore(tmp_path / "system" / "plans.sqlite3", clock=lambda: clock[0])


@pytest.fixture
def template(plan_store):
    def make(
        *,
        operation="save",
        kind="plan",
        level=1,
        total="0.000100",
        weekly="0.000008",
        grant="0.000004",
        duration=15,
        **extra,
    ):
        payload = {
            "operation_id": operation,
            "kind": kind,
            "name": operation,
            "enabled": True,
            "level": level if kind == "plan" else None,
            "total_points": total if kind == "plan" else None,
            "weekly_points": weekly if kind == "plan" else None,
            "duration_days": duration if kind == "plan" else None,
            "grant_points": grant if kind == "addon" else None,
            "models": [
                {
                    "profile_id": "p",
                    "model_id": "m",
                    "meter_id": "openai_text_v1",
                    "rates": {"input": "1", "output": "1"},
                }
            ]
            if kind == "plan"
            else [],
            "price": None,
            "currency": "CNY",
            **extra,
        }
        return plan_store.save_template("admin", make_priced_payload(plan_store, "admin", payload))

    return make


@pytest.fixture
def opened(plan_store, template):
    plan = template()
    request = {
        "operation_id": "open",
        "action": "activate",
        "account_id": "student",
        "template_id": plan["template_id"],
        "version": plan["version"],
        "source_note": "offline fixture approval",
        "period_id": None,
        "expected_revision": None,
    }
    plan_store.apply_action("admin", request)
    return plan


@pytest.fixture
def addon(plan_store, template, opened):
    package = template(operation="package", kind="addon")
    snapshot = plan_store.snapshot("student")
    request = {
        "operation_id": "add",
        "action": "addon",
        "account_id": "student",
        "template_id": package["template_id"],
        "version": package["version"],
        "source_note": "offline fixture purchase",
        "period_id": snapshot["period_id"],
        "expected_revision": snapshot["entitlement_revision"],
    }
    plan_store.apply_action("admin", request)
    return package
