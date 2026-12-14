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
    [
        {"enabled": False, "cookie_secure": True},
        {"enabled": True},
        {},
        {"enabled": "true", "cookie_secure": True},
    ],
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
        lambda args, timeout=30: (
            (0, "v2.29.1\n") if "version" in args else (0, "Up 1 minute (unhealthy)\n")
        ),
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


def _fake_docker(
    monkeypatch, rows: List[str], log_options: Optional[Dict[str, Dict[str, str]]] = None
) -> None:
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
    _fake_docker(
        monkeypatch, [*_healthy_rows(), _ps_row("pocketbase", ports="0.0.0.0:8090->8090/tcp")]
    )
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
    assert ops.parse_published_hosts("0.0.0.0:8001->8001/tcp, [::]:8001->8001/tcp") == [
        "0.0.0.0:8001",
        "[::]:8001",
    ]
    assert ops.host_ip("[::]:8001") == "::"
    assert ops.host_ip("127.0.0.1:3782") == "127.0.0.1"


# ---------------------------------------------------------------------------
# check：docker、配置、认证
# ---------------------------------------------------------------------------


def test_docker_daemon_down_is_one_failure_and_skips_container_checks(
    tmp_path: Path, monkeypatch
) -> None:
    def fake_run(args, timeout=30):
        return (1, "Cannot connect to the Docker daemon\n") if args[0] == "docker" else (127, "")

    monkeypatch.setattr(ops, "run_command", fake_run)
    monkeypatch.setattr(
        ops, "http_get", lambda url, timeout=10: (_ for _ in ()).throw(OSError("refused"))
    )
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
    (settings / "integrations.json").write_text(
        json.dumps({"pocketbase_url": "http://pocketbase:8090"}), encoding="utf-8"
    )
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
        lambda url, timeout=10: (
            seen.append(url)
            or (200, json.dumps({"status": "ready", "enabled": True, "authenticated": False}))
        ),
    )
    ops.check_local_http(tmp_path, before_admin=False)
    assert seen and not any("register" in url for url in seen)


def test_ports_come_from_system_json(tmp_path: Path, monkeypatch) -> None:
    settings = tmp_path / "data" / "user" / "settings"
    settings.mkdir(parents=True)
    (settings / "system.json").write_text(
        json.dumps({"backend_port": 9001, "frontend_port": "4000"}), encoding="utf-8"
    )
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


def _wechat_dir(tmp_path: Path, enabled: object = True) -> Path:
    directory = tmp_path / "data" / "system" / "wechat"
    directory.mkdir(parents=True)
    os.chmod(directory, 0o700)
    for name, payload in (("bots.json", {"enabled": enabled, "bots": {}}), ("sessions.json", {})):
        (directory / name).write_text(json.dumps(payload), encoding="utf-8")
        os.chmod(directory / name, 0o600)
    return directory


def test_wechat_is_silent_when_the_feature_was_never_used(tmp_path: Path) -> None:
    assert ops.check_wechat(tmp_path) == []


def test_wechat_switch_off_is_only_information(tmp_path: Path, monkeypatch) -> None:
    _wechat_dir(tmp_path, enabled=False)
    probed: List[str] = []
    monkeypatch.setattr(
        ops, "tls_reachable", lambda host, port=443, timeout=6: probed.append(host) or ""
    )
    results = ops.check_wechat(tmp_path)
    assert [r.level for r in results] == [ops.INFO]
    assert not probed, "开关关着时不该对微信发起任何连接"


def test_wechat_enabled_checks_both_hosts_and_token_permissions(
    tmp_path: Path, monkeypatch
) -> None:
    _wechat_dir(tmp_path)
    monkeypatch.setattr(ops, "tls_reachable", lambda host, port=443, timeout=6: "")
    results = ops.check_wechat(tmp_path)
    assert {r.level for r in results} == {ops.OK}
    assert {r.name for r in results} == {f"微信出网 {host}" for host in ops.WECHAT_HOSTS} | {
        "微信令牌文件权限"
    }


def test_wechat_outage_or_blocked_egress_warns_but_never_fails(tmp_path: Path, monkeypatch) -> None:
    _wechat_dir(tmp_path)
    monkeypatch.setattr(ops, "tls_reachable", lambda host, port=443, timeout=6: "timed out")
    results = ops.check_wechat(tmp_path)
    assert [r.level for r in results].count(ops.WARN) == 2
    assert ops.FAIL not in {r.level for r in results}, "微信那边的问题不该半夜把人叫醒"


