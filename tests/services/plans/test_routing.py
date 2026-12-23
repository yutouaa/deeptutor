"""同模型多供应商自动路由：切换顺序、冷却与熔断、每次物理调用各自结算。"""

import asyncio
from types import SimpleNamespace as NS
from uuid import uuid4

import httpx
import openai
import pytest

from deeptutor.services.llm import metrics, routing
from deeptutor.services.llm.config import LLMConfig
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError, billing_scope
from deeptutor.services.plans.store import PlanStore

FLASH = "deepseek-v4-flash"


class Rejected(Exception):
    def __init__(self, status, retry_after=None, message=None):
        super().__init__(message or f"HTTP {status}")
        self.status_code = status
        self.response = NS(headers={"retry-after": retry_after} if retry_after else {})


def _config(profile, model=FLASH, **extra):
    return LLMConfig(
        model=model,
        api_key=f"key-{profile}",
        base_url=f"https://{profile}.example.com/v1",
        binding="custom",
        provider_name="custom",
        profile_id=profile,
        model_id="m",
        reasoning_effort="none",
        context_window=128000,
        **extra,
    )


def _answer(model=FLASH):
    usage = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
    message = NS(content="ok", tool_calls=None)
    return NS(model=model, usage=usage, choices=[NS(message=message, finish_reason="stop")])


@pytest.fixture
def routed(tmp_path, monkeypatch):
    """a、b 同名自动成组；c 模型名不同，靠 route_group 入组；d 是无关模型。"""
    from deeptutor.services.plans import store as store_module
    from tests.services.plans.conftest import install_price_catalog, make_priced_payload

    routing.reset_routing_state()
    configs = {
        "a": _config("a"),
        "b": _config("b"),
        "c": _config("c", model="deepseek-flash"),
        "d": _config("d", model="qwen3.8-flash"),
    }
    _, catalog = install_price_catalog(monkeypatch, configs)
    next(p for p in catalog["services"]["llm"]["profiles"] if p["id"] == "c")["models"][0][
        "route_group"
    ] = FLASH

    def entry(name):
        profiles = catalog["services"]["llm"]["profiles"]
        return next(p for p in profiles if p["id"] == name)["models"][0]

    # 冷却与熔断的用例要看每次都从第一家开始；会话固定另有专门的用例打开它。
    entry("a")["route_sticky"] = "off"
    store = PlanStore(tmp_path / "plans.sqlite3", clock=lambda: 2000000)
    payload = {
        "operation_id": "template",
        "kind": "plan",
        "enabled": True,
        "name": "路由 fixture",
        "level": 1,
        "duration_days": 14,
        "total_points": "100",
        "weekly_points": "100",
        "models": [
            {
                "profile_id": name,
                "model_id": "m",
                # b 的输出价是别家的两倍，用来确认按实际应答的那一家结算。
                "rates": {"input": "1", "output": "4" if name == "b" else "2"},
            }
            for name in configs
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
            "source_note": "离线测试 fixture",
        },
    )
    monkeypatch.setattr(store_module, "get_plan_store", lambda: store)
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.get_user_by_id",
        lambda account: (
            None,
            {"id": account, "role": "admin" if account == "admin" else "user", "disabled": False},
        ),
    )
    calls: list[tuple[str, dict]] = []
    behaviour: dict[str, object] = {}

    def create_for(name):
        async def create(**body):
            calls.append((name, body))
            outcome = behaviour.get(name)
            if callable(outcome):
                outcome = await outcome()
            if isinstance(outcome, BaseException):
                raise outcome
            return outcome or _answer(body["model"])

        return create

    monkeypatch.setattr(
        routing,
        "_client_for",
        lambda config: NS(chat=NS(completions=NS(create=create_for(config.profile_id)))),
    )

    async def send(name="a", *, identity=None, config=None, **overrides):
        config = config or configs[name]
        body = {
            "model": config.model,
            "messages": [{"role": "user", "content": "你好"}],
            "max_tokens": 50,
            "reasoning_effort": "none",
            **overrides,
        }
        identity = identity or BillingIdentity("student", uuid4().hex, uuid4().hex, "fixture")
        with billing_scope(identity):
            result = await metrics.plan_physical_call(
                create_for(name), config=config, kind="chat", endpoint=config.base_url, body=body
            )
        return result, store.settlement(identity.operation_id, identity.account_id)

    return NS(
        store=store, configs=configs, calls=calls, behaviour=behaviour, send=send, entry=entry
    )


def _order(routed):
    return [name for name, _ in routed.calls]


