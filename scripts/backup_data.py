#!/usr/bin/env python3
"""备份、校验、恢复 DeepTutor 的 data 目录（学生版上线用，只依赖标准库）。

三个子命令（在服务器宿主机上运行，账号要能读 data/，通常是 root）：

    python3 scripts/backup_data.py backup  --data ./data --out /var/backups/deeptutor --keep 14
    python3 scripts/backup_data.py verify  /var/backups/deeptutor/deeptutor-backup-20261212-033000.tar.gz
    python3 scripts/backup_data.py restore /var/backups/deeptutor/deeptutor-backup-20261212-033000.tar.gz --to /srv/deeptutor

要点：
- 服务不用停。SQLite 文件（套餐账本 plans.sqlite3、对话库 chat_history.db 等）不直接复制：
  直接复制正在写入的库，会丢掉还留在 -wal 里的最新事务。这里用 SQLite 自带的在线备份接口
  取一致快照，并对每份快照做完整性检查；检查不过就整次备份作废、退出码非 0。
- 其余文件原样打包。日志、解析缓存、redis、*.lock 等可重建的内容默认不进包（--exclude 可再加）。
- 备份包里有登录密钥（system/auth/auth_secret）、模型厂商密钥和学生的对话与照片，等同机密：
  文件权限 600；要拷到另一台机器或私有对象存储，别和服务放在同一块盘上；上传前建议再加密。
- restore 只会解到一个新位置（<--to>/data），目标已有数据就拒绝，不会覆盖；
  真正恢复时先停服务、把坏掉的 data 挪走，再用它解开，详见 openspec/student-deploy-runbook.md。
"""

from __future__ import annotations

import argparse
from datetime import datetime
import fnmatch
import gzip
import io
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil
import sqlite3
import sys
import tarfile
import tempfile
from typing import Iterator, List, Optional, Sequence, Tuple
from urllib.parse import quote

SQLITE_MAGIC = b"SQLite format 3\x00"
ARCHIVE_ROOT = "data"
MANIFEST_NAME = "deeptutor-backup-manifest.json"
ARCHIVE_RE = re.compile(r"^deeptutor-backup-\d{8}-\d{6}\.tar\.gz$")
SQLITE_SIDE_SUFFIXES = ("-wal", "-shm", "-journal")
# 不超过这个大小的文件整份读进内存再写入包里：文件正好被改写时最多读到新旧混合的内容，
# 不会把 tar 流写坏。更大的文件（照片、知识库）几乎不会被原地改写，直接流式写入。
SMALL_FILE_BYTES = 8 * 1024 * 1024

# 这些都是可以重建或不是业务数据的东西。路径相对 data/，用 fnmatch 匹配（* 能跨斜杠）。
DEFAULT_EXCLUDES: Tuple[str, ...] = (
    "redis",  # Redis 协调状态（AOF）：运行时中转，不是业务数据
    "redis/*",
    "backups",  # 备份目录万一放在 data/ 里，别把备份装进备份
    "backups/*",
    "parse_cache",  # 文档解析缓存，可重建
    "parse_cache/*",
    "system/server-load",  # 服务器 CPU、内存的记录：排查用，不是业务数据
    "system/server-load/*",
    "logs",  # 应用日志（data/user/logs 等）
    "logs/*",
    "*/logs",
    "*/logs/*",
    "__pycache__",
    "*/__pycache__",
    "*/__pycache__/*",
    "*.lock",  # 文件锁，用到时会重新创建
    "*.tmp",
    "*.pid",
    "*.sock",
)

# 缺了通常说明备份的不是生产数据目录。只警告，不算失败。
EXPECTED_FILES: Tuple[Tuple[str, str], ...] = (
    ("system/auth/users.json", "学生与管理员账号"),
    ("system/auth/auth_secret", "登录令牌密钥"),
)
LEDGER_FILE = "system/plans.sqlite3"


class BackupError(Exception):
    """备份、校验或恢复失败；消息直接给运维看。"""


# ---------------------------------------------------------------------------
# 目录遍历
# ---------------------------------------------------------------------------


def is_excluded(rel: str, patterns: Sequence[str]) -> bool:
    return any(fnmatch.fnmatchcase(rel, pattern) for pattern in patterns)


