"""scripts/student_ops.py：学生版服务器的 init / up / check / outside-check。

外部世界（docker、HTTP、磁盘、时钟）都从模块里几个入口函数进，测试里整体替换，
不需要真的有 Docker 守护进程或网络。
"""

from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
import sys
from typing import Dict, List, Optional, Tuple

import pytest


def _load_module():
    module_path = Path(__file__).resolve().parents[2] / "scripts" / "student_ops.py"
    spec = importlib.util.spec_from_file_location("student_ops_under_test", module_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
        return module
    finally:
        sys.modules.pop(spec.name, None)


ops = _load_module()

GOOD_AUTH = {"enabled": True, "token_expire_hours": 24, "cookie_secure": True}


def _write_auth(root: Path, payload: Optional[dict] = None) -> Path:
    path = root / "data" / "user" / "settings" / "auth.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(GOOD_AUTH if payload is None else payload), encoding="utf-8")
    return path


def _levels(results, name: str) -> List[str]:
    return [r.level for r in results if r.name == name]


# ---------------------------------------------------------------------------
# init
# ---------------------------------------------------------------------------


def test_init_writes_auth_json_when_missing(tmp_path: Path, capsys) -> None:
    assert ops.cmd_init(tmp_path) == 0
    written = json.loads((tmp_path / "data" / "user" / "settings" / "auth.json").read_text())
    assert written == GOOD_AUTH
    assert "student_ops.py up" in capsys.readouterr().out


def test_init_keeps_a_valid_existing_file(tmp_path: Path) -> None:
    path = _write_auth(tmp_path, {"enabled": True, "cookie_secure": True, "token_expire_hours": 72})
    before = path.read_text()
    assert ops.cmd_init(tmp_path) == 0
    assert path.read_text() == before


@pytest.mark.parametrize(
    "payload",
    [{"enabled": False, "cookie_secure": True}, {"enabled": True}, {}, {"enabled": "true", "cookie_secure": True}],
)
def test_init_refuses_to_bless_an_unsafe_existing_file(tmp_path: Path, payload: dict) -> None:
    path = _write_auth(tmp_path, payload)
    before = path.read_text()
    assert ops.cmd_init(tmp_path) == 1
    assert path.read_text() == before, "init must never rewrite a file it did not create"


# ---------------------------------------------------------------------------
# up
# ---------------------------------------------------------------------------


def test_compose_command_always_carries_both_files(tmp_path: Path) -> None:
    command = ops.compose_command(tmp_path, build=True)
    assert command[1].endswith("docker_compose.py")
    assert command[2:] == [
        "-f",
        "docker-compose.yml",
        "-f",
        "docker-compose.student.yml",
        "up",
        "-d",
        "--build",
    ]
    assert "--build" not in ops.compose_command(tmp_path, build=False)


def _repo_with_compose_files(tmp_path: Path) -> Path:
    for name in ops.COMPOSE_FILES:
        (tmp_path / name).write_text("services: {}\n", encoding="utf-8")
    return tmp_path


def test_up_refuses_to_start_without_auth(tmp_path: Path, monkeypatch, capsys) -> None:
    root = _repo_with_compose_files(tmp_path)
    called: List[object] = []
    monkeypatch.setattr(ops.subprocess, "call", lambda *a, **k: called.append(a) or 0)
    options = ops.CheckOptions(root=root, before_admin=True)

    assert ops.cmd_up(root, True, 1, False, options) == 1

    assert not called, "nothing may start while auth is off"
    assert "init" in capsys.readouterr().out


def test_up_refuses_when_compose_is_too_old(tmp_path: Path, monkeypatch) -> None:
    root = _repo_with_compose_files(tmp_path)
    _write_auth(root)
    called: List[object] = []
    monkeypatch.setattr(ops.subprocess, "call", lambda *a, **k: called.append(a) or 0)
    monkeypatch.setattr(ops, "run_command", lambda args, timeout=30: (0, "v2.20.0\n"))

    assert ops.cmd_up(root, True, 1, False, ops.CheckOptions(root=root)) == 1
    assert not called


def test_up_runs_compose_and_waits_for_health(tmp_path: Path, monkeypatch) -> None:
    root = _repo_with_compose_files(tmp_path)
    _write_auth(root)
    calls: List[List[str]] = []

    def fake_call(command, cwd=None):
        calls.append(list(command))
        return 0

    def fake_run(args, timeout=30):
        if args[:3] == ["docker", "compose", "version"]:
            return 0, "v2.29.1\n"
        return 0, "Up 5 seconds (healthy)\n"

    monkeypatch.setattr(ops.subprocess, "call", fake_call)
    monkeypatch.setattr(ops, "run_command", fake_run)

    assert ops.cmd_up(root, True, 5, False, ops.CheckOptions(root=root)) == 0
    assert len(calls) == 1
    assert calls[0].count("-f") == 2 and calls[0][-2:] == ["-d", "--build"]


def test_up_fails_when_the_container_never_becomes_healthy(tmp_path: Path, monkeypatch) -> None:
    root = _repo_with_compose_files(tmp_path)
    _write_auth(root)
    monkeypatch.setattr(ops.subprocess, "call", lambda *a, **k: 0)
    monkeypatch.setattr(
        ops,
        "run_command",
        lambda args, timeout=30: (0, "v2.29.1\n") if "version" in args else (0, "Up 1 minute (unhealthy)\n"),
    )
    clock = iter(range(0, 1000, 50))
    monkeypatch.setattr(ops, "now", lambda: next(clock))
    monkeypatch.setattr(ops.time, "sleep", lambda _s: None)

    assert ops.cmd_up(root, False, 100, False, ops.CheckOptions(root=root)) == 1


# ---------------------------------------------------------------------------
# check：容器和端口
# ---------------------------------------------------------------------------


def _ps_row(name: str, status: str = "Up 2 hours (healthy)", ports: str = "") -> str:
    return json.dumps({"Names": name, "Status": status, "Ports": ports})


def _fake_docker(monkeypatch, rows: List[str], log_options: Optional[Dict[str, Dict[str, str]]] = None) -> None:
    capped = {"max-size": "20m", "max-file": "5"}

    def fake_run(args, timeout=30):
        if args[:2] == ["docker", "ps"]:
            return 0, "\n".join(rows) + "\n"
        if args[:2] == ["docker", "inspect"]:
            names = [a for a in args if a in ops.EXPECTED_CONTAINERS]
            options = log_options or {}
            return 0, "".join(f"/{n}|{json.dumps(options.get(n, capped))}\n" for n in names)
        return 1, "unexpected"

    monkeypatch.setattr(ops, "run_command", fake_run)


LOOPBACK_PORTS = "127.0.0.1:3782->3782/tcp, 127.0.0.1:8001->8001/tcp"


def _healthy_rows(app_ports: str = LOOPBACK_PORTS) -> List[str]:
    return [
        _ps_row("deeptutor", ports=app_ports),
        _ps_row("deeptutor-redis", ports="6379/tcp"),
        _ps_row("deeptutor-sandbox-runner"),
    ]


def test_containers_all_healthy_and_loopback_only(monkeypatch) -> None:
    _fake_docker(monkeypatch, _healthy_rows())
    results = ops.check_containers()
    assert {r.level for r in results} == {ops.OK}
    assert _levels(results, "端口只绑本机") == [ops.OK]


@pytest.mark.parametrize(
    "ports",
    [
        "0.0.0.0:8001->8001/tcp, 0.0.0.0:3782->3782/tcp",
        "127.0.0.1:3782->3782/tcp, [::]:8001->8001/tcp",
        "0.0.0.0:8001-8002->8001-8002/tcp",
        "10.0.0.5:3782->3782/tcp",
    ],
)
def test_exposed_ports_fail(monkeypatch, ports: str) -> None:
    _fake_docker(monkeypatch, _healthy_rows(ports))
    results = ops.check_containers()
    assert _levels(results, "端口只绑本机") == [ops.FAIL]


def test_ipv6_loopback_is_accepted(monkeypatch) -> None:
    _fake_docker(monkeypatch, _healthy_rows("[::1]:3782->3782/tcp, 127.0.0.1:8001->8001/tcp"))
    assert _levels(ops.check_containers(), "端口只绑本机") == [ops.OK]


def test_missing_unhealthy_and_starting_containers(monkeypatch) -> None:
    rows = [
        _ps_row("deeptutor", status="Up 10 seconds (health: starting)", ports=LOOPBACK_PORTS),
        _ps_row("deeptutor-redis", status="Up 2 hours (unhealthy)"),
    ]
    _fake_docker(monkeypatch, rows)
    results = ops.check_containers()
    assert _levels(results, "容器 deeptutor") == [ops.WARN]
    assert _levels(results, "容器 deeptutor-redis") == [ops.FAIL]
    assert _levels(results, "容器 deeptutor-sandbox-runner") == [ops.FAIL]


def test_running_pocketbase_is_flagged(monkeypatch) -> None:
    _fake_docker(monkeypatch, [*_healthy_rows(), _ps_row("pocketbase", ports="0.0.0.0:8090->8090/tcp")])
    results = ops.check_containers()
    assert _levels(results, "容器 pocketbase") == [ops.WARN]
    assert _levels(results, "端口只绑本机") == [ops.FAIL]


def test_missing_log_cap_is_a_warning(monkeypatch) -> None:
    _fake_docker(monkeypatch, _healthy_rows(), log_options={"deeptutor-redis": {}})
    results = ops.check_containers()
    assert _levels(results, "容器日志上限") == [ops.WARN]
    assert "deeptutor-redis" in [r for r in results if r.name == "容器日志上限"][0].detail


def test_no_running_containers_means_no_port_verdict(monkeypatch) -> None:
    _fake_docker(monkeypatch, [])
    results = ops.check_containers()
    assert not [r for r in results if r.name == "端口只绑本机"]
    assert [r.level for r in results].count(ops.FAIL) == 3


def test_port_parsing_helpers() -> None:
    assert ops.parse_published_hosts("6379/tcp") == []
    assert ops.parse_published_hosts("0.0.0.0:8001->8001/tcp, [::]:8001->8001/tcp") == ["0.0.0.0:8001", "[::]:8001"]
    assert ops.host_ip("[::]:8001") == "::"
    assert ops.host_ip("127.0.0.1:3782") == "127.0.0.1"


# ---------------------------------------------------------------------------
# check：docker、配置、认证
# ---------------------------------------------------------------------------


def test_docker_daemon_down_is_one_failure_and_skips_container_checks(tmp_path: Path, monkeypatch) -> None:
    def fake_run(args, timeout=30):
        return (1, "Cannot connect to the Docker daemon\n") if args[0] == "docker" else (127, "")

    monkeypatch.setattr(ops, "run_command", fake_run)
    monkeypatch.setattr(ops, "http_get", lambda url, timeout=10: (_ for _ in ()).throw(OSError("refused")))
    results = ops.run_checks(ops.CheckOptions(root=tmp_path, backup_dir=tmp_path / "none"))
    assert _levels(results, "Docker 守护进程") == [ops.FAIL]
    assert not [r for r in results if r.name.startswith("容器 ")]


def test_old_compose_version_fails(monkeypatch) -> None:
    def fake_run(args, timeout=30):
        if args[:2] == ["docker", "version"]:
            return 0, "27.0.1\n"
        if args[:3] == ["docker", "compose", "version"]:
            return 0, "2.23.9\n"
        return 127, ""

    monkeypatch.setattr(ops, "run_command", fake_run)
    assert _levels(ops.check_docker(), "Docker Compose 版本") == [ops.FAIL]


def test_config_checks(tmp_path: Path) -> None:
    results = ops.check_config(tmp_path)
    assert _levels(results, "auth.json") == [ops.FAIL]

    _write_auth(tmp_path)
    assert _levels(ops.check_config(tmp_path), "auth.json") == [ops.OK]

    settings = tmp_path / "data" / "user" / "settings"
    (settings / "system.json").write_text(json.dumps({"backend_workers": 4}), encoding="utf-8")
    (settings / "integrations.json").write_text(json.dumps({"pocketbase_url": "http://pocketbase:8090"}), encoding="utf-8")
    results = ops.check_config(tmp_path)
    assert _levels(results, "backend_workers") == [ops.FAIL]
    assert _levels(results, "PocketBase") == [ops.WARN]


def _fake_http(monkeypatch, status: dict, first_user: bool = False, code: int = 200) -> None:
    def fake_get(url, timeout=10):
        if url.endswith("/api/auth/status"):
            return code, json.dumps(status)
        if url.endswith("/api/auth/is_first_user"):
            return 200, json.dumps({"is_first_user": first_user})
        if url.endswith("/health/ready"):
            return 200, json.dumps({"status": "ready"})
        return 200, ""

    monkeypatch.setattr(ops, "http_get", fake_get)


def test_live_auth_when_everything_is_right(monkeypatch) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False})
    results = ops.check_auth_live("本机", "http://127.0.0.1:3782", before_admin=False)
    assert [r.level for r in results] == [ops.OK, ops.OK]


