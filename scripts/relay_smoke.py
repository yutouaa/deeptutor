"""全链路实测：目录绑定 → 价目 → 套餐 → 学生预占 → 真实 provider 调用中转站 → 账本结算。

只有“模型目录”用内存替身（指向真实中转站）；价目、换算、计量器选择、账本、provider 都是真实代码。
用法（在仓库根目录）：RELAY_BASE=https://中转站/v1 RELAY_KEY=sk-... python scripts/relay_smoke.py <临时目录> [模型名过滤子串 ...]
每个模型发两次小请求（非流式、流式），输出是否结算、扣了多少、不结算的原因；用来判断一家中转站上哪些模型能卖。
再加环境变量 RELAY_IMAGES=1，每个模型多发一次带 1×1 小图的请求（学生拍照传题走的就是这条路）：
看中转站对图片请求是否照常回传用量、能否结算；不认图的模型会在“图片”一行显示 provider_error，这些模型不要给学生套餐用。
"""

import asyncio
import json
import os
from pathlib import Path
import sqlite3
import sys
from uuid import uuid4

sys.path.insert(0, os.getcwd())
WORK = Path(sys.argv[1])
os.environ["DEEPTUTOR_HOME"] = str(WORK / "home")

import httpx  # noqa: E402

from deeptutor.services.llm import metrics, routing  # noqa: E402
from deeptutor.services.llm.config import LLMConfig  # noqa: E402
from deeptutor.services.llm.provider_core import openai_compat_provider as module  # noqa: E402
from deeptutor.services.plans import store as store_module  # noqa: E402
from deeptutor.services.plans.access import (  # noqa: E402
    BillingIdentity,
    PlanAccessError,
    billing_scope,
)
from deeptutor.services.plans.store import PlanStore  # noqa: E402
from deeptutor.services.provider_registry import find_by_name  # noqa: E402
from tests.services.plans.conftest import install_price_catalog, make_priced_payload  # noqa: E402

BASE = os.environ["RELAY_BASE"]
KEY = os.environ["RELAY_KEY"]
FILTERS = sys.argv[2:]
LONG = "你是数学助教。" + "请严格按照教学大纲逐步讲解。" * 400
# 1×1 红点 PNG：只用来验证“带图的请求也能被计量、结算”，不看模型答得对不对。
IMAGE_PROBE = [
    {
        "role": "user",
        "content": [
            {"type": "text", "text": "这张图是什么颜色？一句话回答。"},
            {
                "type": "image_url",
                "image_url": {
                    "url": "data:image/png;base64,"
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
                },
            },
        ],
    }
]
WEATHER = {
    "type": "function",
    "function": {
        "name": "get_weather",
        "description": "查询城市天气",
        "parameters": {
            "type": "object",
            "properties": {"city": {"type": "string"}},
            "required": ["city"],
        },
    },
}


if True:  # 不结算时打印原始用量和原因
    _real_relay_usage = metrics._relay_usage

    def _debug_relay_usage(usage):
        try:
            return _real_relay_usage(usage)
        except Exception as exc:
            dump = usage.model_dump() if hasattr(usage, "model_dump") else usage
            print(f"  !! 不结算: {exc} usage={json.dumps(dump, ensure_ascii=False)}", flush=True)
            raise

    metrics._relay_usage = _debug_relay_usage


class Patch:
    @staticmethod
    def setattr(target, name, value) -> None:
        setattr(target, name, value)


def cfg(profile: str, model: str, binding: str, **extra) -> LLMConfig:
    values = {
        "model": model,
        "api_key": KEY,
        "base_url": BASE,
        "binding": binding,
        "provider_name": binding,
        "profile_id": profile,
        "model_id": model,
        "reasoning_effort": "none",
        "context_window": 128000,
        **extra,
    }
    return LLMConfig(**values)


def provider_for(config: LLMConfig):
    provider = module.OpenAICompatProvider(
        api_key=config.api_key,
        api_base=config.base_url,
        default_model=config.model,
        spec=find_by_name(config.binding),
        provider_name=config.binding,
        wire_api="chat_completions",
        configure_env=False,
    )
    provider._billing_config = config
    return provider