def iter_entries(
    directory: Path, rel_prefix: str, excludes: Sequence[str]
) -> Iterator[Tuple[Path, str, str]]:
    """按名字排序逐个产出 (磁盘路径, 包内相对路径, 类型)；类型是 dir / file / link / other。"""
    try:
        with os.scandir(directory) as scan:
            entries = sorted(scan, key=lambda item: item.name)
    except PermissionError as exc:
        raise BackupError(
            f"没有权限读 {directory}：请用 root 运行，或用拥有 data/ 的账号（容器里的 deeptutor，"
            "默认 uid 1000）运行。"
        ) from exc
    except OSError as exc:
        raise BackupError(f"读不了目录 {directory}：{exc}") from exc
    for entry in entries:
        rel = f"{rel_prefix}{entry.name}"
        if is_excluded(rel, excludes):
            continue
        path = Path(entry.path)
        if entry.is_symlink():
            yield path, rel, "link"
        elif entry.is_dir(follow_symlinks=False):
            yield path, rel, "dir"
            yield from iter_entries(path, rel + "/", excludes)
        elif entry.is_file(follow_symlinks=False):
            yield path, rel, "file"
        else:
            yield path, rel, "other"


def is_sqlite_file(path: Path) -> bool:
    try:
        with path.open("rb") as handle:
            return handle.read(len(SQLITE_MAGIC)) == SQLITE_MAGIC
    except OSError:
        return False


def is_sqlite_companion(path: Path) -> bool:
    """-wal / -shm / -journal：主库的快照里已经含有它们的内容，不用另外打包。"""
    for suffix in SQLITE_SIDE_SUFFIXES:
        if path.name.endswith(suffix):
            main = path.with_name(path.name[: -len(suffix)])
            return main.is_file() and is_sqlite_file(main)
    return False


# ---------------------------------------------------------------------------
# SQLite 一致快照
# ---------------------------------------------------------------------------


def integrity_problem(database: Path) -> Optional[str]:
    """完整性检查通过返回 None，否则返回原因。"""
    try:
        connection = sqlite3.connect(str(database))
        try:
            rows = connection.execute("PRAGMA integrity_check").fetchall()
        finally:
            connection.close()
    except sqlite3.Error as exc:
        return str(exc)
    if len(rows) == 1 and rows[0][0] == "ok":
        return None
    return "; ".join(str(row[0]) for row in rows[:3])


def snapshot_sqlite(source: Path, target: Path) -> None:
    """用 SQLite 在线备份接口把 source 的一致快照写到 target，并做完整性检查。"""
    uri = "file:" + quote(str(source.resolve())) + "?mode=ro"
    try:
        reader = sqlite3.connect(uri, uri=True, timeout=30)
    except sqlite3.Error:
        # 极少数环境下只读方式打不开 WAL 库（目录不可写且没有 -shm）；退回普通方式，仍只读数据。
        reader = sqlite3.connect(str(source), timeout=30)
    try:
        writer = sqlite3.connect(str(target))
        try:
            reader.backup(writer)
        finally:
            writer.close()
    except sqlite3.Error as exc:
        raise BackupError(f"SQLite 快照失败：{source}（{exc}）") from exc
    finally:
        reader.close()
    problem = integrity_problem(target)
    if problem:
        raise BackupError(
            f"SQLite 完整性检查没通过：{source}（{problem}）。数据库可能已损坏，本次备份作废。"
        )


# ---------------------------------------------------------------------------
# 备份
# ---------------------------------------------------------------------------


def add_plain_file(tar: tarfile.TarFile, path: Path, arcname: str) -> int:
    """原样放进包里，返回写入的字节数。"""
    info = tar.gettarinfo(str(path), arcname)
    try:
        with path.open("rb") as handle:
            if info.size <= SMALL_FILE_BYTES:
                data = handle.read()
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
            else:
                tar.addfile(info, handle)
    except FileNotFoundError:
        raise
    except OSError as exc:  # 大文件读到一半变短：tar 流已经写了半截，只能整次作废
        raise BackupError(f"打包时文件被改动，备份作废：{path}（{exc}）") from exc
    return info.size


def add_sqlite_snapshot(tar: tarfile.TarFile, path: Path, arcname: str, snapshot_dir: Path) -> int:
    snapshot = snapshot_dir / "snapshot.sqlite"
    try:
        snapshot_sqlite(path, snapshot)
        info = tar.gettarinfo(str(path), arcname)
        info.size = snapshot.stat().st_size
        with snapshot.open("rb") as handle:
            tar.addfile(info, handle)
        return info.size
    finally:
        for stale in snapshot_dir.glob("snapshot.sqlite*"):
            stale.unlink()