def test_live_auth_off_is_a_failure(monkeypatch) -> None:
    _fake_http(monkeypatch, {"enabled": False, "authenticated": True, "role": "admin"})
    results = ops.check_auth_live("本机", "http://127.0.0.1:3782", before_admin=False)
    assert [r.level for r in results] == [ops.FAIL]
    assert "管理员" in results[0].detail


def test_anonymous_request_counted_as_logged_in_is_a_failure(monkeypatch) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": True})
    assert _levels(ops.check_auth_live("公网", "https://x", False), "公网 认证状态") == [ops.FAIL]


def test_open_registration_fails_unless_before_admin(monkeypatch) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False}, first_user=True)
    strict = ops.check_auth_live("本机", "http://127.0.0.1:3782", before_admin=False)
    assert _levels(strict, "本机 管理员") == [ops.FAIL]
    relaxed = ops.check_auth_live("本机", "http://127.0.0.1:3782", before_admin=True)
    assert _levels(relaxed, "本机 管理员") == [ops.INFO]


def test_check_never_posts_to_register(monkeypatch, tmp_path: Path) -> None:
    """register 在没有管理员时会真的建账号：自检只许 GET。"""
    seen: List[str] = []
    monkeypatch.setattr(
        ops,
        "http_get",
        lambda url, timeout=10: seen.append(url) or (200, json.dumps({"status": "ready", "enabled": True, "authenticated": False})),
    )
    ops.check_local_http(tmp_path, before_admin=False)
    assert seen and not any("register" in url for url in seen)


