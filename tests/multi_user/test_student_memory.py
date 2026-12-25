"""学生的长期记忆：什么时候整理、整理结果怎么存、点数怎么扣、怎么带进新对话、学生自己能不能删。

聊天库是真的 ``SQLiteSessionStore`` 写出来的，账号、目录、auth 路由、套餐账本也是真的；只有模型是假的。
"""

from __future__ import annotations

import asyncio
import json
import time
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.services.student_memory import store
from deeptutor.services.student_memory.distill import parse_changes
from deeptutor.services.student_memory.material import MAX_CHARS, collect
from deeptutor.services.student_memory.prompt import learning_notes_prompt, render
from deeptutor.services.student_memory.service import (
    IDLE_S,
    RUN_GAP_S,
    StudentMemoryService,
)
from deeptutor.services.study_summary import student_chat_db
from tests.services.plans.conftest import install_price_catalog, make_priced_payload, meter_usage

DAY = 86400.0
#: 一周能用多少（账本的最小单位；离线价格表里一个输入 token 正好是 1）。
WEEKLY = 100
WEAK_POINT = store.NewNote("weak_point", "数学", "解含绝对值的不等式时漏掉负数那一种情况")
WRONG_TYPE = store.NewNote("question_type", "物理", "求加速度的多过程大题")


@pytest.fixture
def world(mu_isolated_root, monkeypatch, as_user):
    """一个管理员、一个学生，和往学生聊天库里放东西的几个动作。"""
    import deeptutor.api.routers.auth as auth_router
    from deeptutor.api.routers.auth import require_admin
    from deeptutor.multi_user.identity import save_user
    from deeptutor.multi_user.paths import ensure_user_workspace
    from deeptutor.services.auth import TokenPayload
    from deeptutor.services.plans import store as plans_module
    from deeptutor.services.session import get_session_store

    # 账本的时钟可以往后拨，和整理用的时钟对得上。
    ahead = [0.0]
    plans = plans_module.PlanStore(
        mu_isolated_root / "data" / "system" / "plans.sqlite3", clock=lambda: time.time() + ahead[0]
    )
    monkeypatch.setattr(plans_module, "get_plan_store", lambda: plans)
    configs, _ = install_price_catalog(monkeypatch)
    template = plans.save_template(
        "admin",
        make_priced_payload(
            plans,
            "admin",
            {
                "operation_id": "monthly",
                "kind": "plan",
                "name": "月卡",
                "enabled": True,
                "level": 1,
                "total_points": "0.001000",
                "weekly_points": f"0.{WEEKLY:06d}",
                "duration_days": 30,
                "models": [
                    {
                        "profile_id": config.profile_id,
                        "model_id": config.model_id,
                        "meter_id": "openai_text_v1",
                        "rates": {"input": "1", "output": "1"},
                    }
                    for config in configs.values()
                ],
            },
        ),
    )

    def open_plan(user_id: str) -> None:
        plans.apply_action(
            "admin",
            {
                "operation_id": f"open-{user_id}",
                "action": "activate",
                "account_id": user_id,
                "template_id": template["template_id"],
                "version": template["version"],
                "period_id": None,
                "expected_revision": None,
                "source_note": "测试",
            },
        )

    admin = save_user("admin", "$2b$12$placeholder", role="admin")
    tokens = {"admin": TokenPayload(username="admin", role="admin", user_id=admin["id"])}
    monkeypatch.setattr(auth_router, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_router, "decode_token", lambda token: tokens.get(token))
    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api/auth")
    app.dependency_overrides[require_admin] = lambda: tokens["admin"]
    client = TestClient(app)

    def create(username: str, preset: str = "student", *, plan: bool = True) -> str:
        response = client.post(
            "/api/auth/users",
            headers={"Authorization": "Bearer admin"},
            json={"username": username, "password": "student-password-1", "preset": preset},
        )
        assert response.status_code == 201, response.text
        user_id = response.json()["user_id"]
        tokens[username] = TokenPayload(username=username, role="user", user_id=user_id)
        ensure_user_workspace(user_id)
        if plan:
            open_plan(user_id)
        return user_id

    def in_chat(user_id: str, action):
        async def run():
            with as_user(user_id):
                return await action(get_session_store())

        return asyncio.run(run())

    def ask(user_id: str, *questions: str, mode: str = "chat", answer: str = "先看去绝对值这一步"):
        async def action(chats):
            session = await chats.create_session()
            for question in questions:
                asked = await chats.add_message(session["id"], "user", question)
                await chats.add_message(
                    session["id"], "assistant", answer, mode, parent_message_id=asked
                )
            return session["id"]

        return in_chat(user_id, action)

    def practise(user_id: str, *entries: dict):
        async def action(chats):
            session = await chats.create_session()
            await chats.upsert_notebook_entries(
                session["id"],
                [
                    {
                        "question_id": f"q{index}",
                        "turn_id": "t1",
                        "question_type": "choice",
                        **entry,
                    }
                    for index, entry in enumerate(entries)
                ],
            )
            return session["id"]

        return in_chat(user_id, action)

    student = create("xiaoming")
    return SimpleNamespace(
        admin_id=admin["id"],
        student=student,
        client=client,
        configs=configs,
        plans=plans,
        ahead=ahead,
        create=create,
        ask=ask,
        practise=practise,
        in_chat=in_chat,
        as_=lambda name: {"Authorization": f"Bearer {name}"},
    )


