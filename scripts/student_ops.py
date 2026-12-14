#!/usr/bin/env python3
"""学生版服务器的一键运维：首次配置、带保护的启动、整机自检（只依赖标准库）。

把 openspec/student-deploy-runbook.md 里"容易漏、漏了就出事"的几步写成命令。在服务器上、仓库根目录运行：

    python3 scripts/student_ops.py init                  # 第 3 步：启动前写好 auth.json（已有的不会被改）
    python3 scripts/student_ops.py up                    # 第 4 步：带学生版覆盖文件启动，等容器健康，再自检
    python3 scripts/student_ops.py check                 # 第 8 步：上线前验收，也是日常巡检
    python3 scripts/student_ops.py check --url https://student.example.com
    python3 scripts/student_ops.py outside-check <服务器公网IP>   # 在你自己的电脑上跑：外面应该进不来

为什么要它：
- `docker compose` 要带两个 -f，少一个会把 8001 / 3782 / 8090 发布到所有网卡（Docker 自己写 iptables，
  防火墙拦不住）；`up` 永远带两个，并且在 auth.json 没写好（认证关着，所有人都是管理员）时拒绝启动。
- `check` 逐项核对手册里的"预期结果"：认证真的开着、端口只绑回环、容器健康、备份够新、证书没过期……
  每项给出通过 / 警告 / 失败，失败时退出码为 1，可以接定时任务和告警。

check 不会改任何东西，也不会调用会创建账号的接口。
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import http.client
import json
from pathlib import Path
import re
import shutil
import socket
import ssl
import stat
import subprocess
import sys
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib import error, request
from urllib.parse import urlsplit

try:  # Windows 控制台里中文可能编码不了：宁可显示成问号，也别让脚本崩
    sys.stdout.reconfigure(errors="replace")  # type: ignore[attr-defined]
except Exception:  # pragma: no cover - 只在非常老的 Python 上
    pass

ROOT = Path(__file__).resolve().parent.parent
COMPOSE_FILES = ("docker-compose.yml", "docker-compose.student.yml")
MIN_COMPOSE = (2, 24, 4)
EXPECTED_CONTAINERS = ("deeptutor", "deeptutor-redis", "deeptutor-sandbox-runner")
DEFAULT_BACKEND_PORT = 8001
DEFAULT_FRONTEND_PORT = 3782
# 这些端口从外面必须连不上；80 / 443 是反向代理，应该连得上。
INTERNAL_PORTS = (3782, 8001, 8090, 6379, 8900)
BACKUP_NAME_RE = re.compile(r"^deeptutor-backup-\d{8}-\d{6}\.tar\.gz$")
DEFAULT_BACKUP_DIR = "/var/backups/deeptutor"

AUTH_JSON_TEMPLATE: Dict[str, Any] = {
    "enabled": True,
    "token_expire_hours": 24,
    "cookie_secure": True,
}

OK, WARN, FAIL, INFO = "ok", "warn", "fail", "info"
MARKS = {OK: "[ ok ]", WARN: "[WARN]", FAIL: "[FAIL]", INFO: "[info]"}


@dataclass
class Result:
    level: str
    name: str
    detail: str = ""
    hint: str = ""


# ---------------------------------------------------------------------------
# 外部世界的入口：测试里替换它们
# ---------------------------------------------------------------------------


def run_command(args: Sequence[str], timeout: float = 30) -> Tuple[int, str]:
    """运行外部命令（不经过 shell）；命令不存在时返回 (127, 原因)。"""
    try:
        done = subprocess.run(
            list(args), capture_output=True, text=True, timeout=timeout, check=False
        )
    except FileNotFoundError:
        return 127, f"找不到命令 {args[0]}"
    except subprocess.TimeoutExpired:
        return 124, f"{args[0]} 超时（{timeout:g} 秒）"
    except OSError as exc:
        return 126, str(exc)
    return done.returncode, (done.stdout or "") + (done.stderr or "")


def http_get(url: str, timeout: float = 10) -> Tuple[int, str]:
    """GET 一个地址，返回 (状态码, 正文)；4xx / 5xx 也带回正文，连不上或证书不对抛 OSError。"""
    req = request.Request(url, headers={"User-Agent": "deeptutor-student-ops"})
    try:
        with request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 地址来自运维自己的命令行
            return resp.status, resp.read(65536).decode("utf-8", "replace")
    except error.HTTPError as exc:
        return exc.code, exc.read(65536).decode("utf-8", "replace")
    except error.URLError as exc:
        raise OSError(str(exc.reason)) from exc


def http_head_no_redirect(host: str, path: str, timeout: float = 10) -> Tuple[int, str]:
    """对 http://host/path 发一次不跟随跳转的 GET，返回 (状态码, Location)。"""
    conn = http.client.HTTPConnection(host, timeout=timeout)
    try:
        conn.request("GET", path, headers={"User-Agent": "deeptutor-student-ops"})
        resp = conn.getresponse()
        return resp.status, resp.getheader("Location") or ""
    finally:
        conn.close()