def test_ports_come_from_system_json(tmp_path: Path, monkeypatch) -> None:
    settings = tmp_path / "data" / "user" / "settings"
    settings.mkdir(parents=True)
    (settings / "system.json").write_text(json.dumps({"backend_port": 9001, "frontend_port": "4000"}), encoding="utf-8")
    seen: List[str] = []
    monkeypatch.setattr(ops, "http_get", lambda url, timeout=10: seen.append(url) or (200, "{}"))
    ops.check_local_http(tmp_path, before_admin=True)
    assert "http://127.0.0.1:9001/health/ready" in seen
    assert "http://127.0.0.1:4000/api/auth/status" in seen


# ---------------------------------------------------------------------------
# check：文件、磁盘、备份
# ---------------------------------------------------------------------------


def test_secret_file_permissions(tmp_path: Path) -> None:
    assert _levels(ops.check_files(tmp_path), "密钥文件权限") == [ops.INFO]
    auth_dir = tmp_path / "data" / "system" / "auth"
    auth_dir.mkdir(parents=True)
    for name in ("auth_secret", "users.json"):
        (auth_dir / name).write_text("x", encoding="utf-8")
        os.chmod(auth_dir / name, 0o600)
    assert _levels(ops.check_files(tmp_path), "密钥文件权限") == [ops.OK]
    os.chmod(auth_dir / "users.json", 0o644)
    results = ops.check_files(tmp_path)
    assert _levels(results, "密钥文件权限") == [ops.WARN]
    assert "users.json" in results[0].detail