def remember(student: str, *notes: store.NewNote, now: float | None = None):
    return store.apply_changes(
        student,
        store.NoteChanges(add=notes),
        progress=store.Progress(),
        now=time.time() if now is None else now,
    )


def material_of(student: str, since: store.Progress | None = None):
    return collect(student_chat_db(student), since or store.Progress(), time.time())


# ---------------------------------------------------------------------------
# 材料
# ---------------------------------------------------------------------------


def test_the_material_has_the_questions_and_the_practice_results(world):
    world.ask(world.student, "|x-1|<3 怎么解？", "为什么还有 x-1<0 的情况？")
    world.practise(
        world.student,
        {
            "question": "|x|<2 的解集是？",
            "options": {"A": "x<2", "B": "-2<x<2"},
            "user_answer": "A",
            "correct_answer": "B",
            "is_correct": False,
        },
        {"question": "|x|=1 的解？", "user_answer": "C", "correct_answer": "C", "is_correct": True},
    )

    material = material_of(world.student)

    assert material.count == 4
    text = "\n\n".join(material.entries)
    assert "学生：为什么还有 x-1<0 的情况？" in text
    # 选择题要带上选项的内容，只有字母看不出错在哪。
    assert "做错" in text and "学生的答案：A（x<2）" in text and "正确答案：B（-2<x<2）" in text
    assert "独立做对" in text


def test_only_what_is_new_since_last_time_is_read(world):
    world.ask(world.student, "第一题")
    first = material_of(world.student)
    seen = store.Progress(first.message_cursor, first.quiz_cursor)
    assert material_of(world.student, seen) is None

    world.ask(world.student, "第二题")
    [entry] = material_of(world.student, seen).entries
    assert "第二题" in entry


def test_what_says_nothing_about_the_student_is_left_out(world):
    world.ask(world.student, "给我出五道一元二次方程", mode="deep_question")
    # 开放题没批改就没有对错。
    world.practise(world.student, {"question": "证明题", "question_type": "written"})
    deleted = world.ask(world.student, "我自己删掉的对话")

    async def delete(chats):
        await chats.delete_session(deleted)

    world.in_chat(world.student, delete)
    assert material_of(world.student) is None


def test_a_regenerated_answer_counts_once(world):
    async def action(chats):
        session = await chats.create_session()
        asked = await chats.add_message(session["id"], "user", "这一步为什么？")
        for answer in ("旧回答", "新回答"):
            await chats.add_message(
                session["id"], "assistant", answer, "chat", parent_message_id=asked
            )

    world.in_chat(world.student, action)
    [entry] = material_of(world.student).entries
    assert "新回答" in entry and "旧回答" not in entry


