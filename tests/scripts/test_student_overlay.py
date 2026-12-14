"""学生版 compose 覆盖文件的渲染结果：端口只绑回环、不拉 PocketBase、日志有上限。

这些是上线手册里"出事前就该拦住"的几条，写成测试，别让下一次改 docker-compose.yml 悄悄破坏它们。
渲染用 `docker compose config`，它不需要 Docker 守护进程，只要有 compose 插件；没有就跳过。
"""

from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "docker-compose.yml"
OVERLAY = ROOT / "docker-compose.student.yml"


def _compose_available() -> bool:
    docker = shutil.which("docker")
    if not docker:
        return False
    try:
        result = subprocess.run(
            [docker, "compose", "version", "--short"],
            capture_output=True,
            text=True,
            timeout=30,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return result.returncode == 0


needs_compose = pytest.mark.skipif(
    not _compose_available(), reason="docker compose plugin not installed"
)


def _render(*extra: str) -> dict:
    docker = shutil.which("docker")
    assert docker
    result = subprocess.run(
        [
            docker,
            "compose",
            "-f",
            str(BASE),
            "-f",
            str(OVERLAY),
            *extra,
            "config",
            "--format",
            "json",
        ],
        capture_output=True,
        text=True,
        timeout=60,
        cwd=ROOT,
        env={"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": str(ROOT)},
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@needs_compose
def test_student_stack_publishes_only_loopback_ports() -> None:
    services = _render()["services"]
    published = [
        (name, port)
        for name, service in services.items()
        for port in service.get("ports", [])
    ]
    assert published, "the app itself must still publish 8001 and 3782 for the reverse proxy"
    for name, port in published:
        assert port.get("host_ip") == "127.0.0.1", (name, port)
    assert {int(port["published"]) for _, port in published} == {8001, 3782}


@needs_compose
def test_student_stack_does_not_pull_or_start_pocketbase() -> None:
    config = _render()
    assert set(config["services"]) == {"deeptutor", "redis", "sandbox-runner"}
    assert "pocketbase" not in config["services"]["deeptutor"]["depends_on"]
    assert set(config["services"]["deeptutor"]["depends_on"]) == {"redis", "sandbox-runner"}


@needs_compose
def test_pocketbase_profile_still_never_publishes_a_port() -> None:
    config = _render("--profile", "pocketbase")
    assert "pocketbase" in config["services"]
    assert not config["services"]["pocketbase"].get("ports")


@needs_compose
def test_every_student_container_has_a_log_cap() -> None:
    for name, service in _render("--profile", "pocketbase")["services"].items():
        logging = service.get("logging") or {}
        assert logging.get("driver") == "json-file", name
        options = logging.get("options") or {}
        assert options.get("max-size") == "20m", name
        assert options.get("max-file") == "5", name


def test_dockerignore_keeps_the_whole_data_tree_out_of_the_build_context() -> None:
    lines = {
        line.strip()
        for line in (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    }
    assert "data/" in lines