@pytest.mark.parametrize(
    ("free_gb", "expected"),
    [(50, ops.OK), (15, ops.WARN), (5, ops.FAIL)],
)
def test_disk_thresholds(tmp_path: Path, monkeypatch, free_gb: int, expected: str) -> None:
    monkeypatch.setattr(ops, "disk_usage", lambda path: (free_gb * 1024**3, 100 * 1024**3))
    assert _levels(ops.check_disk(tmp_path), "磁盘空间") == [expected]


def _backup(directory: Path, name: str, age_hours: float, mode: int = 0o600) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / name
    path.write_bytes(b"x")
    os.chmod(path, mode)
    stamp = ops.now() - age_hours * 3600
    os.utime(path, (stamp, stamp))
    return path


def test_backup_missing_is_a_failure_but_only_a_warning_before_the_admin_exists(tmp_path: Path) -> None:
    options = ops.CheckOptions(root=tmp_path, backup_dir=tmp_path / "backups")
    assert _levels(ops.check_backup(options), "备份") == [ops.FAIL]
    options.before_admin = True
    assert _levels(ops.check_backup(options), "备份") == [ops.WARN]


def test_backup_freshness_uses_the_newest_archive(tmp_path: Path) -> None:
    directory = tmp_path / "backups"
    _backup(directory, "deeptutor-backup-20261201-033000.tar.gz", 300)
    _backup(directory, "deeptutor-backup-20261213-033000.tar.gz", 5)
    _backup(directory, "notes.txt", 500)
    options = ops.CheckOptions(root=tmp_path, backup_dir=directory)
    assert _levels(ops.check_backup(options), "备份新鲜度") == [ops.OK]