def test_wechat_token_files_readable_by_others_warn(tmp_path: Path, monkeypatch) -> None:
    directory = _wechat_dir(tmp_path)
    os.chmod(directory / "sessions.json", 0o644)
    monkeypatch.setattr(ops, "tls_reachable", lambda host, port=443, timeout=6: "")
    results = ops.check_wechat(tmp_path)
    loose = [r for r in results if r.name == "微信令牌文件权限"][0]
    assert loose.level == ops.WARN and "sessions.json" in loose.detail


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


def test_backup_missing_is_a_failure_but_only_a_warning_before_the_admin_exists(
    tmp_path: Path,
) -> None:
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
    monkeypatch.setattr(
        ops,
        "http_head_no_redirect",
        lambda host, path, timeout=10: (308, "https://student.example.com/login"),
    )
    results = ops.check_public_url("https://student.example.com", before_admin=False)
    assert {r.level for r in results} == {ops.OK}
    assert _levels(results, "证书有效期") == [ops.OK]


@pytest.mark.parametrize(("days", "expected"), [(60, ops.OK), (10, ops.WARN), (1, ops.FAIL)])
def test_certificate_expiry_thresholds(monkeypatch, days: float, expected: str) -> None:
    _fake_http(monkeypatch, {"enabled": True, "authenticated": False})
    monkeypatch.setattr(ops, "certificate_days_left", lambda host, port=443, timeout=10: days)
    monkeypatch.setattr(
        ops, "http_head_no_redirect", lambda host, path, timeout=10: (301, "https://x/login")
    )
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


def test_check_exit_code_is_one_on_any_failure_and_json_is_valid(
    tmp_path: Path, monkeypatch, capsys
) -> None:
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


# ---------------------------------------------------------------------------
# 告警
# ---------------------------------------------------------------------------


def test_webhook_payload_matches_each_service() -> None:
    wecom = ops.webhook_payload("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=SECRET", "hi")
    assert wecom == {"msgtype": "text", "text": {"content": "hi"}}
    ding = ops.webhook_payload("https://oapi.dingtalk.com/robot/send?access_token=SECRET", "hi")
    assert ding == {"msgtype": "text", "text": {"content": "hi"}}
    feishu = ops.webhook_payload("https://open.feishu.cn/open-apis/bot/v2/hook/SECRET", "hi")
    assert feishu == {"msg_type": "text", "content": {"text": "hi"}}
    assert ops.webhook_payload("https://example.invalid/hook", "hi") == {"text": "hi"}


@pytest.mark.parametrize(
    ("body", "rejected"),
    [
        ('{"errcode":0,"errmsg":"ok"}', False),
        ('{"errcode":310000,"errmsg":"keywords not in content"}', True),
        ('{"code":0,"msg":"success"}', False),
        ('{"code":19024,"msg":"Key Words Not Found"}', True),
        ('{"StatusCode":0}', False),
        ("not json", False),
    ],
)
def test_webhook_rejection_codes(body: str, rejected: bool) -> None:
    assert bool(ops.webhook_rejected(body)) is rejected


def test_post_json_really_posts_utf8_json(tmp_path: Path) -> None:
    import http.server
    import threading

    received: Dict[str, object] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers["Content-Length"])
            received["body"] = json.loads(self.rfile.read(length).decode("utf-8"))
            received["type"] = self.headers["Content-Type"]
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"errcode":0}')

        def log_message(self, *args) -> None:
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        code, body = ops.post_json(
            f"http://127.0.0.1:{server.server_port}/hook", {"text": "备份失败"}
        )
    finally:
        server.shutdown()
    assert code == 200 and body == '{"errcode":0}'
    assert received["body"] == {"text": "备份失败"}
    assert "json" in str(received["type"])


def test_post_json_error_never_contains_the_secret_url() -> None:
    url = "http://127.0.0.1:9/hook?key=SUPER-SECRET-KEY"
    with pytest.raises(OSError) as raised:
        ops.post_json(url, {"text": "x"}, timeout=2)
    assert "SUPER-SECRET-KEY" not in str(raised.value)