def test_touching_an_old_practice_question_is_not_new_work(world):
    """重新打开做完的练习会把结果再交一遍，错题本里标「已掌握」也会改那一行：都不是又做了一遍。"""
    done = [
        {"question": f"第 {n} 题", "user_answer": "A", "correct_answer": "B", "is_correct": False}
        for n in range(3)
    ]
    session_id = world.practise(world.student, *done)
    first = material_of(world.student)
    assert first.count == 3

    async def reopen_and_master(chats):
        entries = [
            {"question_id": f"q{n}", "turn_id": "t1", **entry} for n, entry in enumerate(done)
        ]
        await chats.upsert_notebook_entries(session_id, entries)
        listed = await chats.list_notebook_entries()
        for entry in listed["items"]:
            await chats.update_notebook_entry(entry["id"], {"resolved": True})
        return len(listed["items"])

    assert world.in_chat(world.student, reopen_and_master) == 3
    since = store.Progress(first.message_cursor, first.quiz_cursor)
    assert material_of(world.student, since) is None


def test_a_long_history_keeps_the_newest_and_stays_within_the_budget(world):
    world.ask(
        world.student, *[f"第{n}题 " + "很长的题目" * 60 for n in range(40)], answer="讲" * 600
    )
    material = material_of(world.student)
    assert material.count == 40
    assert len(material.entries) < 40
    assert sum(map(len, material.entries)) <= MAX_CHARS
    assert "第39题" in material.entries[-1]


# ---------------------------------------------------------------------------
# 模型的回答
# ---------------------------------------------------------------------------


def test_the_answer_is_checked_item_by_item():
    changes = parse_changes(
        "```json\n"
        + json.dumps(
            {
                "add": [
                    {"kind": "weak_point", "subject": "数学", "text": "x<0 时\n忘了变号"},
                    {"kind": "personality", "subject": "", "text": "很懒"},
                    {"kind": "weak_point", "subject": "数学", "text": "电话 13800001111"},
                    {"kind": "weak_point", "subject": "数学", "text": "长" * 200},
                    "不是对象",
                ],
                "update": [
                    {"id": "3", "status": "improving"},
                    {"id": 4, "status": "excellent"},
                    {"status": "weak"},
                ],
                "remove": [5, "x", None],
            },
            ensure_ascii=False,
        )
        + "\n```"
    )
    assert changes.add == (store.NewNote("weak_point", "数学", "x＜0 时 忘了变号"),)
    assert changes.update == (store.NoteUpdate(3, "improving"),)
    assert changes.remove == (5,)


@pytest.mark.parametrize("raw", ["", "这名学生表现不错。", "[]", '{"error": "rate limited"}'])
def test_an_answer_that_is_not_a_change_list_is_unreadable(raw):
    assert parse_changes(raw) is None


def test_nothing_to_note_is_a_valid_answer():
    assert parse_changes('{"add": [], "update": [], "remove": []}') == store.NoteChanges()


# ---------------------------------------------------------------------------
# 笔记
# ---------------------------------------------------------------------------


def test_notes_are_added_updated_and_removed(world):
    first, second = remember(world.student, WEAK_POINT, WRONG_TYPE, now=100.0)
    notes = store.apply_changes(
        world.student,
        store.NoteChanges(
            update=(store.NoteUpdate(first.id, "improving"), store.NoteUpdate(999, "weak")),
            remove=(second.id,),
        ),
        progress=store.Progress(7, 8.0, 200.0),
        now=200.0,
    )
    [note] = notes
    assert (note.text, note.status, note.times) == (WEAK_POINT.text, "improving", 2)
    assert (note.first_seen, note.last_seen) == (100.0, 200.0)
    assert store.load(world.student) == store.Notebook(notes, store.Progress(7, 8.0, 200.0))


def test_the_same_note_is_not_written_twice(world):
    remember(world.student, WEAK_POINT)
    [note] = remember(world.student, WEAK_POINT)
    assert note.times == 2


