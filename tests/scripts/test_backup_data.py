from __future__ import annotations

import importlib.util
import io
import os
from pathlib import Path
import sqlite3
import sys
import tarfile

import pytest


def _load_module():
    module_path = Path(__file__).resolve().parents[2] / "scripts" / "backup_data.py"
    spec = importlib.util.spec_from_file_location("backup_data_under_test", module_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
        return module
    finally:
        sys.modules.pop(spec.name, None)


@pytest.fixture()
def tool():
    return _load_module()


def _make_data_tree(root: Path) -> sqlite3.Connection:
    """造一棵像样的 data 目录；返回一个一直开着的写连接（让库留在 WAL 模式、-wal 里有未合并的事务）。"""
    (root / "system" / "auth").mkdir(parents=True)
    (root / "system" / "auth" / "users.json").write_text('{"admin": {}}', encoding="utf-8")
    (root / "system" / "auth" / "auth_secret").write_text("s3cret", encoding="utf-8")
    (root / "user" / "settings").mkdir(parents=True)
    (root / "user" / "settings" / "system.json").write_text("{}", encoding="utf-8")
    (root / "user" / "logs").mkdir()
    (root / "user" / "logs" / "app.log").write_text("noise", encoding="utf-8")
    (root / "redis").mkdir()
    (root / "redis" / "appendonly.aof").write_text("aof", encoding="utf-8")
    (root / "parse_cache").mkdir()
    (root / "parse_cache" / "x.json").write_text("{}", encoding="utf-8")
    (root / "system" / "grants").mkdir()
    (root / "system" / "grants" / ".u1.json.lock").write_text("", encoding="utf-8")
    (root / "empty_dir").mkdir()
    (root / "users" / "u1").mkdir(parents=True)
    (root / "users" / "u1" / "photo.jpg").write_bytes(b"\xff\xd8\xff" + os.urandom(2048))
    os.symlink("system/auth/users.json", root / "users-link")

    connection = sqlite3.connect(str(root / "system" / "plans.sqlite3"))
    connection.execute("PRAGMA journal_mode=WAL")
    connection.execute("PRAGMA wal_autocheckpoint=0")  # 保证最新写入还在 -wal 里
    connection.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, points INTEGER)")
    connection.executemany("INSERT INTO ledger (points) VALUES (?)", [(n,) for n in range(50)])
    connection.commit()
    return connection


def _names(archive: Path) -> set[str]:
    with tarfile.open(archive, "r:gz") as tar:
        return {member.name for member in tar.getmembers()}


