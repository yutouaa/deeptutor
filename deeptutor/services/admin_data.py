"""后台「数据总览」：每天新增、活跃、提问、Token 和费用，以及一个学生的全部情况。

只有次数、时间、用量和钱，没有提问和回答的内容。数从三处来：

* **账号表**：什么时候注册的。删掉的账号不在表里，所以不再算进「新增」。
* **套餐账本的提问**（``PlanStore.turn_log``）：谁在哪天问了几次、答成没有。
* **套餐账本的调用**（``PlanStore.call_log``）：每次模型调用的 token、点数和费用。起标题、出建议这类
  不是学生亲手发的调用也花钱，算在调用、Token 和费用里，不算提问。

口径：

* 「学生」是除管理员以外的所有账号，和后台首页一样；管理员自己的提问和调用都不算。
* 日期一律按北京时间，「最近 7 天」是含今天在内的 7 个日历日，和家长页一致。
* 「上一期」是往前挪同样天数、也只算到同一时刻：今天才过了一半，就不拿半天去比一整天。
* 费用按调用时冻结的套餐价格折算，不是中转站的账单。算不出的单独记次数（``cost_unknown``），不当成 0；
  一次都算不出时费用是空。没读到最终用量的调用同样单独记（``tokens_unknown``），一次都没读到时
  Token 也是空。待核对的调用经管理员手工处理后，点数按他选的扣或退，真实花费仍然不知道。
* 删掉账号后账本还在，钱也确实花了：总数照样包括，学生名单里合成一行（``removed``）。
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Collection, Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import logging
import time
from typing import Any, Literal

from pydantic import BaseModel

from deeptutor.services.plans.contracts import PlanSnapshot
from deeptutor.services.student_experience import (
    StudentExperience,
    student_experience,
    turn_outcome,
)
from deeptutor.services.wechat.messages import LOCAL_TZ

logger = logging.getLogger(__name__)

Mode = Literal["chat", "deep_solve", "deep_question"]
MODES: tuple[Mode, ...] = ("chat", "deep_solve", "deep_question")

#: 名单上已经没有的账号，用量都记在这一个名下。
_REMOVED = ""


class CallNumbers(BaseModel):
    calls: int
    #: 包含命中缓存的那部分（``cached_tokens``）。三个数都只加读到最终用量的那些次；
    #: 一次都没读到是空，不当成 0。
    input_tokens: int | None
    cached_tokens: int | None
    output_tokens: int | None
    #: 没读到最终用量的调用次数，没有算进上面三个数。
    tokens_unknown: int
    #: 元；知道费用的那些次加起来。一次都不知道是空，不当成 0。
    cost_cny: str | None
    #: 费用未知的调用次数，没有算进 ``cost_cny``。
    cost_unknown: int


class UsageNumbers(CallNumbers):
    questions: int
    failed: int
    #: 扣掉的点数，百万分之一点为单位的整数字符串。
    consumed_units: str


class OverviewNumbers(UsageNumbers):
    new_students: int
    #: 提过问的学生人数；一段时间里同一个人只算一次，所以不等于每天的人数相加。
    active_students: int


class OverviewDay(OverviewNumbers):
    date: str


class StudentDay(UsageNumbers):
    date: str


class ModeCount(BaseModel):
    mode: Mode
    questions: int


class UsageShare(CallNumbers):
    """一个模型或一家中转站在这段时间里的用量。"""

    key: str
    label: str


class StudentRow(UsageNumbers):
    account_id: str
    username: str
    grade: int | None
    disabled: bool
    created_at: str
    #: 最近一次提问，不限这段时间；从没提过问是空。
    last_asked_at: str | None
    active_days: int


class DataOverview(BaseModel):
    days: int
    start_date: str
    end_date: str
    generated_at: str
    students: int
    disabled: int
    total: OverviewNumbers
    previous: OverviewNumbers
    daily: list[OverviewDay]
    modes: list[ModeCount]
    models: list[UsageShare]
    relays: list[UsageShare]
    rows: list[StudentRow]
    #: 已经删掉的账号合在一起；没有是空。
    removed: UsageNumbers | None


class StudyNumbers(BaseModel):
    #: 批改出对错的练习题、其中第一次就做对的、用「解题」看完整解答的次数。
    answered: int
    first_try: int
    full_solutions: int


class WechatNumbers(BaseModel):
    #: 学生自己的机器人的状态；没有连是空。
    student: str | None
    #: 已经同意、在用的家长机器人，以及还没连好的。
    parents: int
    parents_waiting: int


class StudentData(BaseModel):
    days: int
    start_date: str
    end_date: str
    generated_at: str
    student: StudentRow
    #: 管理员给的初始密码还没改过：这个学生还没真正登录用起来。
    must_change_password: bool
    previous: UsageNumbers
    previous_active_days: int
    daily: list[StudentDay]
    modes: list[ModeCount]
    models: list[UsageShare]
    relays: list[UsageShare]
    plan: PlanSnapshot
    experience: StudentExperience
    #: 聊天库读不出来是空。
    study: StudyNumbers | None
    #: 家长查看链接开着没有；记录读不出来是空。
    parent_link: bool | None
    #: 微信连接；记录读不出来是空。
    wechat: WechatNumbers | None


def real_cost(row: Mapping[str, Any]) -> Decimal | None:
    """这次调用花了多少（元），空是不知道。

    待核对的调用由管理员手工处理时，点数按上限扣或全部退回，那是给学生记的账，
    中转站到底收没收、收了多少仍然不知道。
    """
    return None if row["manual_action"] else row["cost"]


@dataclass
class _CallTally:
    calls: int = 0
    input_tokens: int = 0
    cached_tokens: int = 0
    output_tokens: int = 0
    tokens_known: int = 0
    tokens_unknown: int = 0
    cost: Decimal = Decimal(0)
    cost_known: int = 0
    cost_unknown: int = 0

    def add_call(self, row: Mapping[str, Any]) -> None:
        self.calls += 1
        # 还在跑的（已预占、已发出）说不上未知，等它结束；对方明确拒绝的没有用量，也不花钱。
        waiting = row["status"] == "pending_reconciliation"
        cost = real_cost(row)
        if row["output_tokens"] is not None:
            self.tokens_known += 1
            self.input_tokens += row["input_tokens"]
            self.cached_tokens += row["cached_tokens"]
            self.output_tokens += row["output_tokens"]
        elif waiting or row["manual_action"] or (row["waived"] and cost is None):
            self.tokens_unknown += 1
        if cost is not None:
            self.cost += cost
            self.cost_known += 1
        elif waiting or row["manual_action"] or row["waived"] or row["status"] == "settled":
            self.cost_unknown += 1

    def call_numbers(self) -> dict[str, Any]:
        known = self.cost_known or not self.cost_unknown
        read = self.tokens_known or not self.tokens_unknown
        return {
            "calls": self.calls,
            "input_tokens": self.input_tokens if read else None,
            "cached_tokens": self.cached_tokens if read else None,
            "output_tokens": self.output_tokens if read else None,
            "tokens_unknown": self.tokens_unknown,
            "cost_cny": str(self.cost.quantize(Decimal("0.000001"))) if known else None,
            "cost_unknown": self.cost_unknown,
        }


@dataclass
class _Tally(_CallTally):
    """一段时间、一天或一个学生的数。"""

    questions: int = 0
    failed: int = 0
    consumed_units: int = 0
    new_students: int = 0
    askers: set[str] = field(default_factory=set)
    asked_days: set[date] = field(default_factory=set)

    def add_call(self, row: Mapping[str, Any]) -> None:
        super().add_call(row)
        self.consumed_units += row["consumed_units"]

    def add_question(self, turn: Mapping[str, Any], day: date) -> None:
        self.questions += 1
        self.failed += turn_outcome(turn) == "failed"
        self.askers.add(turn["account_id"])
        self.asked_days.add(day)

    def numbers(self) -> dict[str, Any]:
        return {
            **self.call_numbers(),
            "questions": self.questions,
            "failed": self.failed,
            "consumed_units": str(self.consumed_units),
        }

    def overview(self) -> dict[str, Any]:
        return {
            **self.numbers(),
            "new_students": self.new_students,
            "active_students": len(self.askers),
        }


class _Period:
    """最近 ``days`` 个日历日（北京时间，含今天），和往前挪同样天数的上一期。"""

    def __init__(self, days: int, now: float) -> None:
        self.days = days
        self.now = now
        self.generated_at = datetime.fromtimestamp(now, LOCAL_TZ)
        today = self.generated_at.replace(hour=0, minute=0, second=0, microsecond=0)
        self.dates = [(today - timedelta(days=ago)).date() for ago in reversed(range(days))]
        self.start = (today - timedelta(days=days - 1)).timestamp()
        self._length = timedelta(days=days).total_seconds()
        self.previous_start = self.start - self._length

    def place(self, value: object) -> tuple[Literal["now", "before"], date] | None:
        """这个时刻落在这一期还是上一期、是哪一天；两期之外和写坏的时间是空。"""
        at = local_time(value)
        if at is None:
            return None
        moment = at.timestamp()
        if self.start <= moment <= self.now:
            return "now", at.date()
        if self.previous_start <= moment <= self.now - self._length:
            return "before", at.date()
        return None

    def described(self) -> dict[str, Any]:
        return {
            "days": self.days,
            "start_date": self.dates[0].isoformat(),
            "end_date": self.dates[-1].isoformat(),
            "generated_at": self.generated_at.isoformat(),
        }


def local_time(value: object) -> datetime | None:
    """ISO 时间换成北京时间；空的、写坏的是 None。"""
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment.replace(tzinfo=moment.tzinfo or timezone.utc).astimezone(LOCAL_TZ)


class _Names:
    """模型和中转站给人看的名字。

    账本里只有目录编号。同一个模型挂在几家中转站上是几个编号，名字相同就算同一个模型；
    目录里已经删掉的，用套餐里冻结的叫法（对方的模型名），再没有就用编号。
    """

    def __init__(self) -> None:
        from deeptutor.multi_user.model_access import admin_catalog
        from deeptutor.services.model_selection import list_llm_options

        catalog = admin_catalog()
        self._models: dict[tuple[str, str], str] = {}
        # 中转站还在、下面的模型删光了的，选项里没有它，名字要从目录里拿。
        profiles = catalog.get("services", {}).get("llm", {}).get("profiles") or []
        self._relays = {
            str(p.get("id") or ""): str(p.get("name") or "")
            for p in profiles
            if isinstance(p, dict)
        }
        for option in list_llm_options(catalog).get("options", []):
            profile = str(option["profile_id"])
            self._models[profile, str(option["model_id"])] = str(option.get("model_name") or "")
            self._relays[profile] = str(option.get("profile_name") or "")

    def model(self, row: Mapping[str, Any]) -> tuple[str, str]:
        found = self._models.get((row["profile_id"], row["model_id"]))
        name = found or row.get("model_label") or row["model_id"]
        return name, name

    def relay(self, row: Mapping[str, Any]) -> tuple[str, str]:
        return row["profile_id"], self._relays.get(row["profile_id"]) or row["profile_id"]


class _Shares:
    """按模型或按中转站分开的用量。"""

    def __init__(self, name: Callable[[Mapping[str, Any]], tuple[str, str]]) -> None:
        self._name = name
        self._groups: dict[str, tuple[str, _CallTally]] = {}

    def add(self, row: Mapping[str, Any]) -> None:
        key, label = self._name(row)
        self._groups.setdefault(key, (label, _CallTally()))[1].add_call(row)

    def listed(self) -> list[UsageShare]:
        """花钱多的在前。"""
        ordered = sorted(
            self._groups.items(), key=lambda item: (-item[1][1].cost, -item[1][1].calls, item[0])
        )
        return [
            UsageShare(key=key, label=label, **tally.call_numbers())
            for key, (label, tally) in ordered
        ]


@dataclass
class _Collected:
    total: _Tally = field(default_factory=_Tally)
    previous: _Tally = field(default_factory=_Tally)
    daily: dict[date, _Tally] = field(default_factory=dict)
    accounts: dict[str, _Tally] = field(default_factory=dict)
    modes: dict[str, int] = field(default_factory=lambda: dict.fromkeys(MODES, 0))
    models: list[UsageShare] = field(default_factory=list)
    relays: list[UsageShare] = field(default_factory=list)

    def account(self, row: Mapping[str, Any], known: Collection[str]) -> _Tally:
        account_id = row["account_id"] if row["account_id"] in known else _REMOVED
        return self.accounts.setdefault(account_id, _Tally())

    def counted_modes(self) -> list[ModeCount]:
        return [ModeCount(mode=mode, questions=self.modes[mode]) for mode in MODES]


def _collect(
    period: _Period,
    turns: Iterable[Mapping[str, Any]],
    calls: Iterable[Mapping[str, Any]],
    known: Collection[str],
) -> _Collected:
    names = _Names()
    models, relays = _Shares(names.model), _Shares(names.relay)
    got = _Collected(daily={day: _Tally() for day in period.dates})
    for turn in turns:
        where = period.place(turn["started_at"])
        if where is None:
            continue
        when, day = where
        if when == "before":
            got.previous.add_question(turn, day)
            continue
        for tally in (got.total, got.daily[day], got.account(turn, known)):
            tally.add_question(turn, day)
        got.modes[turn["mode"] if turn["mode"] in got.modes else "chat"] += 1
    for call in calls:
        where = period.place(call["created_at"])
        if where is None:
            continue
        when, day = where
        if when == "before":
            got.previous.add_call(call)
            continue
        for tally in (got.total, got.daily[day], got.account(call, known)):
            tally.add_call(call)
        models.add(call)
        relays.add(call)
    got.models, got.relays = models.listed(), relays.listed()
    return got


def _row(user: Mapping[str, Any], tally: _Tally, last_asked: Mapping[str, str]) -> StudentRow:
    return StudentRow(
        account_id=user["id"],
        username=user["username"],
        grade=user.get("grade"),
        disabled=bool(user.get("disabled")),
        created_at=str(user.get("created_at") or ""),
        last_asked_at=last_asked.get(user["id"]),
        active_days=len(tally.asked_days),
        **tally.numbers(),
    )


def build_data_overview(days: int, now: float | None = None) -> DataOverview:
    """最近 ``days`` 个日历日的总览；提问多的学生排在前面。"""
    return overview_with_calls(days, now)[0]


def overview_with_calls(
    days: int, now: float | None = None
) -> tuple[DataOverview, list[dict[str, Any]]]:
    """总览，和这段时间里的每一次调用（从早到晚）。

    账本只读一次：两边是同一批调用，导出的明细加起来才和合计对得上。
    """
    from deeptutor.multi_user.identity import list_user_info
    from deeptutor.services.plans.store import get_plan_store

    period = _Period(days, time.time() if now is None else now)
    store = get_plan_store()
    turns = [turn for turn in store.turn_log(period.previous_start) if not turn["is_admin"]]
    users = [user for user in list_user_info() if user.get("role") != "admin"]
    calls = store.call_log(period.previous_start)
    got = _collect(period, turns, calls, {user["id"] for user in users})
    for user in users:
        where = period.place(user.get("created_at"))
        if where is None:
            continue
        if where[0] == "before":
            got.previous.new_students += 1
        else:
            got.total.new_students += 1
            got.daily[where[1]].new_students += 1
    last_asked = store.last_asked()
    rows = [_row(user, got.accounts.get(user["id"], _Tally()), last_asked) for user in users]
    rows.sort(key=lambda row: (-row.questions, -int(row.consumed_units), row.username))
    removed = got.accounts.get(_REMOVED)
    current = [call for call in calls if (period.place(call["created_at"]) or ("",))[0] == "now"]
    report = DataOverview(
        **period.described(),
        students=len(users),
        disabled=sum(bool(user.get("disabled")) for user in users),
        total=OverviewNumbers(**got.total.overview()),
        previous=OverviewNumbers(**got.previous.overview()),
        daily=[
            OverviewDay(date=day.isoformat(), **tally.overview())
            for day, tally in got.daily.items()
        ],
        modes=got.counted_modes(),
        models=got.models,
        relays=got.relays,
        rows=rows,
        removed=None if removed is None else UsageNumbers(**removed.numbers()),
    )
    return report, current


def with_names(calls: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """给账本里的调用带上模型和中转站给人看的名字（``model_name``、``relay_name``）。"""
    names = _Names()
    return [
        {**call, "model_name": names.model(call)[1], "relay_name": names.relay(call)[1]}
        for call in calls
    ]


def group_labels(groups: Iterable[Mapping[str, Any]]) -> dict[str, str]:
    """「用量与费用」按模型或中转站分组时每一组的名字：组的编号 → 名字。

    那里每个编号各占一行，同名的模型（挂在几家中转站上）后面写上中转站，不然分不清是哪一行。
    """
    names = _Names()
    groups = list(groups)
    if any("model_id" not in group for group in groups):
        return {group["key"]: names.relay(group)[1] for group in groups}
    labels = {group["key"]: names.model(group)[1] for group in groups}
    repeated = Counter(labels.values())
    return {
        group["key"]: f"{labels[group['key']]}（{names.relay(group)[1]}）"
        if repeated[labels[group["key"]]] > 1
        else labels[group["key"]]
        for group in groups
    }


def _study(account_id: str, turns: list[dict], period: _Period) -> StudyNumbers | None:
    from deeptutor.services.study_summary import build_study_summary

    summary = build_study_summary(account_id, turns, period.now, period.days)
    if summary is None:
        return None
    return StudyNumbers(
        answered=summary.answered,
        first_try=summary.first_try,
        full_solutions=summary.full_solutions,
    )


def _parent_link(account_id: str) -> bool | None:
    from deeptutor.multi_user.parent_links import ParentLinkStorageError, get_link

    try:
        return get_link(account_id) is not None
    except ParentLinkStorageError:
        logger.warning("Could not read the parent link of %s", account_id, exc_info=True)
        return None
    except ValueError:  # 编号不是本系统生成的老账号：建不了链接，也就没有
        return False


def _wechat(account_id: str) -> WechatNumbers | None:
    from deeptutor.multi_user import wechat_bindings as bindings

    try:
        bots = bindings.list_bots(student_id=account_id)
    except bindings.BindingStorageError:
        logger.warning("Could not read the WeChat connections of %s", account_id, exc_info=True)
        return None
    parents = [bot.state for bot in bots if bot.role == bindings.ROLE_PARENT]
    active = parents.count(bindings.STATE_ACTIVE)
    return WechatNumbers(
        student=next((bot.state for bot in bots if bot.role == bindings.ROLE_STUDENT), None),
        parents=active,
        parents_waiting=len(parents) - active,
    )


def build_student_data(account_id: str, days: int, now: float | None = None) -> StudentData | None:
    """一个学生最近 ``days`` 个日历日的全部情况；没有这个学生（或是管理员）是 None。"""
    from deeptutor.multi_user.identity import list_user_info
    from deeptutor.services.plans.store import get_plan_store

    user = next((user for user in list_user_info() if user["id"] == account_id), None)
    if user is None or user.get("role") == "admin":
        return None
    period = _Period(days, time.time() if now is None else now)
    store = get_plan_store()
    turns = [t for t in store.turn_log(period.previous_start) if t["account_id"] == account_id]
    calls = [c for c in store.call_log(period.previous_start) if c["account_id"] == account_id]
    got = _collect(period, turns, calls, {account_id})
    current = [turn for turn in turns if (period.place(turn["started_at"]) or ("",))[0] == "now"]
    return StudentData(
        **period.described(),
        student=_row(user, got.total, store.last_asked()),
        must_change_password=bool(user.get("must_change_password")),
        previous=UsageNumbers(**got.previous.numbers()),
        previous_active_days=len(got.previous.asked_days),
        daily=[
            StudentDay(date=day.isoformat(), **tally.numbers()) for day, tally in got.daily.items()
        ],
        modes=got.counted_modes(),
        models=got.models,
        relays=got.relays,
        plan=PlanSnapshot.model_validate(store.snapshot(account_id)),
        experience=student_experience(user, current, period.start),
        study=_study(account_id, turns, period),
        parent_link=_parent_link(account_id),
        wechat=_wechat(account_id),
    )


__all__ = [
    "MODES",
    "DataOverview",
    "StudentData",
    "build_data_overview",
    "build_student_data",
    "group_labels",
    "local_time",
    "overview_with_calls",
    "real_cost",
    "with_names",
]