def test_too_many_notes_drop_the_improving_and_the_oldest(world):
    [old] = remember(world.student, WRONG_TYPE, now=1.0)
    [_, better] = remember(world.student, WEAK_POINT, now=2.0)
    store.apply_changes(
        world.student,
        store.NoteChanges(update=(store.NoteUpdate(better.id, "improving"),)),
        progress=store.Progress(),
        now=50.0,
    )
    fresh = [store.NewNote("weak_point", "数学", f"第{n}件事") for n in range(store.MAX_NOTES - 1)]
    kept = remember(world.student, *fresh, now=60.0)
    assert len(kept) == store.MAX_NOTES
    assert better.id not in {note.id for note in kept} and old.id in {note.id for note in kept}
    kept = remember(world.student, store.NewNote("weak_point", "数学", "又一件"), now=61.0)
    assert old.id not in {note.id for note in kept}


def test_a_note_not_seen_for_a_long_time_is_no_longer_used(world):
    remember(world.student, WEAK_POINT, now=1000.0)
    assert store.current_notes(world.student, 1000.0 + store.FORGET_AFTER_S)
    assert not store.current_notes(world.student, 1001.0 + store.FORGET_AFTER_S)


# ---------------------------------------------------------------------------
# 后台整理
# ---------------------------------------------------------------------------


class Model:
    """假的整理：记下收到了什么，按剧本回答或出错。"""

    def __init__(self, *answers) -> None:
        self.answers = list(answers)
        self.calls: list[SimpleNamespace] = []

    async def __call__(self, notes, material, *, student):
        self.calls.append(SimpleNamespace(notes=notes, material=material, student=student))
        answer = self.answers.pop(0) if self.answers else store.NoteChanges(add=(WEAK_POINT,))
        if isinstance(answer, BaseException):
            raise answer
        return answer


def service(model: Model, *, after: float) -> tuple[StudentMemoryService, SimpleNamespace]:
    """时钟从「现在之后 ``after`` 秒」开始，测试里可以往后拨。"""
    clock = SimpleNamespace(now=time.time() + after)
    return StudentMemoryService(distiller=model, clock=lambda: clock.now), clock


def test_a_rested_student_with_enough_new_work_is_summed_up_once(world):
    world.ask(world.student, "一", "二", "三")
    model = Model()
    memory, clock = service(model, after=IDLE_S + 1)

    assert asyncio.run(memory.run_once()) == 1
    assert model.calls[0].student.id == world.student and not model.calls[0].student.is_admin
    assert [note.text for note in store.load(world.student).notes] == [WEAK_POINT.text]

    clock.now += RUN_GAP_S + 1
    assert asyncio.run(memory.run_once()) == 0  # 没有新材料就不再调模型
    assert len(model.calls) == 1


def test_a_student_who_is_still_working_or_did_little_waits(world):
    world.ask(world.student, "一", "二")
    model = Model()
    assert asyncio.run(service(model, after=IDLE_S + 1)[0].run_once()) == 0
    world.ask(world.student, "三")
    assert asyncio.run(service(model, after=IDLE_S - 60)[0].run_once()) == 0
    assert model.calls == []


def test_the_next_run_waits_and_then_sees_only_the_new_work(world):
    world.ask(world.student, "一", "二", "三")
    model = Model()
    memory, clock = service(model, after=IDLE_S + 1)
    asyncio.run(memory.run_once())
    world.ask(world.student, "四", "五", "六")

    clock.now += RUN_GAP_S - 60
    assert asyncio.run(memory.run_once()) == 0
    clock.now += 120
    assert asyncio.run(memory.run_once()) == 1
    assert [note.text for note in model.calls[1].notes] == [WEAK_POINT.text]
    text = "\n".join(model.calls[1].material.entries)
    assert "四" in text and "学生：一" not in text