async def call(store, config, label, *, stream=False, effort="none", messages=None, **kwargs):
    identity = BillingIdentity("student", uuid4().hex, uuid4().hex, "relay_smoke")
    provider = provider_for(config)
    messages = messages or [{"role": "user", "content": "用一句话解释什么是导数。"}]
    outcome, detail = "ok", ""
    try:
        with billing_scope(identity):
            run = (provider.chat_stream if stream else provider.chat)(
                messages=messages, max_tokens=64, reasoning_effort=effort, **kwargs
            )
            result = await asyncio.wait_for(run, 120)
        if result.finish_reason == "error":
            outcome, detail = "provider_error", (result.content or "")[:90]
        else:
            detail = f"tools={len(result.tool_calls)}" if result.tool_calls else ""
    except PlanAccessError as exc:
        outcome, detail = f"拒绝:{exc.code}", str(exc)[:70]
    except BaseException as exc:  # noqa: BLE001 冒烟：任何结果都要落到表里
        outcome, detail = type(exc).__name__, str(exc)[:70]
    settlement = store.settlement(identity.operation_id, "student")
    with sqlite3.connect(WORK / "plans.sqlite3") as db:
        attempts = [
            json.loads(row[0])
            for row in db.execute(
                "SELECT body FROM attempts WHERE operation_id=?", (identity.operation_id,)
            )
        ]
    states = [
        f"{a['rate']['profile_id']}:{a['status']}"
        + (f"({a.get('pending_reason')})" if a.get("pending_reason") else "")
        for a in attempts
    ]
    usage = next((a.get("usage") for a in attempts if a.get("usage")), None)
    used = (
        f"in={usage['input']} cache={usage['cache_read']} out={usage['output']}" if usage else "-"
    )
    print(
        f"{config.binding:8} {config.model:38} {label:10} {outcome:22} {states} "
        f"扣={settlement['consumed_units']} 占={settlement['held_units']} {used} {detail}",
        flush=True,
    )
    return outcome, states