def certificate_days_left(host: str, port: int = 443, timeout: float = 10) -> float:
    context = ssl.create_default_context()
    with socket.create_connection((host, port), timeout=timeout) as sock:
        with context.wrap_socket(sock, server_hostname=host) as tls:
            cert = tls.getpeercert()
    return (ssl.cert_time_to_seconds(cert["notAfter"]) - time.time()) / 86400


def tcp_reachable(host: str, port: int, timeout: float = 4) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def disk_usage(path: Path) -> Tuple[int, int]:
    usage = shutil.disk_usage(path)
    return usage.free, usage.total


def now() -> float:
    return time.time()


# ---------------------------------------------------------------------------
# 读配置
# ---------------------------------------------------------------------------


def read_json_object(path: Path) -> Optional[Dict[str, Any]]:
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return loaded if isinstance(loaded, dict) else None


def settings_dir(root: Path) -> Path:
    return root / "data" / "user" / "settings"


def ports_from_settings(root: Path) -> Tuple[int, int]:
    system = read_json_object(settings_dir(root) / "system.json") or {}

    def pick(key: str, default: int) -> int:
        try:
            port = int(str(system.get(key)).strip())
        except (TypeError, ValueError):
            return default
        return port if 1 <= port <= 65535 else default

    return pick("backend_port", DEFAULT_BACKEND_PORT), pick("frontend_port", DEFAULT_FRONTEND_PORT)


def parse_version(text: str) -> Optional[Tuple[int, int, int]]:
    match = re.search(r"(\d+)\.(\d+)\.(\d+)", text)
    return tuple(int(part) for part in match.groups()) if match else None  # type: ignore[return-value]


def auth_problems(auth: Optional[Dict[str, Any]]) -> List[str]:
    """auth.json 里会让学生版不安全的问题；空列表表示可以启动。"""
    if auth is None:
        return ["data/user/settings/auth.json 不存在或不是合法 JSON：全新服务器认证是关的，所有人都是管理员"]
    problems = []
    if auth.get("enabled") is not True:
        problems.append("auth.json 里 enabled 不是 true：认证关着，谁打开谁就是管理员")
    if auth.get("cookie_secure") is not True:
        problems.append("auth.json 里 cookie_secure 不是 true：登录 Cookie 会在明文 HTTP 上传输")
    return problems


# ---------------------------------------------------------------------------
# init
# ---------------------------------------------------------------------------


