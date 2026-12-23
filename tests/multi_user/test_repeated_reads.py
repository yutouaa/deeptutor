"""一轮提问里会重复几百次的账号级读取：结果和每次重读一样，数据变了立刻看得见。"""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import time

import pytest

from deeptutor.multi_user import identity, paths
from deeptutor.services.config.model_catalog import ModelCatalogService
from deeptutor.services.path_service import PathService

HASH = "$2b$12$placeholder"


def _settle(path: Path) -> None:
    """让文件看上去早就写好了，缓存才会记它。"""
    earlier = time.time_ns() - 5_000_000_000
    os.utime(path, ns=(earlier, earlier))


def _settled_accounts(*usernames: str) -> None:
    identity.save_user("root", HASH, role="admin")
    for username in usernames:
        identity.save_user(username, HASH, role="user")
    identity.load_users()  # 第一次读会把新记录补齐字段再写回去
    _settle(identity.USERS_FILE)


def _tree(root: Path) -> set[str]:
    return {str(path) for path in root.rglob("*") if path.is_dir()}


def test_known_directories_are_exactly_what_a_fresh_workspace_gets(mu_isolated_root) -> None:
    """上游在 ``ensure_all_directories`` 里新加一个目录时，清单必须跟着加，否则删掉后不会重建。"""
    root = paths.ensure_scope_workspace(paths.scope_for_user("u_fresh", is_admin=False))
    known = {Path(path) for path in paths._ensured_directories[root]}
    implied = {
        str(path) for leaf in known for path in (leaf, *leaf.parents) if root in path.parents
    }
    assert implied == _tree(root)


def test_a_purged_workspace_is_rebuilt_on_the_next_use(mu_isolated_root) -> None:
    root = paths.ensure_user_workspace("u_purged")
    complete = _tree(root)
    shutil.rmtree(root)
    paths.ensure_user_workspace("u_purged")
    assert _tree(root) == complete


def test_any_single_missing_directory_is_put_back(mu_isolated_root) -> None:
    root = paths.ensure_user_workspace("u_partial")
    complete = _tree(root)
    for leaf in paths._ensured_directories[root]:
        shutil.rmtree(leaf)
        paths.ensure_user_workspace("u_partial")
        assert _tree(root) == complete, leaf


@pytest.mark.skipif(os.name != "posix", reason="Windows 没有这套权限位")
def test_loosened_private_directories_are_tightened_again(mu_isolated_root) -> None:
    """服务开着的时候有人给数据目录放开了权限：下一次用到就收回来，不用等重启。"""
    root = paths.ensure_user_workspace("u_private")
    private = {path for path in _tree(root) if Path(path).stat().st_mode & 0o777 == 0o700}
    assert str(root / "user") in private
    for path in private:
        os.chmod(path, 0o755)
        paths.ensure_user_workspace("u_private")
        assert Path(path).stat().st_mode & 0o777 == 0o700, path


def test_a_complete_workspace_is_not_rebuilt(mu_isolated_root, monkeypatch) -> None:
    paths.ensure_user_workspace("u_busy")
    built: list[Path] = []
    monkeypatch.setattr(
        PathService, "ensure_all_directories", lambda self: built.append(self.workspace_root)
    )
    for _ in range(3):
        paths.ensure_user_workspace("u_busy")
    assert built == []


def test_users_are_parsed_once_until_the_file_changes(mu_isolated_root, monkeypatch) -> None:
    _settled_accounts("amy")
    reads: list[Path] = []
    read = identity._read_users_document
    monkeypatch.setattr(
        identity, "_read_users_document", lambda path: (reads.append(path), read(path))[1]
    )
    for _ in range(5):
        assert identity.get_user("amy") is not None
        assert set(identity.load_users()) == {"root", "amy"}
    assert len(reads) == 1

    # 本进程写入：马上看得见。
    identity.save_user("bob", HASH, role="user")
    assert identity.get_user("bob") is not None

    # 别的进程换掉文件：也马上看得见。
    identity.load_users()
    _settle(identity.USERS_FILE)
    assert identity.get_user("bob") is not None
    users = json.loads(identity.USERS_FILE.read_text(encoding="utf-8"))
    del users["bob"]
    replacement = identity.USERS_FILE.with_suffix(".new")
    replacement.write_text(json.dumps(users), encoding="utf-8")
    os.replace(replacement, identity.USERS_FILE)
    assert identity.get_user("bob") is None


def test_editing_a_returned_account_changes_nobody_elses_copy(mu_isolated_root) -> None:
    _settled_accounts("amy")
    user_id = str(identity.load_users()["amy"]["id"])

    identity.load_users()["amy"]["role"] = "admin"
    identity.get_user("amy")["disabled"] = True
    found = identity.get_user_by_id(user_id)
    assert found is not None
    found[1]["role"] = "admin"

    record = identity.get_user("amy")
    assert record is not None
    assert record["role"] == "user"
    assert not record.get("disabled")


def test_model_catalog_is_normalized_once_until_it_changes(tmp_path: Path, monkeypatch) -> None:
    path = tmp_path / "model_catalog.json"
    service = ModelCatalogService(path=path)
    service.save(service.load())
    service.load()
    _settle(path)
    normalized: list[int] = []
    normalize = ModelCatalogService._normalize
    monkeypatch.setattr(
        ModelCatalogService,
        "_normalize",
        lambda self, catalog: (normalized.append(1), normalize(self, catalog))[1],
    )
    first = service.load()
    first["services"]["llm"]["profiles"].append({"id": "mine"})
    for _ in range(4):
        assert service.load()["services"]["llm"]["profiles"] == []
    assert len(normalized) == 1

    changed = service.load()
    changed["services"]["llm"]["profiles"] = [
        {"id": "p1", "name": "One", "binding": "openai", "base_url": "https://a.example/v1"}
    ]
    ModelCatalogService(path=path).save(changed)
    assert [item["id"] for item in service.load()["services"]["llm"]["profiles"]] == ["p1"]