async def main() -> None:
    listed = httpx.get(
        f"{BASE}/models", headers={"Authorization": f"Bearer {KEY}"}, timeout=60
    ).json()
    models = sorted(str(m["id"]) for m in listed["data"] if "image" not in str(m["id"]))
    if FILTERS:
        models = [m for m in models if any(f in m for f in FILTERS)]
    configs = {f"custom:{m}": cfg("gw-custom", m, "custom") for m in models}
    configs |= {
        f"deepseek:{m}": cfg("gw-deepseek", m, "deepseek")
        for m in models
        if "deepseek" in m.lower() and "claude" not in m
    }
    # 负向用例各用一个独立绑定，互不影响。
    configs["small"] = cfg("gw-small", "deepseek-v4-flash", "custom", context_window=2000)
    configs["badkey"] = cfg("gw-badkey", "deepseek-v4-flash", "custom", api_key="sk-invalid")

    # 路由用例：这个绑定指向网关上已下线的模型，靠 route_group 和 deepseek-v4-flash 成组。
    configs["offline"] = cfg("gw-offline", "gpt-5.4", "custom")
    _, catalog = install_price_catalog(Patch, configs)
    for profile in catalog["services"]["llm"]["profiles"]:
        if profile["id"] == "gw-offline":
            profile["models"][0]["route_group"] = "deepseek-v4-flash"
    store = PlanStore(WORK / "plans.sqlite3")
    store_module.get_plan_store = lambda: store
    import deeptutor.multi_user.identity as identity_module

    identity_module.get_user_by_id = lambda account: (
        None,
        {"id": account, "role": "admin" if account == "admin" else "user", "disabled": False},
    )
    rates = {"input": "2", "output": "8", "cache_read": "0.04", "cache_write": "0"}
    payload = {
        "operation_id": "template",
        "kind": "plan",
        "enabled": True,
        "name": "中转站实测",
        "level": 1,
        "duration_days": 14,
        "total_points": "500",
        "weekly_points": "500",
        "models": [
            {"profile_id": c.profile_id, "model_id": c.model_id, "rates": rates}
            for c in configs.values()
        ],
    }
    template = store.save_template("admin", make_priced_payload(store, "admin", payload))
    store.apply_action(
        "admin",
        {
            "operation_id": "activate",
            "action": "activate",
            "account_id": "student",
            "template_id": template["template_id"],
            "version": template["version"],
            "period_id": None,
            "expected_revision": None,
            "source_note": "中转站实测",
        },
    )
    sample = store.model_rate("student", "gw-custom", models[0])
    print(f"模型数={len(models)} 计量器示例={sample['meter_id']} 费率={sample['rates']}\n")

    gate = asyncio.Semaphore(6)

    async def per_model(config: LLMConfig) -> None:
        async with gate:
            await call(store, config, "非流式")
            await call(store, config, "流式", stream=True)
            if os.environ.get("RELAY_IMAGES"):
                await call(store, config, "图片", messages=IMAGE_PROBE)

    await asyncio.gather(
        *(per_model(c) for name, c in configs.items() if name not in {"small", "badkey", "offline"})
    )

    print("\n── 专项（deepseek-v4-flash，custom 绑定）")
    main_cfg = configs.get("custom:deepseek-v4-flash")
    if main_cfg is not None:
        leader = next(p for p in catalog["services"]["llm"]["profiles"] if p["id"] == "gw-custom")
        entry = next(m for m in leader["models"] if m["model"] == "deepseek-v4-flash")
        # 专项要看每个绑定自己的表现：先关掉会话固定，否则会一直先试上次答上的那一家。
        entry["route_sticky"] = "off"
        routing.reset_routing_state()
        ask = [{"role": "user", "content": "北京今天天气怎么样？请调用工具查询。"}]
        await call(store, main_cfg, "工具调用", messages=ask, tools=[WEATHER], tool_choice="auto")
        await call(
            store,
            main_cfg,
            "工具+流式",
            stream=True,
            messages=ask,
            tools=[WEATHER],
            tool_choice="auto",
        )
        long = [{"role": "system", "content": LONG}, {"role": "user", "content": "1+1=？只答数字"}]
        await call(store, main_cfg, "长提示1", messages=long)
        await call(store, main_cfg, "长提示2", messages=long)
        await call(store, main_cfg, "开思考", effort="high")
        await call(store, configs["badkey"], "错密钥→换家")
        await call(store, configs["badkey"], "错密钥→流式", stream=True)
        await call(store, configs["offline"], "已下线→换家")
        await call(store, configs["small"], "超窗口", messages=long)
        await call(store, configs["small"], "停用后→换家")
        await call(store, main_cfg, "别的绑定仍可用")

        print("\n── 路由策略（deepseek-v4-flash 组；策略读组里排在最前的 gw-custom）")

        async def strategy(label: str, times: int, **fields: str) -> None:
            entry.update(fields)
            routing.reset_routing_state()
            for index in range(times):
                await call(store, main_cfg, f"{label}{index + 1}")

        await strategy("轮换", 3, route_mode="rotate", route_sticky="off")
        await strategy("轮换+固定", 2, route_mode="rotate", route_sticky="cache")
        await strategy("速度优先", 4, route_mode="fast", route_sticky="off")
        speeds = {k[0]: round(v.seconds, 2) for k, v in routing._STATE.speed.items() if v.samples}
        print("  平均耗时(秒):", speeds)
        await strategy("额度优先", 1, route_mode="usage", route_sticky="off")
        await asyncio.gather(*routing._STATE.tasks)
        print("  剩余比例:", {k[0]: v[0] for k, v in routing._STATE.balance.items()})
        await call(store, main_cfg, "额度优先2")
    print(
        "\n学生账户快照:",
        {k: v for k, v in store.snapshot("student").items() if "unit" in k or k == "status"},
    )


asyncio.run(main())