def cmd_init(root: Path) -> int:
    settings = settings_dir(root)
    settings.mkdir(parents=True, exist_ok=True)
    auth_path = settings / "auth.json"
    existing = read_json_object(auth_path) if auth_path.exists() else None
    if auth_path.exists():
        problems = auth_problems(existing)
        if problems:
            print("auth.json 已经存在，但不适合学生版（这个命令不会改已有文件，请自己改）：")
            for item in problems:
                print(f"  - {item}")
            print(f"期望的内容：\n{json.dumps(AUTH_JSON_TEMPLATE, indent=2)}")
            return 1
        print(f"auth.json 已经写好（登录有效期 {existing.get('token_expire_hours', 24)} 小时），保持不变。")
    else:
        auth_path.write_text(json.dumps(AUTH_JSON_TEMPLATE, indent=2) + "\n", encoding="utf-8")
        print(f"已写入 {auth_path}：认证打开，登录 Cookie 只走 HTTPS，有效期 24 小时。")
    print()
    print("下一步（顺序不能乱，见 openspec/student-deploy-runbook.md）：")
    print("  1. python3 scripts/student_ops.py up        启动，并等容器健康")
    print("  2. 在你自己的电脑上：ssh -L 3782:127.0.0.1:3782 <用户>@<服务器>，打开 http://127.0.0.1:3782/ 建管理员")
    print("  3. 配 HTTPS 反向代理（手册第 6 步），然后：python3 scripts/student_ops.py check --url https://你的域名")
    return 0


# ---------------------------------------------------------------------------
# check
# ---------------------------------------------------------------------------


@dataclass
class CheckOptions:
    root: Path
    url: str = ""
    backup_dir: Path = Path(DEFAULT_BACKUP_DIR)
    max_backup_age_hours: float = 30.0
    verify_backup: bool = False
    before_admin: bool = False


def check_docker() -> List[Result]:
    results: List[Result] = []
    code, out = run_command(["docker", "version", "--format", "{{.Server.Version}}"])
    if code != 0:
        results.append(
            Result(
                FAIL,
                "Docker 守护进程",
                out.strip().splitlines()[-1] if out.strip() else "连不上",
                "systemctl enable --now docker；当前账号要能用 docker（root 或在 docker 组里）",
            )
        )
        return results
    results.append(Result(OK, "Docker 守护进程", f"版本 {out.strip()}"))
    code, out = run_command(["docker", "compose", "version", "--short"])
    version = parse_version(out) if code == 0 else None
    if version is None:
        results.append(Result(FAIL, "Docker Compose 插件", "没装", "按 Docker 官方文档装 compose 插件，要 2.24.4 及以上"))
    elif version < MIN_COMPOSE:
        results.append(
            Result(
                FAIL,
                "Docker Compose 版本",
                ".".join(map(str, version)),
                "覆盖文件用了 !override / !reset，要 2.24.4 及以上",
            )
        )
    else:
        results.append(Result(OK, "Docker Compose 版本", ".".join(map(str, version))))
    code, out = run_command(["systemctl", "is-enabled", "docker"])
    if code == 127:
        pass
    elif out.strip() == "enabled":
        results.append(Result(OK, "Docker 开机自启", "enabled"))
    else:
        results.append(Result(WARN, "Docker 开机自启", out.strip() or "未启用", "systemctl enable docker：不然服务器重启后站点起不来"))
    return results


def check_clock() -> List[Result]:
    code, out = run_command(["timedatectl", "show", "-p", "NTPSynchronized", "--value"])
    if code != 0:
        return []
    if out.strip() == "yes":
        return [Result(OK, "系统时钟", "已和时间服务器同步")]
    return [Result(WARN, "系统时钟", "没有同步", "登录有效期按时钟算；timedatectl set-ntp true")]


def check_config(root: Path) -> List[Result]:
    results: List[Result] = []
    settings = settings_dir(root)
    auth = read_json_object(settings / "auth.json")
    problems = auth_problems(auth)
    if problems:
        for item in problems:
            results.append(Result(FAIL, "auth.json", item, "python3 scripts/student_ops.py init（已有文件要自己改，它不会覆盖）"))
    else:
        assert auth is not None
        results.append(Result(OK, "auth.json", f"认证打开，Cookie 仅 HTTPS，登录有效期 {auth.get('token_expire_hours', 24)} 小时"))
    system = read_json_object(settings / "system.json") or {}
    try:
        workers = int(system.get("backend_workers", 1))
    except (TypeError, ValueError):
        workers = 1
    if workers > 1:
        results.append(
            Result(FAIL, "backend_workers", f"{workers}", "登录失败限次和中转站状态存在进程内存里，多进程各算各的；改回 1")
        )
    integrations = read_json_object(settings / "integrations.json") or {}
    if str(integrations.get("pocketbase_url") or "").strip():
        results.append(Result(WARN, "PocketBase", "integrations.pocketbase_url 不为空", "学生版用本地 JSON/SQLite，不该启用 PocketBase；清空它"))
    return results