def _notifier(
    tmp_path: Path, monkeypatch, url: str = "https://example.invalid/hook?key=SECRET-KEY"
):
    monkeypatch.delenv(ops.WEBHOOK_ENV, raising=False)
    hook = tmp_path / "alert-webhook"
    if url:
        hook.write_text(url + "\n", encoding="utf-8")
        os.chmod(hook, 0o600)
    return ops.Notifier(hook, tmp_path / "state" / "alert-state.json")


def _capture_posts(
    monkeypatch, body: str = '{"errcode":0}', code: int = 200
) -> List[Dict[str, object]]:
    sent: List[Dict[str, object]] = []

    def fake_post(url, payload, timeout=10):
        sent.append(payload)
        return code, body

    monkeypatch.setattr(ops, "post_json", fake_post)
    return sent


def test_send_carries_the_product_keyword_and_host(tmp_path: Path, monkeypatch) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    sent = _capture_posts(monkeypatch)
    assert notifier.send("备份失败") is True
    assert "【DeepTutor】" in sent[0]["text"]


def test_send_without_a_configured_webhook_says_how(tmp_path: Path, monkeypatch, capsys) -> None:
    notifier = _notifier(tmp_path, monkeypatch, url="")
    sent = _capture_posts(monkeypatch)
    assert notifier.send("x") is False
    assert not sent
    assert ops.WEBHOOK_ENV in capsys.readouterr().err


def test_environment_variable_wins_over_the_file(tmp_path: Path, monkeypatch) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    monkeypatch.setenv(ops.WEBHOOK_ENV, "https://env.invalid/hook")
    assert notifier.webhook() == "https://env.invalid/hook"


def test_rejected_webhook_is_reported_without_leaking_the_url(
    tmp_path: Path, monkeypatch, capsys
) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    _capture_posts(monkeypatch, body='{"errcode":310000,"errmsg":"keywords not in content"}')
    assert notifier.send("x") is False
    err = capsys.readouterr().err
    assert "310000" in err and "SECRET-KEY" not in err


def test_loose_webhook_file_permissions_are_called_out(tmp_path: Path, monkeypatch, capsys) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    os.chmod(notifier.webhook_file, 0o644)
    _capture_posts(monkeypatch)
    assert notifier.send("x") is True
    assert "chmod 600" in capsys.readouterr().err


def _fail(name: str) -> "ops.Result":
    return ops.Result(ops.FAIL, name, "坏了", "去修")


def test_failures_alert_once_then_stay_quiet_then_recover(tmp_path: Path, monkeypatch) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    sent = _capture_posts(monkeypatch)
    clock = [1_000_000.0]
    monkeypatch.setattr(ops, "now", lambda: clock[0])

    notifier.report_check([_fail("备份新鲜度")])
    assert len(sent) == 1 and "备份新鲜度" in sent[0]["text"]

    clock[0] += 600  # 10 分钟后同样的失败：不再发
    notifier.report_check([_fail("备份新鲜度")])
    assert len(sent) == 1

    clock[0] += 600  # 又多了一个失败：这是新情况，要发
    notifier.report_check([_fail("备份新鲜度"), _fail("磁盘空间")])
    assert len(sent) == 2

    clock[0] += 7 * 3600  # 久了还没修好：再提醒一次
    notifier.report_check([_fail("备份新鲜度"), _fail("磁盘空间")])
    assert len(sent) == 3

    notifier.report_check([ops.Result(ops.OK, "备份新鲜度")])  # 修好了
    assert len(sent) == 4 and "恢复" in sent[3]["text"]

    notifier.report_check([ops.Result(ops.OK, "备份新鲜度")])  # 一直正常：不出声
    assert len(sent) == 4


def test_a_failed_send_is_retried_next_run(tmp_path: Path, monkeypatch) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    monkeypatch.setattr(ops, "now", lambda: 1_000_000.0)
    _capture_posts(monkeypatch, body='{"errcode":1}')
    notifier.report_check([_fail("磁盘空间")])
    sent = _capture_posts(monkeypatch)
    notifier.report_check([_fail("磁盘空间")])
    assert len(sent) == 1


def test_warnings_alone_never_page_anyone(tmp_path: Path, monkeypatch) -> None:
    notifier = _notifier(tmp_path, monkeypatch)
    sent = _capture_posts(monkeypatch)
    notifier.report_check([ops.Result(ops.WARN, "磁盘空间", "只剩 15%")])
    assert not sent