def test_stale_backup_fails_and_loose_permissions_warn(tmp_path: Path) -> None:
    directory = tmp_path / "backups"
    _backup(directory, "deeptutor-backup-20261201-033000.tar.gz", 60, mode=0o644)
    results = ops.check_backup(ops.CheckOptions(root=tmp_path, backup_dir=directory))
    assert _levels(results, "备份新鲜度") == [ops.FAIL]
    assert _levels(results, "备份权限") == [ops.WARN]


def test_verify_backup_runs_the_real_verifier(tmp_path: Path, monkeypatch) -> None:
    directory = tmp_path / "backups"
    archive = _backup(directory, "deeptutor-backup-20261213-033000.tar.gz", 1)
    seen: List[List[str]] = []

    def fake_run(args, timeout=30):
        seen.append(list(args))
        return 1, "失败：第 3 个 SQLite 库损坏\n"

    monkeypatch.setattr(ops, "run_command", fake_run)
    options = ops.CheckOptions(root=tmp_path, backup_dir=directory, verify_backup=True)
    results = ops.check_backup(options)
    assert _levels(results, "备份校验") == [ops.FAIL]
    assert seen[0][-2:] == ["verify", str(archive)]


# ---------------------------------------------------------------------------
# check：公网地址
# ---------------------------------------------------------------------------


def test_public_url_must_be_https() -> None:
    results = ops.check_public_url("http://student.example.com", before_admin=False)
    assert [r.level for r in results] == [ops.FAIL]


def test_public_url_happy_path(monkeypatch) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False})
    monkeypatch.setattr(ops, "certificate_days_left", lambda host, port=443, timeout=10: 60.0)
    monkeypatch.setattr(ops, "http_head_no_redirect", lambda host, path, timeout=10: (308, "https://student.example.com/login"))
    results = ops.check_public_url("https://student.example.com", before_admin=False)
    assert {r.level for r in results} == {ops.OK}
    assert _levels(results, "证书有效期") == [ops.OK]


@pytest.mark.parametrize(("days", "expected"), [(60, ops.OK), (10, ops.WARN), (1, ops.FAIL)])
def test_certificate_expiry_thresholds(monkeypatch, days: float, expected: str) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False})
    monkeypatch.setattr(ops, "certificate_days_left", lambda host, port=443, timeout=10: days)
    monkeypatch.setattr(ops, "http_head_no_redirect", lambda host, path, timeout=10: (301, "https://x/login"))
    results = ops.check_public_url("https://student.example.com", before_admin=False)
    assert _levels(results, "证书有效期") == [expected]


def test_public_url_unreachable_or_bad_certificate(monkeypatch) -> None:
    def refuse(url, timeout=10):
        raise OSError("certificate verify failed: certificate has expired")

    monkeypatch.setattr(ops, "http_get", refuse)
    results = ops.check_public_url("https://student.example.com", before_admin=False)
    assert [r.level for r in results] == [ops.FAIL]
    assert "expired" in results[0].detail


def test_plain_http_that_does_not_redirect_warns(monkeypatch) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False})
    monkeypatch.setattr(ops, "certificate_days_left", lambda host, port=443, timeout=10: 60.0)
    monkeypatch.setattr(ops, "http_head_no_redirect", lambda host, path, timeout=10: (200, ""))
    results = ops.check_public_url("https://student.example.com", before_admin=False)
    assert _levels(results, "HTTP 自动跳 HTTPS") == [ops.WARN]