@pytest.mark.asyncio
async def test_healthy_first_choice_never_touches_the_rest_of_the_group(routed, monkeypatch):
    monkeypatch.setattr(
        routing, "_candidate_for", lambda *args: pytest.fail("不该解析组内其他成员")
    )
    _, settlement = await routed.send()
    assert _order(routed) == ["a"]
    assert [a["status"] for a in settlement["attempts"]] == ["settled"]


@pytest.mark.asyncio
async def test_rejected_provider_is_released_and_the_next_one_is_billed_at_its_own_price(routed):
    routed.behaviour["a"] = Rejected(503)
    result, settlement = await routed.send()
    assert result.model == FLASH and _order(routed) == ["a", "b"]
    assert [a["status"] for a in settlement["attempts"]] == ["released", "settled"]
    # b 的费率：输入 1、输出 4 点/百万 token → 10 + 5*4 = 30 units。
    assert int(settlement["consumed_units"]) == 30 and int(settlement["held_units"]) == 0
    assert routed.calls[1][1]["model"] == FLASH and routed.calls[1][1]["max_tokens"] == 50


@pytest.mark.asyncio
async def test_the_first_providers_credentials_never_reach_the_next_one(routed):
    routed.behaviour["a"] = Rejected(401)
    await routed.send(extra_headers={"Authorization": "Bearer key-a"})
    assert _order(routed) == ["a", "b"]
    assert "extra_headers" not in routed.calls[1][1]


@pytest.mark.asyncio
async def test_the_chat_loop_client_config_without_binding_ids_is_still_routed(routed, monkeypatch):
    """聊天、解题、出题循环的客户端配置不带绑定 id：以前路由因此认不出组，学生的提问从不换家。"""
    from deeptutor.runtime.agentic.client import LLMClientConfig

    chosen = routed.configs["a"]
    monkeypatch.setattr("deeptutor.services.llm.config.get_llm_config", lambda: chosen)

    def loop_config(**changes):
        fields = ("binding", "model", "api_key", "base_url", "reasoning_effort")
        return LLMClientConfig(**{f: getattr(chosen, f) for f in fields} | changes)

    routed.behaviour["a"] = Rejected(503)
    _, settlement = await routed.send(config=loop_config())
    assert _order(routed) == ["a", "b"]
    assert [a["status"] for a in settlement["attempts"]] == ["released", "settled"]

    routed.calls.clear()
    with pytest.raises(PlanAccessError) as caught:  # 和选定的模型对不上的配置照旧拒绝，也不换家
        await routed.send(config=loop_config(base_url="https://elsewhere.example.com/v1"))
    assert caught.value.code == "unmetered_path" and routed.calls == []


@pytest.mark.asyncio
async def test_unknown_outcome_fails_over_and_is_not_charged(routed):
    routed.behaviour["a"] = ConnectionError("connection reset")
    _, settlement = await routed.send()
    assert _order(routed) == ["a", "b"]
    assert [a["status"] for a in settlement["attempts"]] == ["released", "settled"]
    assert _paid_and_held(routed) == (30, 0)


@pytest.mark.asyncio
async def test_explicit_route_group_joins_a_differently_named_model(routed):
    routed.behaviour["a"] = routed.behaviour["b"] = Rejected(502)
    result, _ = await routed.send()
    assert _order(routed) == ["a", "b", "c"]
    assert result.model == "deepseek-flash" and routed.calls[2][1]["model"] == "deepseek-flash"


@pytest.mark.asyncio
async def test_gateway_400_for_a_retired_model_fails_over_but_a_bad_request_does_not(routed):
    """已下架（网关回 400）→ 换下一家并释放这一家的预占；普通 400 只试一家就报错。"""
    routed.behaviour["a"] = Rejected(
        400, message="不支持的模型或者已下架模型，请切换模型，当前模型线路: Codex-Sub, model: x"
    )
    _, settlement = await routed.send()
    assert _order(routed) == ["a", "b"]
    assert [a["status"] for a in settlement["attempts"]] == ["released", "settled"]

    routed.calls.clear()
    routed.behaviour["a"] = Rejected(400, message="Invalid value for 'messages'")
    with pytest.raises(Rejected):
        await routed.send()
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_when_every_provider_fails_the_first_error_is_raised(routed):
    first = routed.behaviour["a"] = Rejected(503)
    routed.behaviour["b"] = routed.behaviour["c"] = Rejected(500)
    with pytest.raises(Rejected) as caught:
        await routed.send()
    assert caught.value is first and _order(routed) == ["a", "b", "c"]
    assert "d" not in _order(routed)  # 无关模型永远不会被拿来顶替