def build_archive(
    data_dir: Path, archive: Path, excludes: Sequence[str], scratch_dir: Path
) -> dict:
    """把 data_dir 打成 archive（已存在则报错）；返回清单。"""
    manifest: dict = {
        "format": 1,
        "created_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "source": str(data_dir),
        "files": 0,
        "dirs": 0,
        "links": 0,
        "bytes": 0,
        "sqlite": [],
        "skipped": [],
        "excluded_patterns": list(excludes),
    }
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
    descriptor = os.open(str(archive), flags, 0o600)
    with tempfile.TemporaryDirectory(prefix=".snap-", dir=str(scratch_dir)) as snap_dir:
        with os.fdopen(descriptor, "wb") as raw:
            with tarfile.open(
                fileobj=raw,
                mode="w:gz",
                compresslevel=6,
                format=tarfile.PAX_FORMAT,
                encoding="utf-8",
            ) as tar:
                tar.addfile(tar.gettarinfo(str(data_dir), ARCHIVE_ROOT))
                for path, rel, kind in iter_entries(data_dir, "", excludes):
                    arcname = f"{ARCHIVE_ROOT}/{rel}"
                    if kind in ("dir", "link"):
                        tar.addfile(tar.gettarinfo(str(path), arcname))
                        manifest["dirs" if kind == "dir" else "links"] += 1
                        continue
                    if kind == "other" or is_sqlite_companion(path):
                        if kind == "other":
                            manifest["skipped"].append(rel)
                        continue
                    try:
                        if is_sqlite_file(path):
                            manifest["bytes"] += add_sqlite_snapshot(
                                tar, path, arcname, Path(snap_dir)
                            )
                            manifest["sqlite"].append(rel)
                        else:
                            manifest["bytes"] += add_plain_file(tar, path, arcname)
                        manifest["files"] += 1
                    except FileNotFoundError:
                        manifest["skipped"].append(rel)  # 列目录之后又被删掉了（临时文件）
                payload = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")
                info = tarfile.TarInfo(MANIFEST_NAME)
                info.size = len(payload)
                info.mode = 0o600
                info.mtime = int(datetime.now().timestamp())
                tar.addfile(info, io.BytesIO(payload))
    return manifest


def prune_old(out_dir: Path, keep: int) -> List[Path]:
    """只删文件名符合备份命名的旧包，最新的 keep 个留下；keep<=0 表示全部保留。"""
    if keep <= 0:
        return []
    packages = sorted(
        path for path in out_dir.iterdir() if path.is_file() and ARCHIVE_RE.match(path.name)
    )
    stale = packages[:-keep] if len(packages) > keep else []
    for path in stale:
        path.unlink()
    return stale


def format_size(size: float) -> str:
    for unit in ("B", "KiB", "MiB"):
        if size < 1024:
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} GiB"


def run_backup(
    data_dir: Path,
    out_dir: Path,
    keep: int,
    extra_excludes: Sequence[str] = (),
    verify: bool = True,
) -> Path:
    data_dir = data_dir.resolve()
    if not data_dir.is_dir():
        raise BackupError(f"找不到数据目录：{data_dir}")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_dir = out_dir.resolve()
    if out_dir == data_dir:
        raise BackupError("备份目录不能就是 data 目录本身。")
    excludes = list(DEFAULT_EXCLUDES) + list(extra_excludes)
    try:
        inside = out_dir.relative_to(data_dir).as_posix()
    except ValueError:
        pass
    else:  # 备份目录在 data/ 里面：自动排除，不然备份会装进下一次备份
        excludes.extend([inside, inside + "/*"])
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    final = out_dir / f"deeptutor-backup-{stamp}.tar.gz"
    if final.exists():
        raise BackupError(f"同一秒内已经有一份备份：{final}")
    partial = out_dir / f".{final.name}.partial"
    if partial.exists():
        partial.unlink()
    try:
        manifest = build_archive(data_dir, partial, excludes, out_dir)
        if verify:  # 读回整个包：磁盘写满、传输截断这类“看起来成功”的失败在这里暴露
            verify_archive(partial, check_sqlite=False)
        os.replace(str(partial), str(final))
    except BaseException:
        if partial.exists():
            partial.unlink()
        raise
    removed = prune_old(out_dir, keep)
    print(
        f"备份完成：{final}（{format_size(final.stat().st_size)}，"
        f"{manifest['files']} 个文件，{len(manifest['sqlite'])} 个 SQLite 库）"
    )
    if manifest["skipped"]:
        names = ", ".join(manifest["skipped"][:5])
        print(f"提示：跳过 {len(manifest['skipped'])} 个特殊文件或打包前已消失的文件：{names}")
    for path in removed:
        print(f"已删除旧备份：{path.name}（只保留最新 {keep} 份）")
    return final