def test_check_with_a_notifier_alerts_on_failure(tmp_path: Path, monkeypatch) -> None:
    _all_good(monkeypatch, tmp_path)
    monkeypatch.setattr(ops, "disk_usage", lambda path: (2 * 1024**3, 100 * 1024**3))
    notifier = _notifier(tmp_path, monkeypatch)
    sent = _capture_posts(monkeypatch)
    options = ops.CheckOptions(root=tmp_path, backup_dir=tmp_path / "backups")
    assert ops.cmd_check(options, as_json=False, quiet=True, notifier=notifier) == 1
    assert len(sent) == 1 and "磁盘空间" in sent[0]["text"]


# ---------------------------------------------------------------------------
# backup 任务
# ---------------------------------------------------------------------------


def _backup_runner(monkeypatch, out: Path, results: Optional[Dict[str, Tuple[int, str]]] = None):
    """假装 backup_data.py / gpg / 同步命令；记下每条命令。"""
    calls: List[List[str]] = []
    results = results or {}

    def fake_run(args, timeout=30):
        calls.append(list(args))
        if "backup_data.py" in args[1] if len(args) > 1 else False:
            if "backup" in results:
                return results["backup"]
            _backup(out, "deeptutor-backup-20261214-033000.tar.gz", 0)
            return 0, "备份完成\n"
        if args[0] == "gpg":
            if "gpg" in results:
                return results["gpg"]
            Path(args[args.index("-o") + 1]).write_bytes(b"encrypted")
            return 0, ""
        return results.get("sync", (0, ""))

    monkeypatch.setattr(ops, "run_command", fake_run)
    return calls


def test_backup_job_local_only_says_so(tmp_path: Path, monkeypatch) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    _backup_runner(monkeypatch, out)
    ok, message = ops.run_backup_job(tmp_path, tmp_path / "data", out, 14)
    assert ok and "只在本机" in message


def test_backup_job_failure_carries_the_tail_of_the_output(tmp_path: Path, monkeypatch) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    _backup_runner(
        monkeypatch, out, {"backup": (1, "读 plans.sqlite3 失败\n失败：完整性检查没通过\n")}
    )
    ok, message = ops.run_backup_job(tmp_path, tmp_path / "data", out, 14)
    assert not ok and "完整性检查没通过" in message


def test_backup_job_syncs_the_file_without_a_shell(tmp_path: Path, monkeypatch) -> None:
    out = tmp_path / "my backups"
    out.mkdir()
    calls = _backup_runner(monkeypatch, out)
    ok, message = ops.run_backup_job(
        tmp_path, tmp_path / "data", out, 14, sync_template="rclone copyto {file} remote:bk/"
    )
    assert ok and "已同步" in message
    sync = calls[-1]
    assert sync[:2] == ["rclone", "copyto"]
    assert sync[2].endswith("deeptutor-backup-20261214-033000.tar.gz") and " " in sync[2], (
        "路径里的空格不能把参数拆开"
    )


def test_backup_job_sync_failure_is_a_failure(tmp_path: Path, monkeypatch) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    _backup_runner(monkeypatch, out, {"sync": (1, "AccessDenied\n")})
    ok, message = ops.run_backup_job(
        tmp_path, tmp_path / "data", out, 14, sync_template="rclone copyto {file} r:"
    )
    assert not ok and "同步到别处失败" in message and "AccessDenied" in message


def test_backup_job_encrypts_then_uploads_the_encrypted_copy_and_removes_it(
    tmp_path: Path, monkeypatch
) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    secret = tmp_path / "passphrase"
    secret.write_text("correct horse\n", encoding="utf-8")
    calls = _backup_runner(monkeypatch, out)
    ok, message = ops.run_backup_job(
        tmp_path,
        tmp_path / "data",
        out,
        14,
        sync_template="scp {file} backup@host:/srv/",
        gpg_passphrase_file=secret,
    )
    assert ok and "已加密" in message and "已同步" in message
    gpg = next(call for call in calls if call[0] == "gpg")
    assert "--passphrase-file" in gpg and str(secret) in gpg
    assert "correct horse" not in " ".join(gpg), "口令只能走文件，不能出现在命令行"
    scp = calls[-1]
    assert scp[1].endswith(".tar.gz.gpg")
    assert not list(out.glob("*.gpg")), "加密副本传完就删，不在本机堆积"


