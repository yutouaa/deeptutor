"""服务器记录存在哪儿：``data/system/server-load/load.sqlite3``，和业务数据分开。

* 每 10 秒一条的明细留 7 天，每 5 分钟一条的汇总留 60 天，现场（``incidents``）留 90 天。
* 5 分钟的汇总每次都重写当前这一格，所以后端忽然没了也不缺最后几分钟。
* 这些记录丢了不影响使用：文件坏了就挪到一边重新开始，备份里也不带。
"""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from contextlib import closing, contextmanager
from dataclasses import dataclass
import json
import logging
import math
from pathlib import Path
import sqlite3
from typing import Any, Literal

logger = logging.getLogger(__name__)

IncidentKind = Literal["stall", "cpu", "memory", "disk", "restart"]

#: 明细多少秒一条、汇总多少秒一格。
DETAIL_SECONDS = 10
SLOT_SECONDS = 300

_DAY = 86_400
DETAIL_DAYS = 7
SLOT_DAYS = 60
INCIDENT_DAYS = 90
#: 现场最多留多少条，免得一直在卡时越攒越多。
MAX_INCIDENTS = 5_000

_SCHEMA = """
CREATE TABLE IF NOT EXISTS samples (
    span INTEGER NOT NULL, at REAL NOT NULL, worker TEXT NOT NULL, body TEXT NOT NULL,
    PRIMARY KEY (span, at, worker)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, worker TEXT NOT NULL,
    started_at REAL NOT NULL, ended_at REAL, times INTEGER NOT NULL, worst REAL NOT NULL,
    scene TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_incidents_started ON incidents(started_at);
CREATE TABLE IF NOT EXISTS runs (
    worker TEXT PRIMARY KEY, pid INTEGER NOT NULL, born REAL NOT NULL,
    started_at REAL NOT NULL, ended_at REAL
);
"""


@dataclass(frozen=True, slots=True)
class Sample:
    at: float
    worker: str
    body: dict[str, Any]


@dataclass(slots=True)
class Incident:
    """一次卡顿或异常。``worst`` 的单位看种类：停了几秒、CPU / 内存 / 磁盘用到百分之几。"""

    kind: IncidentKind
    worker: str
    started_at: float
    #: 空表示还没结束。
    ended_at: float | None
    worst: float
    scene: dict[str, Any]
    times: int = 1
    id: int | None = None


@dataclass(frozen=True, slots=True)
class Run:
    worker: str
    pid: int
    born: float
    started_at: float


def store_path() -> Path:
    from deeptutor.multi_user import paths

    return paths.SYSTEM_ROOT / "server-load" / "load.sqlite3"


class LoadStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._prepare()
        except sqlite3.DatabaseError as exc:
            if not _is_damaged(exc):
                raise
            self._start_over()

    def _start_over(self) -> None:
        """文件坏了：挪到一边，重新开始。"""
        logger.warning("The server load history is damaged; starting a new one", exc_info=True)
        self.path.replace(self.path.with_name("load.damaged.sqlite3"))
        for suffix in ("-wal", "-shm"):
            self.path.with_name(self.path.name + suffix).unlink(missing_ok=True)
        self._prepare()

    def _prepare(self) -> None:
        with closing(sqlite3.connect(self.path, timeout=5)) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(_SCHEMA)

    @contextmanager
    def _open(self) -> Iterator[sqlite3.Connection]:
        try:
            with closing(sqlite3.connect(self.path, timeout=5)) as db:
                db.row_factory = sqlite3.Row
                # 断电时丢最后几条没关系，换来不用每次都等磁盘写实。
                db.execute("PRAGMA synchronous=NORMAL")
                with db:
                    yield db
        except sqlite3.DatabaseError as exc:
            # 坏在中间的页上，打开时看不出来，用到才知道。这一次照样算失败，下一次就好了。
            if _is_damaged(exc):
                self._start_over()
            raise

    def keep_open(self) -> sqlite3.Connection:
        """记录期间一直开着的一个连接，用完由拿走的人关掉。

        每次写完就关的话，关的是最后一个连接：SQLite 会当场把日志并回主文件再删掉，
        写盘量是原来的好几倍。留着这一个，就攒到几兆才并一次。
        """
        db = sqlite3.connect(self.path, timeout=5)
        db.execute("SELECT 1 FROM runs LIMIT 1").fetchall()
        return db

    # ---- 写 ----

    def add(self, worker: str, at: float, detail: Mapping[str, Any], slot: Mapping[str, Any]):
        """一条明细，连同它所在的那 5 分钟到目前为止的汇总。"""
        rows = [
            (DETAIL_SECONDS, at, worker, _dump(detail)),
            (SLOT_SECONDS, at // SLOT_SECONDS * SLOT_SECONDS, worker, _dump(slot)),
        ]
        with self._open() as db:
            db.executemany("INSERT OR REPLACE INTO samples VALUES (?, ?, ?, ?)", rows)

    def save(self, incident: Incident) -> None:
        values = _values(incident)
        with self._open() as db:
            if incident.id is None:
                incident.id = db.execute(
                    "INSERT INTO incidents (kind, worker, started_at, ended_at, times, worst, scene)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?)",
                    values,
                ).lastrowid
            else:
                db.execute(
                    "UPDATE incidents SET kind=?, worker=?, started_at=?, ended_at=?, times=?, "
                    "worst=?, scene=? WHERE id=?",
                    (*values, incident.id),
                )

    def begin_run(self, run: Run) -> None:
        with self._open() as db:
            db.execute(
                "INSERT OR REPLACE INTO runs VALUES (?, ?, ?, ?, NULL)",
                (run.worker, run.pid, run.born, run.started_at),
            )

    def end_run(self, worker: str, at: float) -> bool:
        """记下这个进程结束了，没收尾的现场也在这一刻收尾。已经有人记过就返回假。"""
        with self._open() as db:
            ended = db.execute(
                "UPDATE runs SET ended_at=? WHERE worker=? AND ended_at IS NULL", (at, worker)
            ).rowcount
            db.execute(
                "UPDATE incidents SET ended_at=MAX(?, started_at) WHERE worker=? "
                "AND ended_at IS NULL",
                (at, worker),
            )
        return bool(ended)

    def save_restart(self, restart: Incident) -> None:
        """记一次重启。几个后端进程一起起来时，只有第一个记得上。"""
        with self._open() as db:
            db.execute(
                "INSERT INTO incidents (kind, worker, started_at, ended_at, times, worst, scene) "
                "SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS "
                "(SELECT 1 FROM incidents WHERE kind='restart' AND ended_at>?)",
                (*_values(restart), restart.started_at),
            )

    def leave_gap(self) -> None:
        """这次启动不记录。下次再开着时，不能把中间这段当成后端一直没在跑。"""
        with self._open() as db:
            db.execute("PRAGMA user_version=1")

    def take_gap(self) -> bool:
        with self._open() as db:
            left = db.execute("PRAGMA user_version").fetchone()[0]
            if left:
                db.execute("PRAGMA user_version=0")
        return bool(left)

    def prune(self, now: float) -> None:
        with self._open() as db:
            for span, days in ((DETAIL_SECONDS, DETAIL_DAYS), (SLOT_SECONDS, SLOT_DAYS)):
                db.execute("DELETE FROM samples WHERE span=? AND at<?", (span, now - days * _DAY))
            db.execute("DELETE FROM incidents WHERE started_at<?", (now - INCIDENT_DAYS * _DAY,))
            db.execute(
                "DELETE FROM incidents WHERE id <= "
                "(SELECT id FROM incidents ORDER BY id DESC LIMIT 1 OFFSET ?)",
                (MAX_INCIDENTS,),
            )
            db.execute("DELETE FROM runs WHERE ended_at<?", (now - INCIDENT_DAYS * _DAY,))

    # ---- 读 ----

    def open_runs(self) -> list[Run]:
        """没有记下「正常结束」的进程：还在跑的，和忽然没了的。"""
        with self._open() as db:
            rows = db.execute("SELECT * FROM runs WHERE ended_at IS NULL").fetchall()
        return [Run(row["worker"], row["pid"], row["born"], row["started_at"]) for row in rows]

    def last_sign(self, worker: str) -> float:
        """这个后端进程最后还有动静是什么时候：最后一条明细，或者没等到结果的那次停顿。"""
        with self._open() as db:
            return db.execute(
                "SELECT MAX(at) FROM ("
                "SELECT started_at AS at FROM runs WHERE worker=:worker UNION ALL "
                "SELECT MAX(at) FROM samples WHERE span=:span AND worker=:worker UNION ALL "
                "SELECT started_at + worst FROM incidents "
                "WHERE worker=:worker AND kind='stall' AND ended_at IS NULL)",
                {"worker": worker, "span": DETAIL_SECONDS},
            ).fetchone()[0]

    def last_run_end(self) -> float | None:
        with self._open() as db:
            return db.execute("SELECT MAX(ended_at) FROM runs").fetchone()[0]

    def spans(self) -> dict[str, tuple[float, float]]:
        """每个后端进程从什么时候跑到什么时候；还在跑的、不知道什么时候没的是无穷。"""
        with self._open() as db:
            rows = db.execute("SELECT worker, started_at, ended_at FROM runs").fetchall()
        return {
            row["worker"]: (
                row["started_at"],
                math.inf if row["ended_at"] is None else row["ended_at"],
            )
            for row in rows
        }

    def samples(self, span: int, start: float, end: float) -> list[Sample]:
        with self._open() as db:
            rows = db.execute(
                "SELECT at, worker, body FROM samples WHERE span=? AND at>=? AND at<=? ORDER BY at",
                (span, start, end),
            ).fetchall()
        return [_sample(row) for row in rows]

    def last_sample(self, worker: str | None = None) -> Sample | None:
        with self._open() as db:
            row = db.execute(
                "SELECT at, worker, body FROM samples WHERE span=? AND (? IS NULL OR worker=?) "
                "ORDER BY at DESC LIMIT 1",
                (DETAIL_SECONDS, worker, worker),
            ).fetchone()
        return None if row is None else _sample(row)

    def recording_since(self) -> float | None:
        # 分开问才用得上主键，不然每次都要把几十兆的明细从头读到尾。
        with self._open() as db:
            first = [
                db.execute("SELECT MIN(at) FROM samples WHERE span=?", (span,)).fetchone()[0]
                for span in (SLOT_SECONDS, DETAIL_SECONDS)
            ]
        return min((at for at in first if at is not None), default=None)

    def incidents(self, start: float, end: float, limit: int) -> list[Incident]:
        """这段时间里发生的（含之前开始、还没完的），最近的在前。"""
        with self._open() as db:
            rows = db.execute(
                "SELECT * FROM incidents WHERE started_at<=? AND COALESCE(ended_at, ?)>=? "
                "ORDER BY started_at DESC, id DESC LIMIT ?",
                (end, end, start, limit),
            ).fetchall()
        return [_incident(row) for row in rows]

    def count_incidents(self, start: float, end: float) -> int:
        with self._open() as db:
            return db.execute(
                "SELECT COUNT(*) FROM incidents WHERE started_at<=? AND COALESCE(ended_at, ?)>=?",
                (end, end, start),
            ).fetchone()[0]

    def incident(self, incident_id: int) -> Incident | None:
        with self._open() as db:
            row = db.execute("SELECT * FROM incidents WHERE id=?", (incident_id,)).fetchone()
        return None if row is None else _incident(row)


def _is_damaged(exc: sqlite3.DatabaseError) -> bool:
    code = getattr(exc, "sqlite_errorcode", 0) & 0xFF
    return code in {sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB}


def _dump(body: Mapping[str, Any]) -> str:
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


def _values(incident: Incident) -> tuple[Any, ...]:
    return (
        incident.kind,
        incident.worker,
        incident.started_at,
        incident.ended_at,
        incident.times,
        incident.worst,
        _dump(incident.scene),
    )


def _sample(row: sqlite3.Row) -> Sample:
    return Sample(row["at"], row["worker"], json.loads(row["body"]))


def _incident(row: sqlite3.Row) -> Incident:
    return Incident(
        id=row["id"],
        kind=row["kind"],
        worker=row["worker"],
        started_at=row["started_at"],
        ended_at=row["ended_at"],
        times=row["times"],
        worst=row["worst"],
        scene=json.loads(row["scene"]),
    )


__all__ = [
    "DETAIL_DAYS",
    "DETAIL_SECONDS",
    "INCIDENT_DAYS",
    "MAX_INCIDENTS",
    "SLOT_DAYS",
    "SLOT_SECONDS",
    "Incident",
    "IncidentKind",
    "LoadStore",
    "Run",
    "Sample",
    "store_path",
]