# ---------------------------------------------------------------------------
# 校验
# ---------------------------------------------------------------------------


def member_problem(member: tarfile.TarInfo) -> Optional[str]:
    """包里不该出现的东西：越界路径、设备文件、指到包外的链接。"""
    if member.name == MANIFEST_NAME:
        return None
    path = PurePosixPath(member.name)
    parts = path.parts
    if path.is_absolute() or ".." in parts or not parts or parts[0] != ARCHIVE_ROOT:
        return f"路径不在 {ARCHIVE_ROOT}/ 之内：{member.name!r}"
    if member.isdev() or member.isfifo():
        return f"设备或管道文件：{member.name!r}"
    if member.issym():
        target = posixpath.normpath(posixpath.join(posixpath.dirname(member.name), member.linkname))
    elif member.islnk():
        target = posixpath.normpath(member.linkname)
    else:
        return None
    if target != ARCHIVE_ROOT and not target.startswith(ARCHIVE_ROOT + "/"):
        return f"链接指到了 {ARCHIVE_ROOT}/ 之外：{member.name!r} -> {member.linkname!r}"
    return None


def check_sqlite_members(
    tar: tarfile.TarFile, members: Sequence[tarfile.TarInfo]
) -> Tuple[int, List[str]]:
    """按包内顺序逐个看常规文件；文件头是 SQLite 的，解到临时文件做完整性检查。"""
    checked = 0
    problems: List[str] = []
    with tempfile.TemporaryDirectory(prefix="verify-") as work:
        copy = Path(work) / "check.sqlite"
        for member in members:
            if not member.isreg() or member.size < len(SQLITE_MAGIC):
                continue
            handle = tar.extractfile(member)
            if handle is None:
                continue
            head = handle.read(len(SQLITE_MAGIC))
            if head != SQLITE_MAGIC:
                continue
            checked += 1
            with copy.open("wb") as out:  # 接着读同一个句柄，避免在 gzip 流里往回跳
                out.write(head)
                shutil.copyfileobj(handle, out)
            problem = integrity_problem(copy)
            if problem:
                problems.append(f"SQLite 库没通过完整性检查：{member.name}（{problem}）")
            for stale in Path(work).glob("check.sqlite*"):
                stale.unlink()
    return checked, problems


def verify_archive(archive: Path, check_sqlite: bool = True) -> dict:
    """读完整个包，确认没有截断、没有不安全的成员；check_sqlite 时再逐个检查里面的 SQLite 库。"""
    if not archive.is_file():
        raise BackupError(f"找不到备份包：{archive}")
    try:
        with gzip.open(str(archive), "rb") as stream:  # 读到尾部，gzip 会核对校验和
            while stream.read(1024 * 1024):
                pass
    except (OSError, EOFError) as exc:
        raise BackupError(f"备份包读不完整（可能传输中断或磁盘写满）：{archive}（{exc}）") from exc
    result: dict = {"files": 0, "dirs": 0, "sqlite": 0, "manifest": None, "names": set()}
    problems: List[str] = []
    try:
        with tarfile.open(str(archive), "r:gz", encoding="utf-8") as tar:
            members = tar.getmembers()
            for member in members:
                problem = member_problem(member)
                if problem:
                    problems.append(problem)
                if member.name == MANIFEST_NAME:
                    handle = tar.extractfile(member)
                    try:
                        result["manifest"] = json.loads(handle.read().decode("utf-8"))
                    except (AttributeError, ValueError):
                        problems.append("清单文件不是合法的 JSON")
                elif member.isdir():
                    result["dirs"] += 1
                elif member.isreg():
                    result["files"] += 1
                    result["names"].add(member.name[len(ARCHIVE_ROOT) + 1 :])
            if check_sqlite and not problems:
                result["sqlite"], sqlite_problems = check_sqlite_members(tar, members)
                problems.extend(sqlite_problems)
    except tarfile.TarError as exc:
        raise BackupError(f"备份包不是合法的 tar.gz：{archive}（{exc}）") from exc
    manifest = result["manifest"]
    if manifest is not None and manifest.get("files") != result["files"]:
        problems.append(f"文件数对不上：清单写 {manifest.get('files')}，包里实际 {result['files']}")
    if problems:
        raise BackupError("备份包有问题：\n  " + "\n  ".join(problems))
    return result