@pytest.mark.asyncio
@pytest.mark.parametrize("error", [Rejected(422), Rejected(413), asyncio.CancelledError()])
async def test_errors_that_would_repeat_everywhere_do_not_fail_over(routed, error):
    routed.behaviour["a"] = error
    with pytest.raises(type(error)):
        await routed.send()
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_three_server_errors_open_the_breaker_for_a_minute(routed, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(routing, "_clock", lambda: now[0])
    routed.behaviour["a"] = Rejected(500)
    for _ in range(routing.BREAKER_THRESHOLD):
        await routed.send()
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["b"]  # 熔断期间直接从下一家开始，不再先撞一次
    now[0] += routing.BREAKER_SECONDS + 1
    routed.behaviour.pop("a")
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_rate_limit_cools_the_provider_and_honours_retry_after(routed, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(routing, "_clock", lambda: now[0])
    routed.behaviour["a"] = Rejected(429, retry_after="30")
    await routed.send()
    routed.behaviour.pop("a")
    routed.calls.clear()
    now[0] += 29
    await routed.send()
    assert _order(routed) == ["b"]
    now[0] += 2
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_cooling_first_choice_is_still_tried_when_nobody_else_can_answer(routed):
    routed.behaviour["a"] = Rejected(429)
    routed.behaviour["b"] = routed.behaviour["c"] = Rejected(404)
    with pytest.raises(Rejected):
        await routed.send()
    routed.behaviour.pop("a")
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["b", "c", "a"]


@pytest.mark.asyncio
async def test_a_disabled_binding_is_skipped_without_sending(routed):
    routed.store.disable_meter("relay_chat_v1:a:m", "raw_token_contract_exceeded")
    _, settlement = await routed.send()
    assert _order(routed) == ["b"]
    assert [a["status"] for a in settlement["attempts"]] == ["settled"]


@pytest.mark.asyncio
async def test_requests_that_ask_for_thinking_are_not_rerouted(routed):
    with pytest.raises(PlanAccessError) as caught:
        await routed.send(reasoning_effort="high")
    assert caught.value.code == "unmetered_path" and routed.calls == []


@pytest.mark.asyncio
async def test_admin_calls_are_not_rerouted(routed):
    routed.behaviour["a"] = Rejected(503)
    admin = BillingIdentity("admin", uuid4().hex, uuid4().hex, "fixture", is_admin=True)
    with pytest.raises(Rejected):
        await routed.send(identity=admin)
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_stream_that_fails_to_open_is_served_by_the_next_provider(routed):
    async def chunks():
        yield NS(choices=[NS(delta=NS(content="好"), finish_reason=None)], usage=None)
        yield NS(choices=[], usage=_answer().usage, model=FLASH)

    routed.behaviour["a"] = Rejected(503)
    routed.behaviour["b"] = chunks()
    stream, _ = await routed.send(stream=True)
    assert [chunk async for chunk in stream] and _order(routed) == ["a", "b"]
    assert stream.attempt.finished and stream.attempt.config.profile_id == "b"


def _role():
    return NS(choices=[NS(delta=NS(role="assistant", content=""), finish_reason=None)], usage=None)


def _text(text):
    return NS(choices=[NS(delta=NS(content=text), finish_reason=None)], usage=None)


def _trailer():
    return NS(choices=[], usage=_answer().usage, model=FLASH)


async def _says(*chunks, before=None):
    """先给一帧只报角色的空帧，等 ``before`` 放行后再给其余的。"""
    yield _role()
    if before is not None:
        await before.wait()
    for chunk in chunks:
        if isinstance(chunk, BaseException):
            raise chunk
        yield chunk


async def _read(stream):
    return "".join(
        choice.delta.content or ""
        for chunk in [c async for c in stream]
        for choice in chunk.choices
    )


def _ledger(routed):
    with routed.store._transaction(write=False) as db:
        return [routed.store._body(row) for row in db.execute("SELECT body FROM attempts")]


def _attempts(routed):
    """按发出的顺序列出每次物理调用的账本状态。"""
    return [(row["rate"]["profile_id"], row["status"]) for row in _ledger(routed)]


def _paid_and_held(routed):
    """学生的总点数池里：扣了多少、还占着多少。"""
    base = routed.store.snapshot("student")["base"]
    return int(base["consumed_units"]), int(base["reserved_units"])


@pytest.fixture
def impatient(monkeypatch):
    monkeypatch.setattr(routing, "FIRST_OUTPUT_SECONDS", 0.05)


@pytest.mark.asyncio
@pytest.mark.parametrize("headers_sent", [True, False])
async def test_a_silent_provider_is_replaced_and_its_late_answer_is_not_charged(
    routed, impatient, headers_sent
):
    """接了请求不出字：换下一家回答，学生只付答上的那次；迟到的那次在后台读到用量，只记成本。"""
    late = asyncio.Event()

    async def silent():
        if not headers_sent:
            await late.wait()
        return _says(_text("迟到"), _trailer(), before=late)

    routed.behaviour["a"] = silent
    routed.behaviour["b"] = _says(_text("好"), _text("的"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好的" and _order(routed) == ["a", "b"]
    # 一换家就把占的点数还了，不用等那一家的结果。
    assert _attempts(routed) == [("a", "released"), ("b", "settled")]
    assert _ledger(routed)[0]["waived"]["cost_units"] is None
    assert _paid_and_held(routed) == (30, 0)  # b：10 + 5*4

    late.set()
    while metrics._DRAIN_TASKS:
        await asyncio.gather(*metrics._DRAIN_TASKS)
    assert _attempts(routed) == [("a", "released"), ("b", "settled")]
    assert _ledger(routed)[0]["waived"]["cost_units"] == 20  # a 自己的价：10 + 5*2
    assert _paid_and_held(routed) == (30, 0)
    # 卡过一次就先停用它：同一时间别的学生不用再各等一遍。
    assert not routing.is_available(("a", "m"))
    [row] = [r for r in routing.status_snapshot() if r["profile_id"] == "a"]
    assert row["unavailable_reason"] == "stalled"


@pytest.mark.asyncio
async def test_a_silent_provider_that_then_refuses_cost_nothing(routed, impatient):
    late = asyncio.Event()

    async def refuses_later():
        await late.wait()
        return Rejected(503)

    routed.behaviour["a"] = refuses_later
    routed.behaviour["b"] = _says(_text("好"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好"
    late.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert _attempts(routed) == [("a", "released"), ("b", "settled")]
    assert _ledger(routed)[0]["waived"]["cost_units"] == 0  # 明确拒绝：没有生成，成本就是 0


@pytest.mark.asyncio
@pytest.mark.parametrize("headers_sent", [True, False])
async def test_a_silent_provider_that_never_answers_holds_nothing_and_its_cost_stays_unknown(
    routed, impatient, monkeypatch, headers_sent
):
    monkeypatch.setattr(metrics, "_STREAM_DRAIN_SECONDS", 0.05)
    never = asyncio.Event()

    async def silent():
        if not headers_sent:
            await never.wait()
        return _says(_text("x"), before=never)

    routed.behaviour["a"] = silent
    routed.behaviour["b"] = _says(_text("好"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好"
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert _attempts(routed) == [("a", "released"), ("b", "settled")]
    assert _ledger(routed)[0]["waived"]["cost_units"] is None
    assert _paid_and_held(routed) == (30, 0)
    assert routed.store.pending_attempts() == []  # 不留给管理员逐条核对


@pytest.mark.asyncio
async def test_a_late_answer_that_ignores_disabled_thinking_still_disables_its_meter(
    routed, impatient
):
    """不收学生的钱不等于不查：迟到的回答带着思维链，照样停用这个绑定。"""
    late = asyncio.Event()
    usage = {**_answer().usage, "completion_tokens_details": {"reasoning_tokens": 5}}
    routed.behaviour["a"] = _says(_text("迟到"), NS(choices=[], usage=usage), before=late)
    routed.behaviour["b"] = _says(_text("好"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好"
    late.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    [meter] = routed.store.disabled_meter_list()
    assert meter["reason"] == "thinking_not_disabled" and ":a:" in meter["meter_id"]
    assert _attempts(routed) == [("a", "released"), ("b", "settled")]


@pytest.mark.asyncio
async def test_a_failure_with_nobody_left_to_ask_keeps_its_hold(routed):
    """没有下一家可换，就不是「换家」：断线的那次照旧挂起，等管理员核对。"""
    broken = httpx.RemoteProtocolError("peer closed connection")
    routed.behaviour["a"] = _says(broken)
    routed.behaviour["b"] = _says(broken)
    routed.behaviour["c"] = _says(broken)
    with pytest.raises(httpx.RemoteProtocolError):
        await routed.send(stream=True)
    assert _attempts(routed) == [
        ("a", "released"),
        ("b", "released"),
        ("c", "pending_reconciliation"),
    ]


@pytest.mark.asyncio
async def test_a_stalled_provider_does_not_use_up_the_points_the_next_one_needs(routed, impatient):
    """占用一换家就还：剩下的点数只够占一次时，学生也能换到下一家。"""
    never = asyncio.Event()
    routed.behaviour["a"] = _says(_text("x"), before=never)
    routed.behaviour["b"] = _says(_text("好"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好"
    needed = _ledger(routed)[1]["upper_bound_units"]  # b 更贵，占得比 a 多

    left = int(routed.store.snapshot("student")["base"]["available_units"])
    rate = routed.store.model_rate("student", "d", "m")
    other = BillingIdentity("student", uuid4().hex, uuid4().hex, "fixture")
    routed.store.reserve_attempt(other, "d", "m", left - needed, rate["meter_id"])
    routing.reset_routing_state()
    routed.behaviour["a"] = _says(_text("x"), before=never)
    routed.behaviour["b"] = _says(_text("好"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好"
    never.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)


@pytest.mark.asyncio
async def test_the_last_usable_provider_is_waited_for_instead_of_being_cut_off(routed, impatient):
    """b、c 都在冷却：a 再慢也等它，掐掉它学生就什么也拿不到。"""
    for name in ("b", "c"):
        routing.record_failure((name, "m"), "quota")
    slow = asyncio.Event()
    asyncio.get_running_loop().call_later(0.2, slow.set)
    routed.behaviour["a"] = _says(_text("慢慢答"), _trailer(), before=slow)
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "慢慢答" and _order(routed) == ["a"]
    assert routing.is_available(("a", "m"))


@pytest.mark.asyncio
async def test_a_connection_lost_before_the_first_word_fails_over(routed):
    routed.behaviour["a"] = _says(httpx.RemoteProtocolError("peer closed connection"))
    routed.behaviour["b"] = _says(_text("好"), _trailer())
    stream, _ = await routed.send(stream=True)
    assert await _read(stream) == "好" and _order(routed) == ["a", "b"]
    assert _attempts(routed) == [("a", "released"), ("b", "settled")]
    assert _ledger(routed)[0]["waived"]["cost_units"] is None
    assert _paid_and_held(routed) == (30, 0)


@pytest.mark.asyncio
async def test_an_answer_that_has_started_is_never_replayed_elsewhere(routed, impatient):
    """已经出了字再卡住或断线，不能换家重答：前半段学生已经看到了。"""
    routed.behaviour["a"] = _says(_text("前半段"), ConnectionError("reset"))
    stream, _ = await routed.send(stream=True)
    with pytest.raises(ConnectionError):
        await _read(stream)
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
@pytest.mark.parametrize("headers_sent", [True, False])
async def test_stopping_while_waiting_for_the_first_word_does_not_try_the_next_provider(
    routed, headers_sent
):
    late = asyncio.Event()

    async def silent():
        if not headers_sent:
            await late.wait()
        return _says(_text("x"), _trailer(), before=late)

    routed.behaviour["a"] = silent
    waiting = asyncio.create_task(routed.send(stream=True))
    while not routed.calls:
        await asyncio.sleep(0)
    await asyncio.sleep(0.01)
    waiting.cancel()
    with pytest.raises(asyncio.CancelledError):
        await waiting
    late.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert _order(routed) == ["a"] and routing.is_available(("a", "m"))
    # 和换家之前的规则一致：流已经打开就读到最终用量再结算，没打开的挂起。
    assert _attempts(routed) == [("a", "settled" if headers_sent else "pending_reconciliation")]


def test_repeated_stalls_pause_a_provider_longer_but_one_batch_counts_once(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(routing, "_clock", lambda: now[0])
    routing.reset_routing_state()
    key = ("a", "m")

    def paused():
        return routing.status_snapshot()[0]["unavailable_seconds"]

    for _ in range(5):  # 五个学生同时卡在这一家
        routing.record_failure(key, "stalled")
    assert paused() == 60
    now[0] += 61
    routing.record_failure(key, "stalled")
    assert paused() == 120
    routing.record_success(routing.Candidate(key, None, None, "", {}))
    routing.record_failure(key, "stalled")
    assert paused() == 60
    routing.reset_routing_state()


def test_a_steadily_slow_provider_gets_a_longer_limit():
    routing.reset_routing_state()
    key = ("a", "m")
    candidate = routing.Candidate(key, None, None, "", {})
    assert routing._first_output_limit(key) == 20
    routing.record_success(candidate, 50.0)  # 非流式的整段耗时不算
    assert routing._first_output_limit(key) == 20
    routing.record_success(candidate, 15.0, first_output=True)
    assert routing._first_output_limit(key) == 30
    for _ in range(10):
        routing.record_success(candidate, 50.0, first_output=True)
    assert routing._first_output_limit(key) == 60
    routing.reset_routing_state()


def test_student_sees_one_entry_per_route_group(routed, monkeypatch):
    from deeptutor.multi_user import model_access

    monkeypatch.setattr(model_access, "get_current_user", lambda: NS(id="student", is_admin=False))
    monkeypatch.setattr(model_access, "is_owner_bound", lambda effective: False)
    monkeypatch.setattr(model_access, "resolve_profile_provider", lambda *args: {})
    listed = [item["profile_id"] for item in model_access.allowed_llm_options()["options"]]
    assert listed == ["a", "d"]
    routed.store.disable_meter("relay_chat_v1:a:m", "raw_token_contract_exceeded")
    listed = [item["profile_id"] for item in model_access.allowed_llm_options()["options"]]
    assert listed == ["b", "d"]  # 第一家被停用后，组内下一家顶上来


def test_student_options_say_whether_the_model_takes_photos(routed, monkeypatch):
    """拍照传题只在套餐模型声明了视觉能力时开放；只暴露布尔值，不暴露供应商和模型名。"""
    from deeptutor.multi_user import model_access

    monkeypatch.setattr(model_access, "get_current_user", lambda: NS(id="student", is_admin=False))
    monkeypatch.setattr(model_access, "is_owner_bound", lambda effective: False)
    monkeypatch.setattr(model_access, "resolve_profile_provider", lambda *args: {})
    catalog = model_access.admin_catalog()
    profiles = {p["id"]: p for p in catalog["services"]["llm"]["profiles"]}
    profiles["a"]["models"][0]["capabilities"] = {"vision": True}
    profiles["d"]["models"][0]["capabilities"] = {"vision": False}

    options = {o["profile_id"]: o for o in model_access.allowed_llm_options()["options"]}

    assert options["a"]["supports_vision"] is True
    assert options["d"]["supports_vision"] is False
    assert all(type(o["supports_vision"]) is bool for o in options.values())
    assert all(o["provider"] == "" for o in options.values())


@pytest.mark.parametrize(
    "error,expected",
    [
        (Rejected(429), "rate_limited"),
        (Rejected(402), "quota"),
        (Rejected(401), "auth"),
        (Rejected(500), "server"),
        (Rejected(408), "server"),
        (Rejected(400), None),
        # 公司网关 aiproxy 对已下架模型的原文：这一家没有，换下一家。
        (
            Rejected(
                400,
                message="Error code: 400 - {'error': {'message': '不支持的模型或者已下架模型，"
                "请切换模型，当前模型线路: Codex-Sub, model: gpt-5.4', "
                "'type': 'bad_response_status_code'}}",
            ),
            "failover",
        ),
        (Rejected(400, message="Model_Not_Found: gpt-x"), "failover"),
        (Rejected(400, message="模型 gpt-x 价格未配置"), "failover"),
        # 请求本身有问题：换谁都一样。
        (
            Rejected(
                400,
                message="The request is invalid: the request was rejected by an internal MaaS "
                "component. Please check the request body, required fields, and request format.",
            ),
            None,
        ),
        (Rejected(404), "failover"),
        (Rejected(422), None),
        (TimeoutError(), "server"),
        (routing.FirstOutputTimeout(), "stalled"),
        (httpx.ReadError("reset"), "server"),
        (
            openai.APIError("upstream error", httpx.Request("POST", "https://a"), body=None),
            "server",
        ),
        (ValueError("bug"), None),
        (PlanAccessError("meter_disabled", "x"), "skipped"),
        (PlanAccessError("plan_expired", "x"), None),
    ],
)
def test_failure_classification(error, expected):
    assert routing.classify_failure(error) == expected


def test_only_a_dispatched_attempt_can_be_released_as_rejected(routed):
    identity = BillingIdentity("student", uuid4().hex, uuid4().hex, "fixture")
    rate = routed.store.model_rate("student", "a", "m")
    hold = routed.store.reserve_attempt(
        identity, "a", "m", 1000, rate["meter_id"], expected_rate=rate, wire_api="chat"
    )
    with pytest.raises(PlanAccessError):
        routed.store.release_rejected(hold["attempt_id"], hold["fence"], 503)
    routed.store.mark_sent(hold["attempt_id"], hold["fence"])
    released = routed.store.release_rejected(hold["attempt_id"], hold["fence"], 503)
    assert released["status"] == "released" and "503" in released["release_evidence"]
    assert int(routed.store.settlement(identity.operation_id, "student")["held_units"]) == 0


async def _first_choices(routed, times):
    for _ in range(times):
        routed.calls.clear()
        await routed.send()
        yield _order(routed)[0]


@pytest.mark.asyncio
async def test_rotate_starts_each_request_at_the_next_member(routed):
    routed.entry("a")["route_mode"] = "rotate"
    assert [name async for name in _first_choices(routed, 4)] == ["a", "b", "c", "a"]


@pytest.mark.asyncio
async def test_weighted_gives_each_member_its_share_of_first_tries(routed):
    routed.entry("a").update(route_mode="weighted", route_weight=2)
    assert [name async for name in _first_choices(routed, 5)] == ["a", "a", "b", "c", "a"]


@pytest.mark.asyncio
async def test_fast_tries_unmeasured_members_once_then_prefers_the_quickest(routed):
    routed.entry("a")["route_mode"] = "fast"
    assert [name async for name in _first_choices(routed, 3)] == ["a", "b", "c"]
    for name, seconds in (("a", 0.5), ("b", 0.1), ("c", 0.3)):
        routing._STATE.speed[(name, "m")] = routing._Speed(seconds, 1)
    routed.behaviour["b"] = Rejected(404)  # 失败一次：罚时后排到测过、能用的成员后面
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["b", "c"]
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["c"]


@pytest.mark.asyncio
async def test_usage_prefers_the_member_with_the_most_balance_left(routed, monkeypatch):
    routed.entry("a")["route_mode"] = "usage"
    monkeypatch.setattr(routing, "fetch_relay_balance", lambda config: pytest.fail("余额还没过期"))
    now = routing._clock()
    routing._STATE.balance.update({("a", "m"): (0.0, now), ("c", "m"): (0.9, now)})
    routing._STATE.balance[("b", "m")] = (None, now)
    routed.behaviour["c"] = Rejected(404)
    await routed.send()
    assert _order(routed) == ["c", "b"]  # 有余量的、没有数据的、用完的


@pytest.mark.asyncio
async def test_usage_refreshes_stale_balances_in_the_background(routed, monkeypatch):
    routed.entry("a")["route_mode"] = "usage"
    left = {"a": 0.1, "b": 0.8, "c": None}

    async def fetch(config):
        return left[config.profile_id]

    monkeypatch.setattr(routing, "fetch_relay_balance", fetch)
    await routed.send()  # 第一次还没有数据，按原顺序发，同时在后台查余额
    await asyncio.gather(*routing._STATE.tasks)
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["b"]


@pytest.mark.asyncio
async def test_manual_sends_to_the_selected_member_only(routed):
    routed.entry("a")["route_mode"] = "manual"
    routed.behaviour["a"] = Rejected(503)
    with pytest.raises(Rejected):
        await routed.send()
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_a_stand_in_keeps_the_conversation_for_ten_minutes_only(routed, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(routing, "_clock", lambda: now[0])
    routed.entry("a")["route_sticky"] = "session"
    routed.behaviour["a"] = Rejected(503)
    await routed.send()
    routed.behaviour.pop("a")
    now[0] += routing.FALLBACK_STICKY_SECONDS - 100
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["b"]  # 顶替期内接着用它，保住上游的提示词缓存
    now[0] += 101  # 从第一次顶替算起，不随后续成功续期
    routed.calls.clear()
    await routed.send()
    assert _order(routed) == ["a"]


@pytest.mark.asyncio
async def test_sticky_conversation_stays_on_the_member_that_answered(routed):
    routed.entry("a").update(route_mode="rotate", route_sticky="cache")
    assert [name async for name in _first_choices(routed, 3)] == ["a", "a", "a"]
    assert routing._recall(FLASH, "another-student", 600.0) is None
    routed.entry("a")["route_sticky"] = "off"
    assert [name async for name in _first_choices(routed, 2)] == ["a", "b"]


def test_sticky_table_drops_the_oldest_entries_when_full(monkeypatch):
    routing.reset_routing_state()
    monkeypatch.setattr(routing, "STICKY_LIMIT", 8)
    monkeypatch.setattr(routing, "STICKY_TRIM_TO", 6)
    now = [0.0]
    monkeypatch.setattr(routing, "_clock", lambda: now[0])
    for index in range(10):
        now[0] += 1
        route = routing._Route("g", f"conv-{index}", 600.0, None, False)
        routing.record_success(routing.Candidate(("a", "m"), None, None, "", {}, route))
    assert len(routing._STATE.sticky) <= 8
    assert routing._recall("g", "conv-0", 600.0) is None
    assert routing._recall("g", "conv-9", 600.0) == ("a", "m")


@pytest.mark.parametrize(
    "parse,payload,expected",
    [
        (routing.sub2api_remaining, {"mode": "unrestricted", "remaining": 12.5}, 1.0),
        (routing.sub2api_remaining, {"mode": "unrestricted", "balance": 0}, 0.0),
        (
            routing.sub2api_remaining,
            {"mode": "quota_limited", "quota": {"limit": 50, "used": 20, "remaining": 30}},
            0.6,
        ),
        (routing.sub2api_remaining, {"mode": "other", "remaining": 3}, None),
        (
            routing.newapi_remaining,
            {"data": {"object": "token_usage", "total_granted": 400, "total_available": 100}},
            0.25,
        ),
        (
            routing.newapi_remaining,
            {"data": {"object": "token_usage", "unlimited_quota": True, "total_available": 0}},
            None,
        ),
        (routing.newapi_remaining, {"data": {"object": "list"}}, None),
        (routing.newapi_remaining, "not json", None),
    ],
)
def test_relay_balance_shapes(parse, payload, expected):
    assert parse(payload) == expected


@pytest.mark.asyncio
async def test_balance_lookup_sends_the_key_to_its_own_relay_only(monkeypatch):
    import httpx

    seen = []

    def handler(request):
        seen.append((str(request.url), request.headers["authorization"]))
        if request.url.path == "/v1/usage":
            return httpx.Response(302, headers={"location": "https://evil.example.com/v1/usage"})
        body = {"data": {"object": "token_usage", "total_granted": 10, "total_available": 5}}
        return httpx.Response(200, json=body)

    real = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw)
    )
    assert await routing.fetch_relay_balance(_config("a")) == 0.5
    assert seen == [
        ("https://a.example.com/v1/usage", "Bearer key-a"),
        ("https://a.example.com/api/usage/token/", "Bearer key-a"),
    ]
    plain = _config("a")
    plain.base_url = plain.effective_url = "http://a.example.com/v1"
    assert await routing.fetch_relay_balance(plain) is None


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [408, 499, 504, 524])
async def test_gateway_timeouts_leave_an_unknown_cost_because_the_upstream_may_have_answered(
    routed, status
):
    routed.behaviour["a"] = Rejected(status)
    _, settlement = await routed.send()
    assert _order(routed) == ["a", "b"]
    assert [a["status"] for a in settlement["attempts"]] == ["released", "settled"]
    assert _ledger(routed)[0]["waived"]["cost_units"] is None
    assert int(settlement["held_units"]) == 0


def test_a_saved_choice_of_a_merged_group_member_is_still_allowed(routed, monkeypatch):
    from deeptutor.multi_user import model_access

    monkeypatch.setattr(model_access, "get_current_user", lambda: NS(id="student", is_admin=False))
    monkeypatch.setattr(model_access, "is_owner_bound", lambda effective: False)
    monkeypatch.setattr(model_access, "resolve_profile_provider", lambda *args: {})
    listed = [item["profile_id"] for item in model_access.allowed_llm_options()["options"]]
    assert "b" not in listed  # 列表里只显示组里第一家
    saved = {"profile_id": "b", "model_id": "m"}
    with billing_scope(BillingIdentity("student", uuid4().hex, uuid4().hex, "fixture")):
        assert model_access.apply_allowed_llm_selection(saved) == saved
        with pytest.raises(PlanAccessError) as denied:
            model_access.apply_allowed_llm_selection({"profile_id": "zz", "model_id": "m"})
    assert denied.value.code == "model_forbidden"


def test_failover_clients_are_never_shared_between_event_loops(monkeypatch):
    routing.reset_routing_state()
    config = _config("a")

    async def twice():
        return routing._client_for(config), routing._client_for(config)

    first, second = asyncio.run(twice()), asyncio.run(twice())
    assert first[0] is first[1] and second[0] is second[1]  # 同一个循环里复用连接池
    assert first[0] is not second[0]  # 换了循环就新建，哪怕 id 被复用
    monkeypatch.setattr(routing, "CLIENT_CACHE_SIZE", 1)
    asyncio.run(twice())
    assert len(routing._STATE.clients) == 1


def test_a_reused_loop_id_never_evicts_the_client_just_created(monkeypatch):
    # 上面那条用例要碰巧撞上「第三个循环的 id 等于第一个循环的 id」才会暴露这个问题（CI 上出现过一次 KeyError），
    # 这里把这个局面直接摆出来：缓存里最老的一条属于早已死掉的循环，键里的 id 正好是新循环的 id，
    # 缓存条数已经超过上限。重新赋值不改键的位置，淘汰要是排在「挪到队尾」之前，就会把刚放进去的这一条挤掉。
    routing.reset_routing_state()
    config = _config("a")
    loop = asyncio.new_event_loop()

    def gone():
        return None  # 对应的循环已经被回收的弱引用

    def key_for(loop_id):
        return (
            loop_id,
            config.effective_url or config.base_url,
            str(config.api_key),
            repr(config.extra_headers),
        )

    stale = key_for(id(loop))
    routing._STATE.clients[stale] = (gone, object())  # 最老的一条
    routing._STATE.clients[key_for(1)] = (gone, object())
    monkeypatch.setattr(routing, "CLIENT_CACHE_SIZE", 1)

    async def call():
        return routing._client_for(config)

    try:
        client = loop.run_until_complete(call())
    finally:
        loop.close()
    assert list(routing._STATE.clients) == [stale]  # 最老的别人被淘汰，刚建的留下
    assert routing._STATE.clients[stale][1] is client