def parse_published_hosts(ports_text: str) -> List[str]:
    """从 `docker ps` 的 Ports 列取出所有发布出来的宿主机地址（IP:端口）。"""
    hosts = []
    for part in ports_text.split(","):
        part = part.strip()
        if "->" not in part:
            continue
        hosts.append(part.split("->", 1)[0].strip())
    return hosts


def host_ip(published: str) -> str:
    if published.startswith("["):
        return published[1 : published.index("]")]
    return published.rsplit(":", 1)[0]


def check_containers() -> List[Result]:
    code, out = run_command(["docker", "ps", "--format", "{{json .}}"])
    if code != 0:
        return [Result(FAIL, "容器列表", out.strip()[:200], "docker ps 失败")]
    containers: Dict[str, Dict[str, str]] = {}
    for line in out.splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        containers[str(row.get("Names", ""))] = row
    results: List[Result] = []
    for name in EXPECTED_CONTAINERS:
        row = containers.get(name)
        if row is None:
            results.append(
                Result(
                    FAIL,
                    f"容器 {name}",
                    "没在运行",
                    "python3 scripts/student_ops.py up；看原因：docker compose -f docker-compose.yml -f docker-compose.student.yml logs --tail 100",
                )
            )
            continue
        status = str(row.get("Status", ""))
        if "(healthy)" in status:
            results.append(Result(OK, f"容器 {name}", status))
        elif "starting" in status:
            results.append(Result(WARN, f"容器 {name}", status, "还在启动（首次最多一两分钟），稍后再查"))
        else:
            results.append(Result(FAIL, f"容器 {name}", status, f"docker logs --tail 100 {name}"))
    if "pocketbase" in containers:
        results.append(Result(WARN, "容器 pocketbase", "在运行", "学生版不用它；多半是没带学生版覆盖文件启动的，用 student_ops.py up 重起"))
    if not containers:
        return results
    exposed = []
    for name, row in containers.items():
        for published in parse_published_hosts(str(row.get("Ports", ""))):
            if host_ip(published) not in ("127.0.0.1", "::1"):
                exposed.append(f"{name} {published}")
    if exposed:
        results.append(
            Result(
                FAIL,
                "端口只绑本机",
                "对外发布了：" + "；".join(exposed),
                "没带 docker-compose.student.yml 启动的典型症状：python3 scripts/student_ops.py up 重起；Docker 写 iptables，ufw 拦不住",
            )
        )
    else:
        results.append(Result(OK, "端口只绑本机", "发布的端口都在 127.0.0.1"))
    present = [name for name in EXPECTED_CONTAINERS if name in containers]
    if present:
        code, out = run_command(
            ["docker", "inspect", "--format", "{{.Name}}|{{json .HostConfig.LogConfig.Config}}", *present]
        )
        uncapped = []
        for line in out.splitlines() if code == 0 else []:
            name, _, raw = line.partition("|")
            try:
                options = json.loads(raw) or {}
            except ValueError:
                options = {}
            if not options.get("max-size"):
                uncapped.append(name.lstrip("/"))
        if uncapped:
            results.append(Result(WARN, "容器日志上限", "没有上限：" + "、".join(uncapped), "日志会一直涨到把系统盘写满；用 student_ops.py up 重起"))
        elif code == 0:
            results.append(Result(OK, "容器日志上限", "都有滚动上限"))
    return results


