"""一个学生的学习笔记：``<学生目录>/memory/learning_notes.sqlite3``。

写的人有两个：后台整理和学生自己（账号页删一条、全部清掉），可能不在同一个进程里，所以用 SQLite
的事务，不自己写文件锁。编号只增不重用：学生删掉的那条，整理结果里再提到也找不回来。

目录不在时不会去建：账号正在被删，或者学生还没用过，都不该凭空多出一个目录。
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass, field
from pathlib import Path
import sqlite3

FILE_NAME = "learning_notes.sqlite3"

WEAK_POINT = "weak_point"
QUESTION_TYPE = "question_type"
KINDS = (WEAK_POINT, QUESTION_TYPE)

WEAK = "weak"
IMPROVING = "improving"
STATUSES = (WEAK, IMPROVING)

#: 每个问答都会带上这些笔记，条数就是每次多花的字数。
MAX_NOTES = 12
#: 这么久没再出现的不再带进对话，下次整理时删掉。
FORGET_AFTER_S = 90 * 86400.0

_SCHEMA = """
CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL,
    times INTEGER NOT NULL,
    first_seen REAL NOT NULL,
    last_seen REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    message_cursor INTEGER NOT NULL,
    quiz_cursor REAL NOT NULL,
    ran_at REAL NOT NULL,
    forgotten_at REAL NOT NULL DEFAULT 0
);
"""


@dataclass(frozen=True, slots=True)
class Note:
    id: int
    kind: str
    subject: str
    text: str
    status: str
    times: int
    first_seen: float
    last_seen: float


@dataclass(frozen=True, slots=True)
class NewNote:
    kind: str
    subject: str
    text: str


@dataclass(frozen=True, slots=True)
class NoteUpdate:
    """同一件事又出现了一次；``text`` 为空就是写法不变。"""

    id: int
    status: str
    text: str = ""


@dataclass(frozen=True, slots=True)
class NoteChanges:
    add: tuple[NewNote, ...] = ()
    update: tuple[NoteUpdate, ...] = ()
    remove: tuple[int, ...] = ()


@dataclass(frozen=True, slots=True)
class Progress:
    """整理到哪了：聊天看到第几条消息，练习看到什么时候，上次什么时候整理的。

    ``forgotten_at`` 是学生上次删笔记的时间，只由删除来写：比它早的聊天和练习不再看，
    不然没来得及整理的那几条会把刚删掉的又写回来。
    """

    message_cursor: int = 0
    quiz_cursor: float = 0.0
    ran_at: float = 0.0
    forgotten_at: float = 0.0


@dataclass(frozen=True, slots=True)
class Notebook:
    notes: tuple[Note, ...] = ()
    progress: Progress = field(default_factory=Progress)


def notes_file(student_id: str) -> Path:
    from deeptutor.multi_user.paths import get_path_service_for_scope, scope_for_user

    scope = scope_for_user(student_id, is_admin=False)
    return get_path_service_for_scope(scope).get_memory_dir() / FILE_NAME


@contextmanager
def _writing(path: Path) -> Iterator[sqlite3.Connection]:
    with closing(sqlite3.connect(path, timeout=5.0, isolation_level=None)) as db:
        db.row_factory = sqlite3.Row
        db.executescript(_SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        try:
            yield db
        except BaseException:
            db.execute("ROLLBACK")
            raise
        db.execute("COMMIT")


def load(student_id: str) -> Notebook:
    """还没整理过就是空的；文件坏了抛 ``sqlite3.Error``，由调用方决定怎么办。"""
    path = notes_file(student_id)
    if not path.exists():
        return Notebook()
    uri = f"{path.resolve().as_uri()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as db:
        db.row_factory = sqlite3.Row
        notes = tuple(
            Note(**dict(row)) for row in db.execute("SELECT * FROM notes ORDER BY id").fetchall()
        )
        row = db.execute(
            "SELECT message_cursor, quiz_cursor, ran_at, forgotten_at FROM progress"
        ).fetchone()
    return Notebook(notes, Progress(**dict(row)) if row else Progress())


def current_notes(student_id: str, now: float) -> tuple[Note, ...]:
    """现在还算数的笔记：太久没出现的不算。"""
    return tuple(note for note in load(student_id).notes if now - note.last_seen <= FORGET_AFTER_S)


def apply_changes(
    student_id: str, changes: NoteChanges, *, progress: Progress, now: float
) -> tuple[Note, ...]:
    """把一次整理的结果并进笔记，同时记下整理到哪了，两件事一起成或一起不成。

    ``progress.ran_at`` 是这次整理开始的时间：开始之后学生删过笔记，就不再往里加新的。
    """
    with _writing(notes_file(student_id)) as db:
        for note_id in changes.remove:
            db.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        for change in changes.update:
            db.execute(
                "UPDATE notes SET status = ?, text = CASE WHEN ? = '' THEN text ELSE ? END, "
                "times = times + 1, last_seen = ? WHERE id = ?",
                (change.status, change.text, change.text, now, change.id),
            )
        forgotten = db.execute(
            "SELECT 1 FROM progress WHERE forgotten_at > ?", (progress.ran_at,)
        ).fetchone()
        for note in () if forgotten else changes.add:
            seen = db.execute(
                "UPDATE notes SET status = ?, times = times + 1, last_seen = ? "
                "WHERE kind = ? AND text = ?",
                (WEAK, now, note.kind, note.text),
            )
            if not seen.rowcount:
                db.execute(
                    "INSERT INTO notes "
                    "(kind, subject, text, status, times, first_seen, last_seen) "
                    "VALUES (?, ?, ?, ?, 1, ?, ?)",
                    (note.kind, note.subject, note.text, WEAK, now, now),
                )
        db.execute("DELETE FROM notes WHERE last_seen < ?", (now - FORGET_AFTER_S,))
        # 超出条数时先放掉在进步的，再放掉最久没出现的。
        db.execute(
            "DELETE FROM notes WHERE id NOT IN ("
            "SELECT id FROM notes ORDER BY status = ? DESC, last_seen DESC, times DESC, id DESC "
            "LIMIT ?)",
            (WEAK, MAX_NOTES),
        )
        db.execute(
            "INSERT INTO progress (id, message_cursor, quiz_cursor, ran_at) VALUES (1, ?, ?, ?) "
            "ON CONFLICT (id) DO UPDATE SET message_cursor = excluded.message_cursor, "
            "quiz_cursor = excluded.quiz_cursor, ran_at = excluded.ran_at",
            (progress.message_cursor, progress.quiz_cursor, progress.ran_at),
        )
        rows = db.execute("SELECT * FROM notes ORDER BY id").fetchall()
    return tuple(Note(**dict(row)) for row in rows)


def forget(student_id: str, note_id: int | None = None, *, now: float) -> None:
    """学生删掉一条，不给编号就是全部。

    在这之前的聊天和练习以后都不再看，删掉的不会从里面又整理出来（没删的那几条照旧留着）。
    """
    path = notes_file(student_id)
    if not path.exists():
        return
    with _writing(path) as db:
        db.execute("DELETE FROM notes WHERE ? IS NULL OR id = ?", (note_id, note_id))
        db.execute(
            "INSERT INTO progress VALUES (1, 0, 0, 0, ?) "
            "ON CONFLICT (id) DO UPDATE SET forgotten_at = excluded.forgotten_at",
            (now,),
        )


__all__ = [
    "FILE_NAME",
    "FORGET_AFTER_S",
    "IMPROVING",
    "KINDS",
    "MAX_NOTES",
    "QUESTION_TYPE",
    "STATUSES",
    "WEAK",
    "WEAK_POINT",
    "NewNote",
    "Note",
    "NoteChanges",
    "NoteUpdate",
    "Notebook",
    "Progress",
    "apply_changes",
    "current_notes",
    "forget",
    "load",
    "notes_file",
]