def run_verify(archive: Path) -> int:
    result = verify_archive(archive, check_sqlite=True)
    print(f"备份包：{archive}（{format_size(archive.stat().st_size)}）")
    manifest = result["manifest"] or {}
    if manifest:
        print(f"生成时间：{manifest.get('created_at')}  来源：{manifest.get('source')}")
    print(
        f"目录 {result['dirs']} 个，文件 {result['files']} 个，"
        f"SQLite 库 {result['sqlite']} 个（全部通过完整性检查）"
    )
    warned = False
    for name, meaning in EXPECTED_FILES:
        if name not in result["names"]:
            print(
                f"警告：包里没有 data/{name}（{meaning}）。备份的真是生产数据目录吗？",
                file=sys.stderr,
            )
            warned = True
    if LEDGER_FILE not in result["names"]:
        print(
            f"提示：包里没有 data/{LEDGER_FILE}（套餐账本）。"
            "还没给任何学生分配过套餐是正常的，否则要查一查。"
        )
    print("校验通过" + ("（有警告）" if warned else ""))
    return 0


# ---------------------------------------------------------------------------
# 恢复（只解到新位置）
# ---------------------------------------------------------------------------


def run_restore(archive: Path, parent: Path) -> Path:
    verify_archive(archive, check_sqlite=True)
    target = parent / ARCHIVE_ROOT
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        raise BackupError(
            f"{target} 已经存在且不是空的，不覆盖。真要恢复：先停服务，"
            f"把它改名挪走（例如 mv {target} {target}.broken），再重新运行。"
        )
    parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(str(archive), "r:gz", encoding="utf-8") as tar:
        members = [member for member in tar.getmembers() if member.name != MANIFEST_NAME]
        if hasattr(tarfile, "tar_filter"):  # Python 3.12+（及各版本的安全补丁版）
            tar.extractall(str(parent), members=members, filter="tar")
        else:
            tar.extractall(str(parent), members=members)
    print(f"已恢复到 {target}")
    return target


# ---------------------------------------------------------------------------
# 命令行
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="备份、校验、恢复 DeepTutor 的 data 目录")
    sub = parser.add_subparsers(dest="command", required=True)

    backup = sub.add_parser("backup", help="给 data/ 打一个带时间戳的 tar.gz（不用停服务）")
    backup.add_argument("--data", default="./data", help="数据目录，默认 ./data")
    backup.add_argument("--out", required=True, help="放备份包的目录（不存在会创建）")
    backup.add_argument("--keep", type=int, default=14, help="只留最新 N 份，0 表示全留；默认 14")
    backup.add_argument(
        "--exclude",
        action="append",
        default=[],
        metavar="PATTERN",
        help="再排除一些路径（相对 data/，fnmatch 通配），可重复",
    )
    backup.add_argument("--no-verify", action="store_true", help="跳过打包后的读回检查")

    verify = sub.add_parser("verify", help="读完整个备份包并检查里面每个 SQLite 库")
    verify.add_argument("archive")

    restore = sub.add_parser("restore", help="把备份包解到 <--to>/data（目标非空则拒绝）")
    restore.add_argument("archive")
    restore.add_argument("--to", required=True, help="解到哪个目录下，会得到 <该目录>/data")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if args.command == "backup":
            run_backup(
                Path(args.data),
                Path(args.out),
                args.keep,
                extra_excludes=args.exclude,
                verify=not args.no_verify,
            )
            return 0
        if args.command == "verify":
            return run_verify(Path(args.archive))
        run_restore(Path(args.archive), Path(args.to))
        return 0
    except BackupError as exc:
        print(f"失败：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