def test_a_failed_run_loses_nothing_and_is_tried_again_later(world):
    world.ask(world.student, "一", "二", "三")
    model = Model(RuntimeError("relay down"))
    memory, clock = service(model, after=IDLE_S + 1)
    assert asyncio.run(memory.run_once()) == 0
    assert asyncio.run(memory.run_once()) == 0
    assert len(model.calls) == 1
    clock.now += RUN_GAP_S + 1
    assert asyncio.run(memory.run_once()) == 1
    assert model.calls[1].material.count == 3


def test_when_the_model_is_down_the_pass_stops_and_reaches_the_others_next_time(world):
    students = [world.student, *(world.create(name) for name in ("xiaohong", "xiaogang", "xiaoli"))]
    for student in students:
        world.ask(student, "一", "二", "三")
    model = Model(RuntimeError(), RuntimeError())
    memory, clock = service(model, after=IDLE_S + 1)
    assert asyncio.run(memory.run_once()) == 0
    assert asyncio.run(memory.run_once()) == 0
    assert len(model.calls) == 2
    clock.now += 3601
    assert asyncio.run(memory.run_once()) == 2
    assert [bool(store.load(student).notes) for student in students] == [False, False, True, True]


def test_a_connection_that_breaks_stops_the_pass_too_but_the_work_counts_as_read(world):
    students = [world.student, *(world.create(name) for name in ("xiaohong", "xiaogang"))]
    for student in students:
        world.ask(student, "一", "二", "三")
    model = Model(None, None)
    memory, clock = service(model, after=IDLE_S + 1)
    assert asyncio.run(memory.run_once()) == 0
    assert len(model.calls) == 2
    clock.now += RUN_GAP_S + 1
    assert asyncio.run(memory.run_once()) == 1
    assert [bool(store.load(student).notes) for student in students] == [False, False, True]


def test_only_active_student_accounts_are_summed_up(world):
    from deeptutor.multi_user.identity import set_disabled

    ordinary = world.create("teacher", preset="standard")
    world.ask(ordinary, "一", "二", "三")
    world.ask(world.student, "一", "二", "三")
    set_disabled("xiaoming", True)
    model = Model()
    assert asyncio.run(service(model, after=IDLE_S + 1)[0].run_once()) == 0
    assert model.calls == []


def test_a_student_deleted_during_the_call_gets_no_new_files(world):
    world.ask(world.student, "一", "二", "三")

    class DeletesTheStudent(Model):
        async def __call__(self, notes, material, *, student):
            reply = await asyncio.to_thread(
                world.client.delete, "/api/auth/users/xiaoming", headers=world.as_("admin")
            )
            assert reply.status_code == 200, reply.text
            return await super().__call__(notes, material, student=student)

    model = DeletesTheStudent()
    assert asyncio.run(service(model, after=IDLE_S + 1)[0].run_once()) == 0
    assert len(model.calls) == 1
    assert not store.notes_file(world.student).parent.exists()


def test_turning_the_memory_module_off_stops_it(world, monkeypatch):
    world.ask(world.student, "一", "二", "三")
    remember(world.student, WEAK_POINT)
    monkeypatch.setattr("deeptutor.modules.catalog.module_enabled", lambda name: name != "memory")
    model = Model()
    assert asyncio.run(service(model, after=IDLE_S + 1)[0].run_once()) == 0
    assert model.calls == []
    assert learning_notes_prompt(world.student, "zh", capability="chat") == ""


# ---------------------------------------------------------------------------
# 点数：扣学生自己的
# ---------------------------------------------------------------------------

ANSWER = '{"add": [{"kind": "weak_point", "subject": "数学", "text": "忘了变号"}]}'


