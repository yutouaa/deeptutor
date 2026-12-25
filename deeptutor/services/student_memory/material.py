"""整理笔记要看的材料：上次整理之后，学生问了什么、练习题做得怎么样。

只读打开学生自己的聊天库。材料里只取文字，照片不看（照片里的题，AI 的回答里通常已经复述）；
学生已经删掉的对话不看。
"""

from __future__ import annotations

from collections.abc import Iterable
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime
import json
from pathlib import Path
import sqlite3

from deeptutor.services.student_memory.store import Progress
from deeptutor.services.study_summary import CHAT_SAVED_TYPE, practice_result
from deeptutor.services.wechat.messages import LOCAL_TZ

#: 第一次整理时最多往前看这么久，更早的学习情况已经过时了。
HISTORY_S = 30 * 86400.0
#: 一次最多看这么多字，超出的从旧的开始不看：控制每次整理的花费。
MAX_CHARS = 12_000
_MAX_ROWS = 80
_STUDENT_CHARS = 400
_ANSWER_CHARS = 500
_QUESTION_CHARS = 300

#: 出题模式的对话只是「给我出五道题」和题目本身，做得怎么样看练习记录。
_QUIZ_MODE = "deep_question"
_MODE_LABELS = {"deep_solve": "解题"}


@dataclass(frozen=True, slots=True)
class Material:
    #: 一条一段，按时间先后。
    entries: tuple[str, ...]
    #: 新的提问和练习一共几条（包括因为太长没放进 ``entries`` 的）。
    count: int
    #: 最近一条是什么时候。
    last_at: float
    message_cursor: int
    quiz_cursor: float


def _clip(value: object, limit: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else f"{text[:limit]}…"


def _day(stamp: float) -> str:
    moment = datetime.fromtimestamp(stamp, LOCAL_TZ)
    return f"{moment.month}月{moment.day}日"


def _chosen(answer: object, options_json: object) -> str:
    """选择题的答案只是「B」，带上选项的内容才看得出错在哪。"""
    text = _clip(answer, _QUESTION_CHARS)
    try:
        options = json.loads(str(options_json or "{}"))
    except ValueError:
        return text
    option = options.get(text) if isinstance(options, dict) else None
    return f"{text}（{_clip(option, 120)}）" if option else text


def _turn_entry(row: sqlite3.Row) -> str:
    photo = "（附了照片）" if str(row["attachments_json"] or "") not in {"", "[]"} else ""
    return (
        f"[{_day(row['created_at'])} {_MODE_LABELS.get(row['capability'], '问答')}]\n"
        f"学生{photo}：{_clip(row['question'], _STUDENT_CHARS)}\n"
        f"AI：{_clip(row['answer'], _ANSWER_CHARS)}"
    )


def _practice_entry(row: sqlite3.Row) -> str | None:
    head = f"[{_day(row['created_at'])} "
    question = _clip(row["question"], _QUESTION_CHARS)
    if row["question_type"] == CHAT_SAVED_TYPE:
        return f"{head}学生把这道题收进了错题本]\n题目：{question}"
    right = practice_result(row)
    if right is None:
        return None
    outcome = ("先错，看过答案后改对" if row["answer_changed"] else "独立做对") if right else "做错"
    lines = [
        f"{head}练习题 {outcome}]",
        f"题型：{_clip(row['question_type'], 40)}",
        f"题目：{question}",
    ]
    if outcome != "独立做对":
        lines.append(f"学生的答案：{_chosen(row['user_answer'], row['options_json'])}")
        lines.append(f"正确答案：{_chosen(row['correct_answer'], row['options_json'])}")
    return "\n".join(lines)


def _newest_that_fit(entries: Iterable[tuple[float, str]]) -> tuple[str, ...]:
    kept: list[str] = []
    room = MAX_CHARS
    for _, entry in sorted(entries, reverse=True):
        if len(entry) > room:
            break
        room -= len(entry)
        kept.append(entry)
    return tuple(reversed(kept))


def collect(db_path: Path, since: Progress, now: float) -> Material | None:
    """上次整理之后的新材料；一条都没有是 ``None``。聊天库读不了抛 ``sqlite3.Error``。"""
    if not db_path.exists():
        return None
    oldest = max(now - HISTORY_S, since.forgotten_at)
    uri = f"{db_path.resolve().as_uri()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as db:
        db.row_factory = sqlite3.Row
        turns = db.execute(
            "SELECT a.id, a.parent_message_id, a.capability, a.created_at, a.content AS answer, "
            "u.content AS question, u.attachments_json "
            "FROM messages a JOIN messages u ON u.id = a.parent_message_id "
            "JOIN sessions s ON s.id = a.session_id "
            "WHERE a.role = 'assistant' AND u.role = 'user' AND a.id > ? AND u.created_at >= ? "
            "AND s.deleted_at IS NULL ORDER BY a.id DESC LIMIT ?",
            (since.message_cursor, oldest, _MAX_ROWS),
        ).fetchall()
        # 按第一次交上来的时间算，不按最后改动：重新打开做完的练习、标「已掌握」都会改到
        # ``updated_at``，按它算会把旧题当成今天又做错一遍，还再扣一次点数。
        practice = db.execute(
            "SELECT n.* FROM notebook_entries n LEFT JOIN sessions s ON s.id = n.session_id "
            "WHERE n.source = 'deep_question' AND n.created_at > ? AND n.created_at >= ? "
            "AND s.deleted_at IS NULL ORDER BY n.created_at DESC LIMIT ?",
            (since.quiz_cursor, oldest, _MAX_ROWS),
        ).fetchall()

    entries: list[tuple[float, str]] = []
    answered: set[int] = set()
    for row in turns:
        # 重新生成过的回答，同一个问题只算最新的那次。
        if row["capability"] == _QUIZ_MODE or row["parent_message_id"] in answered:
            continue
        answered.add(row["parent_message_id"])
        entries.append((row["created_at"], _turn_entry(row)))
    for row in practice:
        entry = _practice_entry(row)
        if entry:
            entries.append((row["created_at"], entry))
    if not entries:
        return None
    return Material(
        entries=_newest_that_fit(entries),
        count=len(entries),
        last_at=max(stamp for stamp, _ in entries),
        message_cursor=max([since.message_cursor, *(row["id"] for row in turns)]),
        quiz_cursor=max([since.quiz_cursor, *(row["created_at"] for row in practice)]),
    )


__all__ = ["HISTORY_S", "MAX_CHARS", "Material", "collect"]