def _json_body(text: str) -> Optional[Dict[str, Any]]:
    try:
        loaded = json.loads(text)
    except ValueError:
        return None
    return loaded if isinstance(loaded, dict) else None


def check_auth_live(label: str, base: str, before_admin: bool) -> List[Result]:
    """对着一个地址问"认证开了没有"：匿名请求必须是 enabled=true、authenticated=false。"""
    try:
        code, body = http_get(f"{base}/api/auth/status")
    except OSError as exc:
        return [Result(FAIL, f"{label} 认证状态", f"连不上：{exc}", "容器没起来，或这个地址没指向学生版")]
    status = _json_body(body)
    if code != 200 or status is None:
        return [Result(FAIL, f"{label} 认证状态", f"HTTP {code}，不是预期的 JSON", "前端到后端的转发有问题：docker logs --tail 100 deeptutor")]
    if status.get("enabled") is not True:
        return [
            Result(
                FAIL,
                f"{label} 认证状态",
                "认证是关着的：所有来访的人都是管理员",
                "先 docker compose stop，写好 auth.json（student_ops.py init），再 up",
            )
        ]
    if status.get("authenticated") is True:
        return [Result(FAIL, f"{label} 认证状态", "没登录也被当成已登录", "认证配置异常，别对外开放")]
    results = [Result(OK, f"{label} 认证状态", "认证打开，匿名请求未登录")]
    try:
        code, body = http_get(f"{base}/api/auth/is_first_user")
    except OSError:
        return results
    first = _json_body(body) or {}
    if first.get("is_first_user") is True:
        if before_admin:
            results.append(Result(INFO, f"{label} 管理员", "还没建管理员", "走 SSH 隧道建（手册第 5 步），建好之前不要对外开放"))
        else:
            results.append(
                Result(
                    FAIL,
                    f"{label} 管理员",
                    "还没建管理员：第一个打开 /register 的人会成为管理员",
                    "立刻走 SSH 隧道建管理员（手册第 5 步），建好之前别对外开放",
                )
            )
    else:
        results.append(Result(OK, f"{label} 注册", "已关闭，只有管理员能建账号"))
    return results


def check_local_http(root: Path, before_admin: bool) -> List[Result]:
    backend, frontend = ports_from_settings(root)
    results: List[Result] = []
    try:
        code, body = http_get(f"http://127.0.0.1:{backend}/health/ready")
    except OSError as exc:
        results.append(Result(FAIL, "后端健康检查", f"连不上：{exc}", "docker logs --tail 100 deeptutor"))
    else:
        ready = (_json_body(body) or {}).get("status") == "ready"
        if code == 200 and ready:
            results.append(Result(OK, "后端健康检查", "/health/ready = ready"))
        else:
            results.append(Result(FAIL, "后端健康检查", f"HTTP {code} {body[:80]}", "docker logs --tail 100 deeptutor"))
    results.extend(check_auth_live("本机", f"http://127.0.0.1:{frontend}", before_admin))
    return results


def check_files(root: Path) -> List[Result]:
    results: List[Result] = []
    auth_dir = root / "data" / "system" / "auth"
    names = ("auth_secret", "users.json")
    missing = [name for name in names if not (auth_dir / name).exists()]
    if len(missing) == len(names):
        return [Result(INFO, "密钥文件权限", "还没有账号文件（第一个管理员还没建）")]
    loose = []
    for name in names:
        path = auth_dir / name
        try:
            mode = stat.S_IMODE(path.stat().st_mode)
        except OSError:
            continue
        if mode & 0o077:
            loose.append(f"{name} {mode:o}")
    if loose:
        results.append(Result(WARN, "密钥文件权限", "同组或其他用户能读：" + "、".join(loose), f"chmod 600 {auth_dir}/auth_secret {auth_dir}/users.json"))
    else:
        results.append(Result(OK, "密钥文件权限", "auth_secret、users.json 只有属主能读"))
    return results