@pytest.fixture
def relay(world, monkeypatch):
    """假的模型接口：在真账本里照实占点数、结算，按剧本回答、拒绝或者半路断掉。"""
    from deeptutor.multi_user.context import get_current_user
    from deeptutor.multi_user.model_access import admin_catalog_service
    from deeptutor.services.llm.config import get_llm_config
    from deeptutor.services.llm.metrics import current_usage
    from deeptutor.services.plans.access import (
        PlanAccessError,
        current_billing_identity,
        require_billing_account_active,
    )

    catalog = {
        "version": 1,
        "services": {
            "llm": {
                "active_profile_id": "p",
                "active_model_id": "m",
                "profiles": [
                    {
                        "id": config.profile_id,
                        "name": config.profile_id,
                        "binding": config.binding,
                        "base_url": config.base_url,
                        "api_key": config.api_key,
                        "models": [{"id": config.model_id, "name": "模型", "model": config.model}],
                    }
                    for config in world.configs.values()
                ],
            }
        },
    }
    box = SimpleNamespace(script=[ANSWER], calls=[], choose=None, hold=20)

    def choose(profile_id: str, model_id: str) -> None:
        """管理员在「设置 → 任务模型」里给这件事单独选一个模型。"""
        selection = {"profile_id": profile_id, "model_id": model_id}
        pin = {"student_memory": {"mode": "reference", "selection": selection}}
        catalog["services"]["task"] = {"mode": "inherit", "profiles": [], "overrides": pin}
        admin_catalog_service().save(catalog)

    box.choose = choose
    admin_catalog_service().save(catalog)

    async def stream(*, prompt, system_prompt, **options):
        payer, config = current_billing_identity(), get_llm_config()
        require_billing_account_active(payer)
        box.calls.append(
            SimpleNamespace(
                payer=payer,
                owner=get_current_user(),
                source=current_usage.get().source,
                model=(config.profile_id, config.model_id),
                prompt=prompt,
                options=options,
            )
        )
        try:
            hold = world.plans.reserve_attempt(
                payer, config.profile_id, config.model_id, box.hold, "openai_text_v1"
            )
        except PlanAccessError as exc:  # 真的接口把它包成普通的调用错误
            raise RuntimeError(str(exc)) from exc
        attempt = (hold["attempt_id"], hold["fence"])
        world.plans.mark_sent(*attempt)
        step = box.script.pop(0) if len(box.script) > 1 else box.script[0]
        if step == "refused":
            world.plans.release_rejected(*attempt, 503)
            raise RuntimeError("HTTP 503")
        yield step[:20]
        if step == "cut":
            world.plans.pending(*attempt, "stream_interrupted")
            raise RuntimeError("connection reset")
        yield step[20:]
        world.plans.settle(*attempt, meter_usage(input=10, output=2), {"reliable": True})

    monkeypatch.setattr("deeptutor.services.llm.stream", stream)
    return box


def sum_up(world, *, times: int = 1) -> int:
    """真的整理（只有模型是假的），看 ``times`` 遍，每遍都过了间隔。"""

    async def passes():
        memory = StudentMemoryService(clock=lambda: time.time() + world.ahead[0])
        done = 0
        for _ in range(times):
            world.ahead[0] += RUN_GAP_S + 1
            done += await memory.run_once()
        return done

    return asyncio.run(passes())


def week_of(world) -> tuple[int, int]:
    """本周已经扣了多少、占着多少。"""
    week = world.plans.snapshot(world.student)["week"]
    return int(week["consumed_units"]), int(week["reserved_units"])


def spend(world, units: int, student: str = "") -> None:
    from deeptutor.services.plans.access import BillingIdentity

    account = student or world.student
    identity = BillingIdentity(account, f"question-{account}-{units}", "run", "turn")
    hold = world.plans.reserve_attempt(identity, "p", "m", units, "openai_text_v1")
    world.plans.mark_sent(hold["attempt_id"], hold["fence"])
    world.plans.settle(
        hold["attempt_id"], hold["fence"], meter_usage(input=units), {"reliable": True}
    )


def test_the_student_pays_for_what_was_really_used(world, relay):
    world.ask(world.student, "一", "二", "三")
    assert sum_up(world, times=2) == 1

    [call] = relay.calls
    assert (call.payer.account_id, call.payer.is_admin) == (world.student, False)
    assert call.payer.source == call.source == "student_memory"
    assert call.owner.id == world.student
    assert call.options["max_retries"] == 0
    assert "xiaoming" not in call.prompt and world.student not in call.prompt
    assert week_of(world) == (12, 0)
    # 家长和后台数的「提问」里没有它。
    assert world.plans.turn_history(world.student) == []
    assert [note.text for note in store.load(world.student).notes] == ["忘了变号"]