def test_backup_takes_consistent_sqlite_snapshot_while_writer_is_open(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    writer = _make_data_tree(data)
    wal = data / "system" / "plans.sqlite3-wal"
    assert wal.exists() and wal.stat().st_size > 0, "前提：最新事务还留在 -wal 里"

    archive = tool.run_backup(data, tmp_path / "out", keep=14)

    restored = tool.run_restore(archive, tmp_path / "restore")
    copy = sqlite3.connect(str(restored / "system" / "plans.sqlite3"))
    try:
        assert copy.execute("SELECT COUNT(*), SUM(points) FROM ledger").fetchone() == (50, 1225)
    finally:
        copy.close()
        writer.close()
    # 只复制主库文件会丢掉 -wal 里的事务；备份里也不该另外带 -wal / -shm
    names = _names(archive)
    assert "data/system/plans.sqlite3" in names
    assert not [name for name in names if name.endswith(("-wal", "-shm"))]


def test_backup_skips_rebuildable_content_and_keeps_the_rest(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    writer = _make_data_tree(data)
    archive = tool.run_backup(data, tmp_path / "out", keep=14)
    writer.close()

    names = _names(archive)
    assert "data/system/auth/users.json" in names
    assert "data/system/auth/auth_secret" in names
    assert "data/users/u1/photo.jpg" in names
    assert "data/empty_dir" in names  # 空目录也要保留
    assert "data/users-link" in names  # 符号链接按链接保存
    assert not [name for name in names if "/logs" in name or name.startswith("data/redis")]
    assert not [name for name in names if "parse_cache" in name or name.endswith(".lock")]


def test_archive_is_private_and_has_manifest(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    _make_data_tree(data).close()
    archive = tool.run_backup(data, tmp_path / "out", keep=14)

    if os.name == "posix":
        assert archive.stat().st_mode & 0o777 == 0o600
    with tarfile.open(archive, "r:gz") as tar:
        manifest = tar.extractfile(tool.MANIFEST_NAME)
        assert manifest is not None
        text = manifest.read().decode("utf-8")
    assert '"sqlite"' in text and "system/plans.sqlite3" in text


def test_extra_exclude_patterns_apply(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    _make_data_tree(data).close()
    archive = tool.run_backup(data, tmp_path / "out", keep=14, extra_excludes=["users/*"])

    names = _names(archive)
    assert "data/users" in names
    assert "data/users/u1/photo.jpg" not in names


def test_backup_directory_inside_data_is_not_packed_into_itself(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    _make_data_tree(data).close()
    first = tool.run_backup(data, data / "my-backups", keep=14)
    os.utime(first, (1, 1))
    names = _names(first)

    assert not [name for name in names if "my-backups" in name]


def test_prune_keeps_newest_and_only_touches_backup_names(tool, tmp_path: Path) -> None:
    out = tmp_path / "out"
    out.mkdir()
    stamps = ["20261201-030000", "20261202-030000", "20261203-030000", "20261204-030000"]
    for stamp in stamps:
        (out / f"deeptutor-backup-{stamp}.tar.gz").write_bytes(b"x")
    keep_me = out / "notes.txt"
    keep_me.write_text("别删我", encoding="utf-8")
    other = out / "deeptutor-backup-latest.tar.gz"
    other.write_bytes(b"x")

    removed = tool.prune_old(out, keep=2)

    assert [path.name for path in removed] == [
        "deeptutor-backup-20261201-030000.tar.gz",
        "deeptutor-backup-20261202-030000.tar.gz",
    ]
    assert keep_me.exists() and other.exists()
    assert tool.prune_old(out, keep=0) == []


def test_verify_accepts_good_archive_and_rejects_truncated_one(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    _make_data_tree(data).close()
    archive = tool.run_backup(data, tmp_path / "out", keep=14)

    assert tool.main(["verify", str(archive)]) == 0

    broken = tmp_path / "broken.tar.gz"
    broken.write_bytes(archive.read_bytes()[: archive.stat().st_size // 2])
    assert tool.main(["verify", str(broken)]) == 1


def test_verify_rejects_archive_whose_sqlite_is_corrupt(tool, tmp_path: Path) -> None:
    good = tmp_path / "good.sqlite"
    connection = sqlite3.connect(str(good))
    connection.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    connection.executemany("INSERT INTO t (v) VALUES (?)", [("x" * 200,) for _ in range(200)])
    connection.commit()
    connection.close()
    raw = bytearray(good.read_bytes())
    raw[4096 : 4096 + 16] = (
        b"\xff" * 16
    )  # 保留文件头，弄坏第二页的 B 树页头（只改行内文字查不出来）

    archive = tmp_path / "corrupt.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        info = tarfile.TarInfo("data/system/plans.sqlite3")
        info.size = len(raw)
        tar.addfile(info, io.BytesIO(bytes(raw)))

    assert tool.main(["verify", str(archive)]) == 1


def test_restore_refuses_non_empty_target_and_unsafe_members(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    _make_data_tree(data).close()
    archive = tool.run_backup(data, tmp_path / "out", keep=14)

    target_parent = tmp_path / "restore"
    (target_parent / "data").mkdir(parents=True)
    (target_parent / "data" / "keep.txt").write_text("现有数据", encoding="utf-8")
    assert tool.main(["restore", str(archive), "--to", str(target_parent)]) == 1
    assert (target_parent / "data" / "keep.txt").read_text(encoding="utf-8") == "现有数据"

    evil = tmp_path / "evil.tar.gz"
    with tarfile.open(evil, "w:gz") as tar:
        info = tarfile.TarInfo("data/../../escape.txt")
        info.size = 3
        tar.addfile(info, io.BytesIO(b"bad"))
    assert tool.main(["restore", str(evil), "--to", str(tmp_path / "elsewhere")]) == 1
    assert not (tmp_path / "escape.txt").exists()

    linky = tmp_path / "linky.tar.gz"
    with tarfile.open(linky, "w:gz") as tar:
        info = tarfile.TarInfo("data/out")
        info.type = tarfile.SYMTYPE
        info.linkname = "../../etc"
        tar.addfile(info)
    assert tool.main(["verify", str(linky)]) == 1


def test_failed_snapshot_leaves_no_partial_archive(tool, tmp_path: Path) -> None:
    data = tmp_path / "data"
    data.mkdir()
    bad = data / "bad.db"
    bad.write_bytes(tool.SQLITE_MAGIC + b"\x00" * 200)  # 文件头像 SQLite，其实打不开
    out = tmp_path / "out"

    assert tool.main(["backup", "--data", str(data), "--out", str(out)]) == 1

    assert not [path for path in out.iterdir() if not path.name.startswith(".snap-")]


def test_backup_refuses_missing_data_dir(tool, tmp_path: Path, capsys) -> None:
    assert (
        tool.main(["backup", "--data", str(tmp_path / "nope"), "--out", str(tmp_path / "o")]) == 1
    )
    assert "找不到数据目录" in capsys.readouterr().err