def check_disk(root: Path) -> List[Result]:
    target = root / "data"
    if not target.exists():
        target = root
    try:
        free, total = disk_usage(target)
    except OSError as exc:
        return [Result(WARN, "磁盘空间", str(exc))]
    pct = free * 100 / total if total else 0
    detail = f"剩余 {free / 1024**3:.1f} GB（{pct:.0f}%）"
    if pct < 10:
        return [Result(FAIL, "磁盘空间", detail, "学生照片会一直涨：清旧备份、扩盘；写满后站点会坏")]
    if pct < 20:
        return [Result(WARN, "磁盘空间", detail, "该规划扩盘了：du -sh data；ls /var/backups/deeptutor")]
    return [Result(OK, "磁盘空间", detail)]


def check_backup(options: CheckOptions) -> List[Result]:
    level_missing = WARN if options.before_admin else FAIL
    try:
        archives = sorted(
            (path for path in options.backup_dir.iterdir() if BACKUP_NAME_RE.match(path.name)),
            key=lambda path: path.stat().st_mtime,
        )
    except OSError:
        archives = []
    if not archives:
        return [
            Result(
                level_missing,
                "备份",
                f"{options.backup_dir} 里没有备份包",
                "手册第 9 步：先手动做一次，再装每天的定时任务；备份要同步到另一台机器",
            )
        ]
    newest = archives[-1]
    age_hours = (now() - newest.stat().st_mtime) / 3600
    results = []
    if age_hours > options.max_backup_age_hours:
        results.append(
            Result(
                FAIL,
                "备份新鲜度",
                f"最新一份 {newest.name} 已经 {age_hours:.0f} 小时没更新",
                "定时任务可能一直在失败：tail /var/log/deeptutor-backup.log",
            )
        )
    else:
        results.append(Result(OK, "备份新鲜度", f"{newest.name}（{age_hours:.1f} 小时前）"))
    if stat.S_IMODE(newest.stat().st_mode) & 0o077:
        results.append(Result(WARN, "备份权限", f"{newest.name} 同组或其他用户能读", "备份包是机密：chmod 600"))
    if options.verify_backup:
        code, out = run_command(
            [sys.executable, str(options.root / "scripts" / "backup_data.py"), "verify", str(newest)],
            timeout=1800,
        )
        if code == 0:
            results.append(Result(OK, "备份校验", "最新一份通过完整检查"))
        else:
            results.append(Result(FAIL, "备份校验", (out.strip().splitlines() or ["失败"])[-1], "这份备份不能用，重做一份"))
    return results


def check_public_url(url: str, before_admin: bool) -> List[Result]:
    parts = urlsplit(url)
    host = parts.hostname or ""
    results: List[Result] = []
    if parts.scheme != "https" or not host:
        return [Result(FAIL, "公网地址", url, "要写成 https://域名，学生版只走 HTTPS")]
    base = f"https://{parts.netloc}"
    try:
        code, _ = http_get(f"{base}/login")
    except OSError as exc:
        return [Result(FAIL, "公网 HTTPS", f"打不开：{exc}", "域名解析、80/443 放行、反向代理和证书（手册第 6 步）")]
    if code == 200:
        results.append(Result(OK, "公网 HTTPS", f"{base}/login 返回 200，证书有效"))
    else:
        results.append(Result(FAIL, "公网 HTTPS", f"{base}/login 返回 {code}", "反向代理没指到 127.0.0.1:3782？"))
    try:
        days = certificate_days_left(host, parts.port or 443)
    except (OSError, ssl.SSLError, KeyError, ValueError):
        days = None
    if days is not None:
        detail = f"还剩 {days:.0f} 天"
        if days < 3:
            results.append(Result(FAIL, "证书有效期", detail, "Caddy 一般自动续期：journalctl -u caddy 看原因"))
        elif days < 14:
            results.append(Result(WARN, "证书有效期", detail, "快到期了：journalctl -u caddy 看续期有没有出错"))
        else:
            results.append(Result(OK, "证书有效期", detail))
    try:
        redirect_code, location = http_head_no_redirect(parts.netloc, "/login")
    except OSError:
        redirect_code, location = 0, ""
    if redirect_code in (301, 302, 307, 308) and location.startswith("https://"):
        results.append(Result(OK, "HTTP 自动跳 HTTPS", f"{redirect_code} → {location}"))
    elif redirect_code:
        results.append(Result(WARN, "HTTP 自动跳 HTTPS", f"{redirect_code} {location}".strip(), "学生输入 http:// 时应该自动跳到 https://"))
    results.extend(check_auth_live("公网", base, before_admin))
    return results