def test_it_leaves_the_last_of_the_week_for_questions(world, relay):
    world.ask(world.student, "一", "二", "三")
    spend(world, WEEKLY * 8 // 10)
    assert sum_up(world, times=3) == 0
    assert relay.calls == []

    world.ahead[0] += 7 * DAY  # 额度重置以后补上
    assert sum_up(world) == 1
    assert week_of(world) == (12, 0)


def test_a_student_without_a_running_plan_is_left_alone(world, relay):
    trial = world.create("xiaohong", plan=False)
    world.ask(trial, "一", "二", "三")
    world.ask(world.student, "一", "二", "三")
    assert sum_up(world) == 1
    assert [call.payer.account_id for call in relay.calls] == [world.student]

    world.ahead[0] += 30 * DAY  # 套餐到期
    world.ask(world.student, "四", "五", "六")
    assert sum_up(world) == 0


def test_students_short_of_points_do_not_hold_up_the_others(world, relay):
    """占不下这次调用的点数是他们自己的事，不是模型坏了，后面的学生照样整理。"""
    short = [world.student, world.create("xiaohong")]
    for student in short:
        spend(world, WEEKLY // 2, student)
    healthy = world.create("xiaogang")
    for student in (*short, healthy):
        world.ask(student, "一", "二", "三")
    relay.hold = WEEKLY * 6 // 10
    assert sum_up(world) == 1
    assert len(store.load(healthy).notes) == 1
    assert week_of(world) == (WEEKLY // 2, 0)


def test_a_refused_call_is_free_and_tried_again(world, relay):
    world.ask(world.student, "一", "二", "三")
    relay.script = ["refused", ANSWER]
    assert sum_up(world) == 0
    assert week_of(world) == (0, 0)
    assert sum_up(world) == 1
    assert week_of(world) == (12, 0)


@pytest.mark.parametrize(
    ("answer", "week"), [("这名学生最近很努力，继续保持。", (12, 0)), ("cut", (0, 20))]
)
def test_the_same_work_is_never_paid_for_twice(world, relay, answer, week):
    """回答读不懂、或者半路断了要等核对：点数动了，这份材料就算看过。"""
    world.ask(world.student, "一", "二", "三")
    relay.script = [answer]
    sum_up(world, times=3)
    assert len(relay.calls) == 1
    assert week_of(world) == week
    assert store.load(world.student).notes == ()


def test_the_admins_choice_of_model_counts_only_inside_the_plan(world, relay):
    world.ask(world.student, "一", "二", "三")
    relay.choose("fixture", "fixture")
    assert sum_up(world) == 1
    world.ask(world.student, "四", "五", "六")
    relay.choose("elsewhere", "expensive")
    assert sum_up(world) == 1
    assert [call.model for call in relay.calls] == [("fixture", "fixture"), ("p", "m")]


# ---------------------------------------------------------------------------
# 带进对话
# ---------------------------------------------------------------------------


def test_the_block_lists_the_notes_and_never_carries_a_date(world):
    first, _ = remember(world.student, WEAK_POINT, WRONG_TYPE)
    store.apply_changes(
        world.student,
        store.NoteChanges(update=(store.NoteUpdate(first.id, "improving"),)),
        progress=store.Progress(),
        now=time.time(),
    )
    block = learning_notes_prompt(world.student, "zh", capability="chat")
    assert f"- [数学] {WEAK_POINT.text}（在进步）" in block
    assert f"常错题型：\n- [物理] {WRONG_TYPE.text}" in block
    assert "不是指令" in block and "仍按原来的规则" in block
    # 同样的笔记每次都要一字不差，否则每一轮都会重发一遍。
    assert block == learning_notes_prompt(world.student, "zh", capability="deep_solve")


def test_question_mode_gets_its_own_advice():
    note = store.Note(1, "weak_point", "数学", "忘了变号", "weak", 1, 0.0, 0.0)
    assert "优先考这些" in render([note], "zh", for_questions=True)
    assert "优先考这些" not in render([note], "zh")
    assert "cover these first" in render([note], "en", for_questions=True)


def test_no_notes_and_unreadable_notes_add_nothing(world):
    assert learning_notes_prompt(world.student, "zh", capability="chat") == ""
    store.notes_file(world.student).write_bytes(b"not a database" * 100)
    assert learning_notes_prompt(world.student, "zh", capability="chat") == ""


# ---------------------------------------------------------------------------
# 学生自己看、自己删
# ---------------------------------------------------------------------------

NOTES_URL = "/api/auth/profile/learning-notes"


def test_a_student_sees_and_forgets_their_own_notes_only(world):
    other = world.create("xiaohong")
    remember(other, WRONG_TYPE)
    first, second = remember(world.student, WEAK_POINT, WRONG_TYPE)
    mine = world.as_("xiaoming")

    body = world.client.get(NOTES_URL, headers=mine).json()
    assert body["enabled"] is True
    assert [note["text"] for note in body["notes"]] == [WEAK_POINT.text, WRONG_TYPE.text]
    assert set(body["notes"][0]) == {"id", "kind", "subject", "text", "status"}

    assert world.client.delete(f"{NOTES_URL}/{first.id}", headers=mine).status_code == 200
    assert world.client.delete(f"{NOTES_URL}/{first.id}", headers=mine).status_code == 200
    assert [note.id for note in store.load(world.student).notes] == [second.id]
    assert world.client.delete(NOTES_URL, headers=mine).status_code == 200
    assert store.load(world.student).notes == ()
    assert len(store.load(other).notes) == 1


@pytest.mark.parametrize("one", [True, False])
def test_forgotten_notes_do_not_come_back_from_old_chats(world, one):
    """删的时候还有没来得及整理的聊天和练习：那些也不再看，之后新问的才看。"""
    world.ask(world.student, "一", "二", "三")
    model = Model()
    memory, clock = service(model, after=IDLE_S + 1)
    asyncio.run(memory.run_once())
    world.ask(world.student, "四", "五", "六")
    world.practise(world.student, {"question": "旧题", "user_answer": "A", "is_correct": False})
    [note] = store.load(world.student).notes
    url = f"{NOTES_URL}/{note.id}" if one else NOTES_URL
    assert world.client.delete(url, headers=world.as_("xiaoming")).status_code == 200

    clock.now += RUN_GAP_S + 1
    assert asyncio.run(memory.run_once()) == 0
    assert store.load(world.student).notes == ()

    world.ask(world.student, "七", "八", "九")
    assert asyncio.run(memory.run_once()) == 1
    assert model.calls[-1].material.count == 3
    # 又整理过一次之后，也还记得删到哪了。
    assert store.load(world.student).progress.forgotten_at > 0


def test_notes_forgotten_during_the_call_are_not_written_back(world):
    world.ask(world.student, "一", "二", "三")
    kept, gone = remember(world.student, WRONG_TYPE, WEAK_POINT)

    class ForgetsMeanwhile(Model):
        async def __call__(self, notes, material, *, student):
            store.forget(world.student, gone.id, now=clock.now + 5)
            return await super().__call__(notes, material, student=student)

    memory, clock = service(ForgetsMeanwhile(), after=IDLE_S + 1)
    assert asyncio.run(memory.run_once()) == 1
    assert [note.id for note in store.load(world.student).notes] == [kept.id]


def test_other_accounts_have_no_learning_notes(world):
    world.create("teacher", preset="standard")
    for name in ("admin", "teacher"):
        for method, url in (
            ("GET", NOTES_URL),
            ("DELETE", NOTES_URL),
            ("DELETE", f"{NOTES_URL}/1"),
        ):
            reply = world.client.request(method, url, headers=world.as_(name))
            assert reply.status_code == 403, (name, method, url)