def test_backup_job_encryption_without_a_destination_is_refused(
    tmp_path: Path, monkeypatch
) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    secret = tmp_path / "passphrase"
    secret.write_text("x\n", encoding="utf-8")
    _backup_runner(monkeypatch, out)
    ok, message = ops.run_backup_job(
        tmp_path, tmp_path / "data", out, 14, gpg_passphrase_file=secret
    )
    assert not ok and "--sync-cmd" in message
    assert not list(out.glob("*.gpg"))


def test_backup_job_missing_passphrase_file_fails_before_encrypting(
    tmp_path: Path, monkeypatch
) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    calls = _backup_runner(monkeypatch, out)
    ok, message = ops.run_backup_job(
        tmp_path, tmp_path / "data", out, 14, "x {file}", tmp_path / "nope"
    )
    assert not ok and "不存在" in message
    assert not any(call[0] == "gpg" for call in calls)


def test_backup_command_notifies_only_on_failure(tmp_path: Path, monkeypatch) -> None:
    out = tmp_path / "backups"
    out.mkdir()
    notifier = _notifier(tmp_path, monkeypatch)
    sent = _capture_posts(monkeypatch)

    _backup_runner(monkeypatch, out)
    assert ops.cmd_backup(tmp_path, tmp_path / "data", out, 14, "", None, notifier) == 0
    assert not sent

    _backup_runner(monkeypatch, out, {"backup": (1, "磁盘满了\n")})
    assert ops.cmd_backup(tmp_path, tmp_path / "data", out, 14, "", None, notifier) == 1
    assert len(sent) == 1 and "备份失败" in sent[0]["text"] and "磁盘满了" in sent[0]["text"]


def test_a_stale_archive_is_not_mistaken_for_the_new_one(tmp_path: Path) -> None:
    out = tmp_path / "backups"
    _backup(out, "deeptutor-backup-20261201-033000.tar.gz", 100)
    assert ops.newest_archive(out, ops.now() - 60) is None


# ---------------------------------------------------------------------------
# cron
# ---------------------------------------------------------------------------


def test_cron_text_has_both_jobs_with_absolute_paths(tmp_path: Path) -> None:
    text = ops.cron_text(
        tmp_path,
        "https://student.example.com",
        "/var/backups/deeptutor",
        "rclone copyto {file} r:b/",
        "/etc/deeptutor/pass",
    )
    lines = [line for line in text.splitlines() if line and not line.startswith("#")]
    backup = next(line for line in lines if " backup " in line)
    check = next(line for line in lines if " check " in line)
    assert backup.startswith("30 3 * * * root python3 ")
    assert str(tmp_path / "scripts" / "student_ops.py") in backup
    assert "--notify" in backup and "--gpg-passphrase-file /etc/deeptutor/pass" in backup
    assert "'rclone copyto {file} r:b/'" in backup
    assert (
        check.startswith("*/10 * * * * root ")
        and "--quiet" in check
        and "--url https://student.example.com" in check
    )
    assert "%" not in text, "cron 里 % 有特殊含义"


def test_cron_preview_installs_nothing_and_install_does_not_overwrite(
    tmp_path: Path, monkeypatch, capsys
) -> None:
    target = tmp_path / "deeptutor-ops"
    monkeypatch.setattr(ops, "CRON_FILE", str(target))
    assert ops.cmd_cron(tmp_path, False, False, "", "/b", "", "") == 0
    assert not target.exists()

    assert ops.cmd_cron(tmp_path, True, False, "", "/b", "", "") == 0
    jobs = [line for line in target.read_text(encoding="utf-8").splitlines() if " root " in line]
    assert len(jobs) == 2

    target.write_text("手改过的内容\n", encoding="utf-8")
    assert ops.cmd_cron(tmp_path, True, False, "", "/b", "", "") == 1
    assert target.read_text(encoding="utf-8") == "手改过的内容\n"
    assert ops.cmd_cron(tmp_path, True, True, "", "/b", "", "") == 0
    assert "student_ops.py" in target.read_text(encoding="utf-8")


def test_notify_test_command(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv(ops.WEBHOOK_ENV, raising=False)
    sent = _capture_posts(monkeypatch)
    hook = tmp_path / "hook"
    hook.write_text("https://example.invalid/hook\n", encoding="utf-8")
    os.chmod(hook, 0o600)
    code = ops.main(
        [
            "notify-test",
            "--webhook-file",
            str(hook),
            "--state-file",
            str(tmp_path / "s" / "state.json"),
        ]
    )
    assert code == 0 and len(sent) == 1