def run_checks(options: CheckOptions) -> List[Result]:
    results: List[Result] = []
    docker_results = check_docker()
    results += docker_results
    results += check_clock()
    results += check_config(options.root)
    if not any(r.level == FAIL and r.name == "Docker 守护进程" for r in docker_results):
        results += check_containers()
    results += check_local_http(options.root, options.before_admin)
    results += check_files(options.root)
    results += check_disk(options.root)
    results += check_backup(options)
    if options.url:
        results += check_public_url(options.url, options.before_admin)
    return results


def summarize(results: Sequence[Result]) -> Tuple[int, int, int]:
    return (
        sum(1 for r in results if r.level == OK),
        sum(1 for r in results if r.level == WARN),
        sum(1 for r in results if r.level == FAIL),
    )


def print_results(results: Sequence[Result], quiet: bool) -> None:
    _, warn, fail = summarize(results)
    if quiet and not warn and not fail:
        return  # 定时任务里一切正常就不出声，免得每次都发一封 cron 邮件
    for result in results:
        if quiet and result.level in (OK, INFO):
            continue
        line = f"{MARKS[result.level]} {result.name}"
        if result.detail:
            line += f"：{result.detail}"
        print(line)
        if result.hint and result.level in (WARN, FAIL, INFO):
            print(f"        → {result.hint}")
    ok, warn, fail = summarize(results)
    print(f"共 {len(results)} 项：通过 {ok}，警告 {warn}，失败 {fail}")


def cmd_check(options: CheckOptions, as_json: bool, quiet: bool) -> int:
    results = run_checks(options)
    if as_json:
        print(json.dumps([asdict(r) for r in results], ensure_ascii=False, indent=2))
    else:
        print_results(results, quiet)
    return 1 if summarize(results)[2] else 0


# ---------------------------------------------------------------------------
# up
# ---------------------------------------------------------------------------


def compose_command(root: Path, build: bool) -> List[str]:
    args = [sys.executable, str(root / "scripts" / "docker_compose.py")]
    for name in COMPOSE_FILES:
        args += ["-f", name]
    args += ["up", "-d"]
    if build:
        args.append("--build")
    return args


def wait_for_healthy(timeout_seconds: float) -> bool:
    deadline = now() + timeout_seconds
    while True:
        code, out = run_command(["docker", "ps", "--filter", "name=^deeptutor$", "--format", "{{.Status}}"])
        if code == 0 and "(healthy)" in out:
            return True
        if now() >= deadline:
            return False
        time.sleep(3)
        print(".", end="", flush=True)


def cmd_up(root: Path, build: bool, wait: float, run_check: bool, options: CheckOptions) -> int:
    problems = auth_problems(read_json_object(settings_dir(root) / "auth.json"))
    if problems:
        print("不启动：认证没配好，启动后第一个打开页面的人会成为管理员。")
        for item in problems:
            print(f"  - {item}")
        print("先运行：python3 scripts/student_ops.py init")
        return 1
    for name in COMPOSE_FILES:
        if not (root / name).is_file():
            print(f"不启动：{root / name} 不存在（要在仓库根目录运行）。")
            return 1
    code, out = run_command(["docker", "compose", "version", "--short"])
    version = parse_version(out) if code == 0 else None
    if version is None or version < MIN_COMPOSE:
        print("不启动：Docker Compose 要 2.24.4 及以上（覆盖文件用了 !override / !reset）。")
        return 1
    command = compose_command(root, build)
    print("运行：" + " ".join(["python3", "scripts/docker_compose.py", *command[2:]]))
    if subprocess.call(command, cwd=root) != 0:
        print("启动命令失败，看上面的输出。拉不到基础镜像见手册第 4 步的说明。")
        return 1
    print(f"等 deeptutor 容器健康（最多 {wait:g} 秒）", end="", flush=True)
    healthy = wait_for_healthy(wait)
    print()
    if not healthy:
        print("容器一直没变健康：docker logs --tail 100 deeptutor")
    if not run_check:
        return 0 if healthy else 1
    print()
    status = cmd_check(options, as_json=False, quiet=False)
    return status if healthy else 1


