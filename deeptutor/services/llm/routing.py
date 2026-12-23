"""同一模型多家供应商的自动路由：成组、排序、冷却与熔断、会话固定。

移植自 CodexPlusPlus（https://github.com/BigPizzaV3/CodexPlusPlus，AGPL-3.0）的网关：
`gateway/route.rs`（成员排序、轮换与权重、会话固定）、`gateway/speed.rs`（速度统计）、
`gateway/key_pool.rs`（失败分类、冷却与熔断）、`newapi.rs` 与 `sub2api.rs`（余额查询）。
本文件因此受 AGPL-3.0 约束，而仓库其余部分是 Apache-2.0：
正式对外商用前，要么按 AGPL 向用户开放源码，要么重写本文件。

与原实现不同的地方只有计费边界：每次物理调用仍然各自预占、各自按那一家的价格结算。
只对学生的中转站计量对话生效，路由组取自学生当前套餐；组的策略和会话固定方式
读套餐里排在最前的那个成员（模型目录条目上的 `route_mode`、`route_sticky`），权重读各成员的 `route_weight`。

shortcut: 健康、速度、轮换进度、会话固定都只存在本进程里，多 worker 各自统计；要一致时放进 runtime/coordination。
shortcut: 会话标识用的是付费账号（计费身份里没有会话 id），一个学生的所有对话固定在同一家。
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
from collections.abc import Iterator
from dataclasses import dataclass, field
import math
import threading
import time
from typing import Any
import weakref

# 连续 3 次服务端错误熔断 60 秒；限流从 5 秒起指数退避，最长 10 分钟。
BREAKER_THRESHOLD = 3
BREAKER_SECONDS = 60.0
RATE_LIMIT_BASE_SECONDS = 5.0
RATE_LIMIT_MAX_SECONDS = 600.0
QUOTA_SECONDS = 3600.0
AUTH_SECONDS = 600.0
# 接了请求却迟迟不出第一个字：后面还有能用的下一家时，最多等这么久就换。
# 平时就慢的那家放宽到它平均首字耗时的两倍，免得每次都被掐掉；上限要小于外层的空闲时限（默认 90 秒）。
FIRST_OUTPUT_SECONDS = 20.0
FIRST_OUTPUT_MAX_SECONDS = 60.0
MODES = ("in_order", "rotate", "weighted", "usage", "fast", "manual")
# 会话固定：缓存有效期内（10 分钟）或整个会话（24 小时）先试上次回答的成员；"off" 不固定。
STICKY_SECONDS = {"cache": 600.0, "session": 86400.0}
# 由后面的成员顶替回答时只临时固定这么久，从第一次顶替算起，到期回去试前面的成员。
FALLBACK_STICKY_SECONDS = 600.0
STICKY_LIMIT = 2048
STICKY_TRIM_TO = STICKY_LIMIT * 3 // 4
SPEED_ALPHA = 0.3  # 新样本的权重
SPEED_FAILURE_PENALTY = 60.0  # 每次连续失败在“速度优先”排序里折算的秒数
BALANCE_REFRESH_SECONDS = 300.0
CLIENT_CACHE_SIZE = 32
_QUOTA_HINTS = (
    "insufficient_quota",
    "insufficient balance",
    "insufficient_balance",
    "quota exceeded",
    "quota_exceeded",
    "exceeded your current quota",
    "credit balance is too low",
    "余额不足",
    "额度不足",
)
# 400 里只有这些说明“这一家没有这个模型或线路”（网关下架、无渠道、new-api 价格/倍率未配置），换一家可能就行；
# 其余 400 是请求本身有问题，换谁都一样。实测：aiproxy 对已下架模型回
# “不支持的模型或者已下架模型，请切换模型，当前模型线路: …”。
_ROUTE_MISSING_HINTS = (
    "不支持的模型",
    "已下架",
    "无可用渠道",
    "未配置",
    "model_not_found",
    "model not found",
    "does not exist",
    "not supported",
    "no available channel",
    "price",
    "ratio",
)
# 这些准入拒绝只说明“这一家现在不能卖”，换一家可能就行；额度不足、账号停用等换谁都一样。
_SKIPPABLE_PLAN_CODES = {"meter_disabled", "binding_changed", "unmetered_path"}

Key = tuple[str, str]


class FirstOutputTimeout(TimeoutError):
    """这一家接了请求，但在时限内没有出第一个字。"""


@dataclass
class _Health:
    unavailable_until: float = 0.0
    reason: str = ""  # 最近一次让它暂停的失败类别，只给运营后台看
    server_errors: int = 0
    rate_limits: int = 0
    stalls: int = 0  # 连续几轮卡住不出字；同一时刻卡住的一批只算一轮


@dataclass
class _Speed:
    seconds: float = 0.0  # 成功请求耗时的指数平均，samples 为 0 时无意义
    samples: int = 0
    failures: int = 0  # 上次成功以来连续失败了几次
    first_output: float = 0.0  # 流式请求等第一个字的指数平均，0 表示还没测过


@dataclass
class _Route:
    group: str
    conversation: str
    sticky_ttl: float | None
    preferred: Key | None  # 按顺序的组：会话固定挪动之前本来该先试的成员
    hold_on_switch: bool  # 额度优先的组：换了成员就临时固定住
    first: Key | None = None  # 实际第一个发出去的成员


@dataclass
class Candidate:
    key: Key
    config: Any
    create: Any
    endpoint: str
    body: dict
    route: _Route | None = None
    first_output_limit: float | None = None  # 等第一个字最多等几秒；None 不设限


@dataclass
class _State:
    lock: threading.Lock = field(default_factory=threading.Lock)
    health: dict[Key, _Health] = field(default_factory=dict)
    # (事件循环 id, 地址, 密钥, 请求头) → (循环的弱引用, 客户端)。
    # SDK 的连接池绑定在创建它的循环上，不能跨循环复用。
    clients: OrderedDict = field(default_factory=OrderedDict)
    counters: dict[str, int] = field(default_factory=dict)
    # (组, 会话) → (成员, 记下的时间, 这条的有效期, 是否临时顶替)
    sticky: dict[tuple[str, str], tuple[Key, float, float, bool]] = field(default_factory=dict)
    speed: dict[Key, _Speed] = field(default_factory=dict)
    # 成员 → (剩余比例 0–1 或 None, 上次查询的时间)
    balance: dict[Key, tuple[float | None, float]] = field(default_factory=dict)
    tasks: set[Any] = field(default_factory=set)


_STATE = _State()
_clock = time.monotonic


def reset_routing_state() -> None:
    with _STATE.lock:
        for table in (
            _STATE.health,
            _STATE.clients,
            _STATE.counters,
            _STATE.sticky,
            _STATE.speed,
            _STATE.balance,
        ):
            table.clear()


def status_snapshot() -> list[dict]:
    """运营后台只读：各成员的余额比例、暂停剩余秒数与原因、平均耗时。重启后清空，仅单进程准确。"""
    now = _clock()
    with _STATE.lock:
        keys = set(_STATE.health) | set(_STATE.speed) | set(_STATE.balance)
        rows = []
        for key in sorted(keys):
            health = _STATE.health.get(key) or _Health()
            speed = _STATE.speed.get(key) or _Speed()
            left, checked = _STATE.balance.get(key, (None, None))
            paused = max(health.unavailable_until - now, 0.0)
            rows.append(
                {
                    "profile_id": key[0],
                    "model_id": key[1],
                    "balance_ratio": left,
                    "balance_age_seconds": None if checked is None else max(now - checked, 0.0),
                    "unavailable_seconds": paused,
                    "unavailable_reason": health.reason if paused else None,
                    "server_errors": health.server_errors,
                    "rate_limits": health.rate_limits,
                    "average_seconds": speed.seconds if speed.samples else None,
                    "samples": speed.samples,
                    "consecutive_failures": speed.failures,
                }
            )
    return rows


def is_available(key: Key) -> bool:
    with _STATE.lock:
        entry = _STATE.health.get(key)
        return entry is None or entry.unavailable_until <= _clock()


def classify_failure(exc: BaseException) -> str | None:
    """失败类别；None 表示不该换下一家（取消、请求本身的问题、额度不足等）。"""
    import httpx
    import openai

    from deeptutor.services.plans.access import PlanAccessError

    if isinstance(exc, PlanAccessError):
        return "skipped" if exc.code in _SKIPPABLE_PLAN_CODES else None
    if isinstance(exc, FirstOutputTimeout):
        return "stalled"
    status = getattr(exc, "status_code", None)
    if not isinstance(status, int):
        # 没有状态码的 openai.APIError 是流里夹带的错误帧，httpx 的是读流时断线：
        # 能走到这里就说明第一个字还没出来，换一家重发不会重复输出。
        unanswered = (openai.APIError, httpx.TransportError, TimeoutError, ConnectionError)
        return "server" if isinstance(exc, unanswered) else None
    text = str(exc).lower()
    if status == 402 or (status in {403, 429} and any(hint in text for hint in _QUOTA_HINTS)):
        return "quota"
    if status == 429:
        return "rate_limited"
    if status == 401 or (status == 403 and "api key" in text.replace("_", " ")):
        return "auth"
    if status == 400:
        return "failover" if any(hint in text for hint in _ROUTE_MISSING_HINTS) else None
    if status in {413, 422}:
        return None  # 请求太大或格式不对，换谁都一样
    if status == 408 or status >= 500:
        return "server"
    # 其余 4xx（404 等）换下一家但不冷却。
    return "failover"


def _retry_after(exc: BaseException) -> float | None:
    headers = getattr(getattr(exc, "response", None), "headers", None)
    try:
        value = float(headers.get("retry-after")) if headers else None
    except (TypeError, ValueError):
        return None
    return value if value and value > 0 else None


def record_failure(key: Key, kind: str, exc: BaseException | None = None) -> None:
    now = _clock()
    with _STATE.lock:
        if kind != "skipped":  # 没发出去的不算“试过了”
            _STATE.speed.setdefault(key, _Speed()).failures += 1
        entry = _STATE.health.setdefault(key, _Health())
        if kind == "rate_limited":
            entry.rate_limits += 1
            backoff = RATE_LIMIT_BASE_SECONDS * 2 ** min(entry.rate_limits - 1, 10)
            wait = (_retry_after(exc) if exc else None) or min(backoff, RATE_LIMIT_MAX_SECONDS)
            entry.unavailable_until = now + wait
            entry.reason = kind
        elif kind == "quota":
            entry.unavailable_until = now + QUOTA_SECONDS
            entry.reason = kind
            _STATE.balance[key] = (0.0, now)
        elif kind == "auth":
            entry.unavailable_until = now + AUTH_SECONDS
            entry.reason = kind
        elif kind == "server":
            entry.server_errors += 1
            if entry.server_errors >= BREAKER_THRESHOLD:
                entry.server_errors = 0
                entry.unavailable_until = now + BREAKER_SECONDS
                entry.reason = "breaker"
        elif kind == "stalled":
            # 卡一次就让一个学生白等了一个时限，不攒够三次才停；一直卡就越停越久。
            if entry.unavailable_until <= now or not entry.stalls:
                entry.stalls += 1
            wait = min(BREAKER_SECONDS * 2 ** min(entry.stalls - 1, 10), RATE_LIMIT_MAX_SECONDS)
            if now + wait > entry.unavailable_until:
                entry.unavailable_until = now + wait
                entry.reason = kind


def _average(old: float, new: float) -> float:
    return old * (1 - SPEED_ALPHA) + new * SPEED_ALPHA


def record_success(
    candidate: Candidate, elapsed: float | None = None, *, first_output: bool = False
) -> None:
    """这一家答上了：清掉失败记录，记下耗时，并让这个会话下次先试它。

    ``first_output``：``elapsed`` 是流式请求等到第一个字的时间，另记一份用来定它的首字时限。
    """
    now = _clock()
    with _STATE.lock:
        _STATE.health.pop(candidate.key, None)
        speed = _STATE.speed.setdefault(candidate.key, _Speed())
        if elapsed is not None:
            speed.seconds = _average(speed.seconds, elapsed) if speed.samples else elapsed
            speed.samples += 1
            if first_output:
                measured = speed.first_output
                speed.first_output = _average(measured, elapsed) if measured else elapsed
        speed.failures = 0
        route = candidate.route
        if route is None or route.sticky_ttl is None:
            return
        slot = (route.group, route.conversation)
        if len(_STATE.sticky) >= STICKY_LIMIT and slot not in _STATE.sticky:
            _trim_sticky(now)
        old = _STATE.sticky.get(slot)
        # 顶替期内同一个成员接着回答：仍按顶替算，保留第一次顶替的时间，到期才回去试前面的成员。
        holding = bool(old and old[3] and old[0] == candidate.key and now - old[1] < old[2])
        if route.preferred is not None:
            fallback = candidate.key != route.preferred
        elif route.hold_on_switch:
            fallback = candidate.key != route.first or holding
        else:
            fallback = False
        ttl = min(route.sticky_ttl, FALLBACK_STICKY_SECONDS) if fallback else route.sticky_ttl
        at = old[1] if fallback and holding and old else now
        _STATE.sticky[slot] = (candidate.key, at, ttl, fallback)


def _trim_sticky(now: float) -> None:
    """表满了：先清过期的；还多就从最久没用的开始淘汰到上限的 3/4。调用方已持锁。"""
    table = _STATE.sticky
    for slot in [slot for slot, (_, at, ttl, _) in table.items() if now - at >= ttl]:
        del table[slot]
    if len(table) < STICKY_TRIM_TO:
        return
    cutoff = sorted(at for _, at, _, _ in table.values())[len(table) - STICKY_TRIM_TO]
    for slot in [slot for slot, (_, at, _, _) in table.items() if at <= cutoff]:
        del table[slot]


def _recall(group: str, conversation: str, sticky_ttl: float | None) -> Key | None:
    if sticky_ttl is None:
        return None
    with _STATE.lock:
        entry = _STATE.sticky.get((group, conversation))
    if entry is None or _clock() - entry[1] >= min(sticky_ttl, entry[2]):
        return None
    return entry[0]


def _model_entry(catalog: dict, profile_id: str, model_id: str) -> dict:
    for profile in catalog.get("services", {}).get("llm", {}).get("profiles", []):
        if profile.get("id") != profile_id:
            continue
        for model in profile.get("models", []):
            if model.get("id") == model_id:
                return model
    return {}


def route_key(catalog: dict, profile_id: str, model_id: str) -> str:
    """路由组名：模型上填了 route_group 就用它，否则同名模型自动成组。"""
    model = _model_entry(catalog, profile_id, model_id)
    return str(model.get("route_group") or model.get("model") or "").strip().lower()


def _weight(model: dict) -> int:
    try:
        return max(int(model.get("route_weight") or 1), 1)
    except (TypeError, ValueError):
        return 1


def _rotated(members: list[Key], weights: list[int], group: str) -> list[Key]:
    """轮换与按权重：每个请求推进一格，决定从哪个成员开始；其余成员按原顺序接在后面。"""
    with _STATE.lock:
        slot = _STATE.counters.get(group, 0)
        _STATE.counters[group] = slot + 1
    slot %= sum(weights)
    start = 0
    for index, weight in enumerate(weights):
        if slot < weight:
            start = index
            break
        slot -= weight
    return members[start:] + members[:start]


def _balance_rank(key: Key) -> tuple[int, float]:
    """额度优先：有余量的按剩余比例从多到少，其次是没有数据的，用完的排最后。"""
    with _STATE.lock:
        left = _STATE.balance.get(key, (None, 0.0))[0]
    if left is None:
        return (1, 0.0)
    return (0, -left) if left > 0 else (2, 0.0)


def _speed_rank(key: Key) -> tuple[int, float]:
    """速度优先：没试过的先试一次，其余按平均耗时从快到慢；失败过的按连续失败次数加罚时。"""
    with _STATE.lock:
        speed = _STATE.speed.get(key)
        if speed is None:
            return (0, 0.0)
        measured = speed.seconds if speed.samples else 0.0
        return (1, measured + SPEED_FAILURE_PENALTY * speed.failures)


def _first_output_limit(key: Key) -> float:
    with _STATE.lock:
        speed = _STATE.speed.get(key) or _Speed()
        usual = speed.first_output
    return min(max(FIRST_OUTPUT_SECONDS, usual * 2), FIRST_OUTPUT_MAX_SECONDS)


def _ratio(left: Any, limit: Any) -> float | None:
    """剩余比例（0–1）。没有上限的钱包余额只分“有余量”和“用完”。"""
    if isinstance(left, bool) or not isinstance(left, (int, float)) or not math.isfinite(left):
        return None
    if isinstance(limit, (int, float)) and not isinstance(limit, bool) and limit > 0:
        return min(max(left / limit, 0.0), 1.0)
    return 1.0 if left > 0 else 0.0


def sub2api_remaining(payload: Any) -> float | None:
    """sub2api 的 `GET /v1/usage`：只有这两种 `mode` 是它独有的形状。"""
    if not isinstance(payload, dict) or payload.get("mode") not in {
        "quota_limited",
        "unrestricted",
    }:
        return None
    quota = payload.get("quota") if isinstance(payload.get("quota"), dict) else {}
    for left in (payload.get("remaining"), payload.get("balance"), quota.get("remaining")):
        ratio = _ratio(left, quota.get("limit"))
        if ratio is not None:
            return ratio
    return None


def newapi_remaining(payload: Any) -> float | None:
    """new-api 的 `GET /api/usage/token/`：Key 自己的额度；不限额度的 Key 查不到账户余额。"""
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict) or data.get("object") != "token_usage":
        return None
    if data.get("unlimited_quota"):
        return None
    return _ratio(data.get("total_available"), data.get("total_granted"))


async def fetch_relay_balance(config: Any) -> float | None:
    """用这一家自己的 Key 查它的剩余比例；不是 sub2api / new-api 或查不到时返回 None。"""
    import httpx

    keys = config.api_key if isinstance(config.api_key, list) else [config.api_key]
    root = str(config.effective_url or config.base_url or "").strip().rstrip("/")
    if not root.startswith("https://") or not keys[0]:
        return None
    root = root.removesuffix("/v1")
    headers = {"Authorization": f"Bearer {keys[0]}"}
    # 不跟随重定向：Key 只发给这一家自己的域名。
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        for path, parse in (
            ("/v1/usage", sub2api_remaining),
            ("/api/usage/token/", newapi_remaining),
        ):
            try:
                response = await client.get(root + path, headers=headers)
                left = parse(response.json()) if response.status_code == 200 else None
            except Exception:
                continue
            if left is not None:
                return left
    return None


def _refresh_balance_soon(key: Key, config: Any) -> None:
    """余额过期了就在后台查一次；这次请求先按手头的数据排，不等它。"""
    now = _clock()
    with _STATE.lock:
        left, fetched_at = _STATE.balance.get(key, (None, -BALANCE_REFRESH_SECONDS))
        if now - fetched_at < BALANCE_REFRESH_SECONDS:
            return
        _STATE.balance[key] = (left, now)

    async def refresh() -> None:
        left = await fetch_relay_balance(config)
        with _STATE.lock:
            _STATE.balance[key] = (left, _clock())

    try:
        task = asyncio.get_running_loop().create_task(refresh())
    except RuntimeError:
        return
    _STATE.tasks.add(task)
    task.add_done_callback(_STATE.tasks.discard)


def _thinking_is_off(body: dict) -> bool:
    from .metrics import _THINKING_OFF, _THINKING_OFF_BODIES

    return (
        body.get("extra_body", _THINKING_OFF) in _THINKING_OFF_BODIES
        and body.get("reasoning_effort", "none") == "none"
    )


def _client_for(config: Any) -> Any:
    from openai import AsyncOpenAI

    from deeptutor.services.provider_registry import find_by_name

    from .openai_http_client import openai_sdk_client_kwargs

    keys = config.api_key if isinstance(config.api_key, list) else [config.api_key]
    base_url = config.effective_url or config.base_url
    # 请求头也进缓存键：管理员改了请求头，下一次换家就用新的。
    loop = asyncio.get_running_loop()
    cache_key = (id(loop), base_url, str(keys[0]), repr(config.extra_headers))
    with _STATE.lock:
        owner, client = _STATE.clients.get(cache_key, (None, None))
        if owner is None or owner() is not loop:  # 没建过，或这个 id 已经被新的循环复用
            # shortcut: 组内其他成员只用第一把 Key；要轮换多 Key 时接入现有的 KeyPool。
            client = AsyncOpenAI(
                **openai_sdk_client_kwargs(
                    api_key=str(keys[0] or "no-key"),
                    base_url=base_url,
                    extra_headers=config.extra_headers,
                    spec=find_by_name(config.provider_name or config.binding),
                    sdk_max_retries=0,
                )
            )
            _STATE.clients[cache_key] = (weakref.ref(loop), client)
        # 刚放进去的、刚用过的，都先排到队尾再淘汰最老的。这个键可能早就在表里（旧循环的 id 被新循环复用），
        # 重新赋值不改它的位置：它正好是最老的一条时，先淘汰会把刚放进去的这一条自己挤掉，随后 KeyError。
        _STATE.clients.move_to_end(cache_key)
        # shortcut: 被挤出去的客户端不主动关闭，交给垃圾回收；循环很多时改成像 provider_factory 那样显式关闭。
        while len(_STATE.clients) > CLIENT_CACHE_SIZE:
            _STATE.clients.popitem(last=False)
    return client


def _candidate_for(key: Key, primary: Candidate) -> Candidate | None:
    """把同一个请求改写给组里的另一家；这一家的配置现在解析不了就当它不在组里。"""
    from deeptutor.services.provider_registry import find_by_name

    from .metrics import _catalog_binding
    from .reasoning_params import build_openai_compatible_reasoning_kwargs

    # extra_headers 里有第一家的 Authorization：绝不能带给别家，各家用自己客户端里的密钥和请求头。
    dropped = {"extra_body", "reasoning_effort", "extra_headers"}
    try:
        config = _catalog_binding(*key)
        binding = config.provider_name or config.binding
        # 每家关闭思考的写法不同，按这一家的绑定重新生成；其余参数原样带过去。
        body = {
            **{k: v for k, v in primary.body.items() if k not in dropped},
            "model": config.model,
            **build_openai_compatible_reasoning_kwargs(
                spec=find_by_name(binding),
                binding=binding,
                model=config.model,
                reasoning_effort=config.reasoning_effort,
            ),
        }
        create = _client_for(config).chat.completions.create
    except Exception:
        return None
    return Candidate(key, config, create, config.effective_url or config.base_url, body)


def _members(catalog: dict, group: str, account_id: str) -> list[Key]:
    """学生当前套餐里属于这个路由组的成员，按套餐里的顺序。"""
    from deeptutor.services.plans.store import get_plan_store

    snapshot = get_plan_store().snapshot(account_id)
    if not group or snapshot.get("status") != "active":
        return []
    keys = [(item["profile_id"], item["model_id"]) for item in snapshot["plan"]["models"]]
    return [key for key in keys if route_key(catalog, *key) == group]


def candidates(
    create: Any, *, config: Any, kind: str, endpoint: str, body: dict
) -> Iterator[Candidate]:
    """按尝试顺序给出候选。组内其他成员的配置只在轮到它时才去解析（额度优先除外）。"""
    from deeptutor.multi_user.model_access import admin_catalog
    from deeptutor.services.plans.access import current_billing_identity

    key = (getattr(config, "profile_id", "") or "", getattr(config, "model_id", "") or "")
    primary = Candidate(key, config, create, endpoint, body)
    identity = current_billing_identity()
    if (
        identity is None
        or identity.is_admin
        or kind != "chat"
        or not all(key)
        or not _thinking_is_off(body)
    ):
        yield primary
        return
    catalog = admin_catalog()
    group = route_key(catalog, *key)
    members = _members(catalog, group, identity.account_id)
    leader = _model_entry(catalog, *members[0]) if members else {}
    mode = leader.get("route_mode") if leader.get("route_mode") in MODES else "in_order"
    # 手动：只发给选中的这一家，它答不了也不换。
    if key not in members or len(members) < 2 or mode == "manual":
        yield primary
        return

    built: dict[Key, Candidate | None] = {key: primary}

    def build(member: Key) -> Candidate | None:
        if member not in built:
            built[member] = _candidate_for(member, primary)
        return built[member]

    if mode in {"rotate", "weighted"}:
        weights = [
            _weight(_model_entry(catalog, *member)) if mode == "weighted" else 1
            for member in members
        ]
        order = _rotated(members, weights, group)
    elif mode == "usage":
        for member in members:
            if (found := build(member)) is not None:
                _refresh_balance_soon(member, found.config)
        order = sorted(members, key=_balance_rank)
    elif mode == "fast":
        order = sorted(members, key=_speed_rank)
    else:  # 按顺序：调用方选中的这一家先试，其余按套餐里的顺序
        order = [key, *(member for member in members if member != key)]

    sticky_ttl = STICKY_SECONDS.get(str(leader.get("route_sticky") or "cache"))
    route = _Route(
        group=group,
        conversation=identity.account_id,
        sticky_ttl=sticky_ttl,
        preferred=order[0] if mode == "in_order" else None,
        hold_on_switch=mode == "usage",
    )
    remembered = _recall(group, route.conversation, sticky_ttl)
    if remembered in order:
        order.remove(remembered)
        order.insert(0, remembered)
    # 冷却或熔断中的排到最后：别家都不行时仍然试它，而不是直接报错。
    order.sort(key=lambda member: not is_available(member))
    for index, member in enumerate(order):
        found = build(member)
        if found is None:
            continue
        route.first = route.first or member
        found.route = route
        # 后面没有能用的了就照旧等到外层的空闲时限：掐掉它只会让学生连慢的回答也拿不到。
        if any(is_available(later) for later in order[index + 1 :]):
            found.first_output_limit = _first_output_limit(member)
        yield found