# ---------------------------------------------------------------------------
# 汇总、退出码、输出
# ---------------------------------------------------------------------------


def _all_good(monkeypatch, root: Path) -> None:
    _write_auth(root)
    _backup(root / "backups", "deeptutor-backup-20261213-033000.tar.gz", 2)

    def fake_run(args, timeout=30):
        if args[:2] == ["docker", "version"]:
            return 0, "27.3.1\n"
        if args[:3] == ["docker", "compose", "version"]:
            return 0, "v2.29.1\n"
        if args[0] == "systemctl":
            return 0, "enabled\n"
        if args[0] == "timedatectl":
            return 0, "yes\n"
        if args[:2] == ["docker", "ps"]:
            return 0, "\n".join(_healthy_rows()) + "\n"
        if args[:2] == ["docker", "inspect"]:
            return 0, "".join(f"/{n}|" + '{"max-size":"20m"}\n' for n in ops.EXPECTED_CONTAINERS)
        return 1, ""

    monkeypatch.setattr(ops, "run_command", fake_run)
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False})
    monkeypatch.setattr(ops, "disk_usage", lambda path: (80 * 1024**3, 100 * 1024**3))


def test_check_passes_on_a_healthy_server_and_quiet_mode_prints_nothing(
    tmp_path: Path, monkeypatch, capsys
) -> None:
    _all_good(monkeypatch, tmp_path)
    options = ops.CheckOptions(root=tmp_path, backup_dir=tmp_path / "backups")

    assert ops.cmd_check(options, as_json=False, quiet=True) == 0
    assert capsys.readouterr().out == ""

    assert ops.cmd_check(options, as_json=False, quiet=False) == 0
    out = capsys.readouterr().out
    assert "失败 0" in out and "[FAIL]" not in out


def test_check_exit_code_is_one_on_any_failure_and_json_is_valid(tmp_path: Path, monkeypatch, capsys) -> None:
    _all_good(monkeypatch, tmp_path)
    _fake_http(monkeypatch, {"enabled": False, "authenticated": True})
    options = ops.CheckOptions(root=tmp_path, backup_dir=tmp_path / "backups")

    assert ops.cmd_check(options, as_json=True, quiet=False) == 1
    payload = json.loads(capsys.readouterr().out)
    assert any(item["level"] == "fail" and "认证" in item["name"] for item in payload)


def test_quiet_mode_shows_only_problems(tmp_path: Path, monkeypatch, capsys) -> None:
    _all_good(monkeypatch, tmp_path)
    monkeypatch.setattr(ops, "disk_usage", lambda path: (5 * 1024**3, 100 * 1024**3))
    options = ops.CheckOptions(root=tmp_path, backup_dir=tmp_path / "backups")

    assert ops.cmd_check(options, as_json=False, quiet=True) == 1
    out = capsys.readouterr().out
    assert "磁盘空间" in out and "[ ok ]" not in out


# ---------------------------------------------------------------------------
# outside-check
# ---------------------------------------------------------------------------


def test_outside_check_passes_when_only_the_proxy_ports_answer(monkeypatch, capsys) -> None:
    monkeypatch.setattr(ops, "tcp_reachable", lambda host, port, timeout=4: port in (80, 443))
    assert ops.cmd_outside_check("203.0.113.9") == 0
    assert "[FAIL]" not in capsys.readouterr().out


def test_outside_check_fails_when_an_internal_port_answers(monkeypatch, capsys) -> None:
    monkeypatch.setattr(ops, "tcp_reachable", lambda host, port, timeout=4: port in (443, 3782))
    assert ops.cmd_outside_check("203.0.113.9") == 1
    assert "端口 3782 能从外面连上" in capsys.readouterr().out


def test_every_internal_port_of_the_stack_is_probed() -> None:
    assert {3782, 8001, 8090, 6379, 8900} <= set(ops.INTERNAL_PORTS)


def test_main_dispatches_subcommands(tmp_path: Path, monkeypatch) -> None:
    assert ops.main(["--root", str(tmp_path), "init"]) == 0
    assert (tmp_path / "data" / "user" / "settings" / "auth.json").exists()
    monkeypatch.setattr(ops, "tcp_reachable", lambda host, port, timeout=4: False)
    assert ops.main(["outside-check", "203.0.113.9"]) == 0
