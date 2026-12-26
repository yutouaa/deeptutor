"""后台整理：隔几分钟看一遍，哪个学生攒够了新材料又歇下来了，就给他整理一次。

只在后台领导进程里跑（``api/main.py`` 把 ``start`` / ``stop`` 接到领导进程的回调上），一个一个来，
不和学生抢模型。整理到哪了记在学生自己的笔记文件里，进程重启不会重做；只有「刚失败过，先别试」
记在内存里。
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Sequence
import contextlib
import logging
import time

from deeptutor.multi_user.models import CurrentUser
from deeptutor.services.student_memory import store
from deeptutor.services.student_memory.distill import distill
from deeptutor.services.student_memory.material import Material, collect

logger = logging.getLogger(__name__)

#: 多久看一遍。
INTERVAL_S = 300.0
#: 最近一次提问过去这么久才整理：学生还在一问一答时，材料还没完。
IDLE_S = 30 * 60.0
#: 攒够这么多条新的提问或练习才值得调一次模型。
MIN_NEW = 3
#: 同一个学生两次整理至少隔这么久；没整理成也隔这么久再试。
RUN_GAP_S = 6 * 3600.0
#: 花的是学生的点数：本周额度剩不到这么多就先不整理，留给他提问，等额度重置后再补上。
KEEP_FOR_QUESTIONS = 0.2
#: 连着这么多次没调通，多半是模型那边出了问题，先不试别的学生：断线的每一次都占着那个学生的点数。
_GIVE_UP_AFTER = 2
#: 停这么久再看。
_PAUSE_S = 3600.0

Distill = Callable[..., Awaitable[store.NoteChanges | None]]


def _students() -> list[CurrentUser]:
    """没停用的学生账号，带着各自的身份（后台没有登录态，从账号记录重建）。"""
    from deeptutor.multi_user.identity import list_user_info
    from deeptutor.multi_user.paths import scope_for_user
    from deeptutor.multi_user.student_access import STUDENT_PRESET

    return [
        CurrentUser(
            info["id"], info["username"], "user", scope_for_user(info["id"], is_admin=False)
        )
        for info in list_user_info()
        if info["preset"] == STUDENT_PRESET and info["role"] != "admin" and not info["disabled"]
    ]


def _can_afford(student_id: str) -> bool:
    """套餐在用，而且本周额度还宽裕。"""
    from deeptutor.services.plans.store import get_plan_store

    snapshot = get_plan_store().snapshot(student_id)
    week = snapshot["week"]
    left = int(snapshot["totals"]["normal_available_units"])
    return week is not None and left > int(week["limit_units"]) * KEEP_FOR_QUESTIONS


def _due(student_id: str, now: float) -> tuple[store.Notebook, Material] | None:
    """这个学生现在该不该整理；该的话把笔记和材料一起给出来。"""
    from deeptutor.services.study_summary import student_chat_db

    notebook = store.load(student_id)
    if now - notebook.progress.ran_at < RUN_GAP_S:
        return None
    if not _can_afford(student_id):
        return None
    material = collect(student_chat_db(student_id), notebook.progress, now)
    if material is None or material.count < MIN_NEW or now - material.last_at < IDLE_S:
        return None
    return notebook, material


def _save(
    student_id: str, changes: store.NoteChanges, material: Material, now: float
) -> Sequence[store.Note] | None:
    """整理期间账号被删或停用了就不写；``None`` 表示没写。"""
    if all(student.id != student_id for student in _students()):
        return None
    progress = store.Progress(material.message_cursor, material.quiz_cursor, now)
    return store.apply_changes(student_id, changes, progress=progress, now=now)


class StudentMemoryService:
    def __init__(
        self,
        *,
        interval_s: float = INTERVAL_S,
        clock: Callable[[], float] = time.time,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        distiller: Distill = distill,
    ) -> None:
        self._interval_s = interval_s
        self._clock = clock
        self._sleep = sleep
        self._distill = distiller
        self._not_before: dict[str, float] = {}
        self._paused_until = 0.0
        self._task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run(), name="student-memory")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task

    async def _run(self) -> None:
        while True:
            await self._sleep(self._interval_s)
            try:
                await self.run_once()
            except Exception:
                logger.exception("Student memory pass failed")

    async def run_once(self) -> int:
        """看一遍所有学生，返回整理了几个。"""
        from deeptutor.modules.catalog import module_enabled
        from deeptutor.services.plans.access import PlanAccessError

        if not module_enabled("memory") or self._clock() < self._paused_until:
            return 0
        done = failures = 0
        for student in await asyncio.to_thread(_students):
            student_id = student.id
            now = self._clock()
            if now < self._not_before.get(student_id, 0.0):
                continue
            try:
                due = await asyncio.to_thread(_due, student_id, now)
            except Exception:  # 这个学生的库或套餐读不了，和别人无关
                logger.warning("Could not read the chats or plan of %s", student_id, exc_info=True)
                self._not_before[student_id] = now + RUN_GAP_S
                continue
            if due is None:
                continue
            notebook, material = due
            # 先记下，后面不管哪一步出错，这个学生都过几个小时再试。
            self._not_before[student_id] = now + RUN_GAP_S
            try:
                changes = await self._distill(notebook.notes, material, student=student)
                # ``None`` 是半路断了：没整理成，但动了点数，材料照样算看过。
                failures = failures + 1 if changes is None else 0
                notes = await asyncio.to_thread(
                    _save, student_id, changes or store.NoteChanges(), material, now
                )
            except PlanAccessError as exc:  # 他的套餐不让这次调用发出去，和模型、和别人无关
                logger.info("No learning notes for %s: %s", student_id, exc)
                continue
            except Exception:
                logger.warning("Could not update the notes of %s", student_id, exc_info=True)
                failures += 1
                changes = None
            if changes is None:
                if failures >= _GIVE_UP_AFTER:
                    self._paused_until = now + _PAUSE_S
                    break
                continue
            self._not_before.pop(student_id, None)
            if notes is None:
                continue
            done += 1
            logger.info(
                "Learning notes of %s updated: %d new items (%d shown to the model), %d notes",
                student_id,
                material.count,
                len(material.entries),
                len(notes),
            )
        return done


__all__ = [
    "IDLE_S",
    "INTERVAL_S",
    "KEEP_FOR_QUESTIONS",
    "MIN_NEW",
    "RUN_GAP_S",
    "StudentMemoryService",
]