# ---------------------------------------------------------------------------
# outside-check：在你自己的电脑上跑
# ---------------------------------------------------------------------------


def cmd_outside_check(host: str) -> int:
    failed = False
    print(f"从这台机器探测 {host}（每个端口最多等 4 秒）：")
    for port in INTERNAL_PORTS:
        if tcp_reachable(host, port):
            failed = True
            print(f"{MARKS[FAIL]} 端口 {port} 能从外面连上，不该开放")
        else:
            print(f"{MARKS[OK]} 端口 {port} 连不上（正确）")
    if not tcp_reachable(host, 443):
        print(f"{MARKS[WARN]} 端口 443 连不上：HTTPS 反向代理还没配好，或安全组没放行")
    else:
        print(f"{MARKS[OK]} 端口 443 能连上")
    if failed:
        print("有内部端口对外开放：用 python3 scripts/student_ops.py up 重起（要带学生版覆盖文件），并检查云厂商安全组。")
        return 1
    return 0


# ---------------------------------------------------------------------------
# 命令行
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="学生版服务器运维：init / up / check / outside-check")
    parser.add_argument("--root", default=str(ROOT), help="仓库根目录（默认是脚本所在仓库）")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("init", help="启动前写好 auth.json（已有的不改）")

    up = sub.add_parser("up", help="带学生版覆盖文件启动，等容器健康，再自检")
    up.add_argument("--no-build", action="store_true", help="不重新构建镜像（回滚、重启时用）")
    up.add_argument("--wait", type=float, default=300, help="等容器健康的最长秒数（默认 300）")
    up.add_argument("--no-check", action="store_true", help="启动后不跑自检")

    check = sub.add_parser("check", help="整机自检：配置、容器、端口、认证、备份、证书")
    check.add_argument("--url", default="", help="公网地址，例如 https://student.example.com；给了才检查证书和跳转")
    check.add_argument("--backup-dir", default=DEFAULT_BACKUP_DIR)
    check.add_argument("--max-backup-age-hours", type=float, default=30)
    check.add_argument("--verify-backup", action="store_true", help="把最新备份完整校验一遍（较慢）")
    check.add_argument("--before-admin", action="store_true", help="首次上线、管理员还没建时用：这种状态不算失败")
    check.add_argument("--json", action="store_true", help="输出 JSON")
    check.add_argument("--quiet", action="store_true", help="只显示警告和失败（给定时任务用）")

    outside = sub.add_parser("outside-check", help="在你自己的电脑上跑：内部端口从外面应该连不上")
    outside.add_argument("host", help="服务器公网 IP 或域名")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    root = Path(args.root).resolve()
    if args.command == "init":
        return cmd_init(root)
    if args.command == "outside-check":
        return cmd_outside_check(args.host)
    if args.command == "up":
        options = CheckOptions(root=root, before_admin=True)
        return cmd_up(root, not args.no_build, args.wait, not args.no_check, options)
    options = CheckOptions(
        root=root,
        url=args.url,
        backup_dir=Path(args.backup_dir),
        max_backup_age_hours=args.max_backup_age_hours,
        verify_backup=args.verify_backup,
        before_admin=args.before_admin,
    )
    return cmd_check(options, args.json, args.quiet)


if __name__ == "__main__":
    raise SystemExit(main())
