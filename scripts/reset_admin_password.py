#!/usr/bin/env python3
"""重置一个账号的密码：管理员忘了密码、进不去管理页面时用。

在服务器上，以应用自己的账号进容器运行（不要用 root：root 写出的账号文件，应用读不了）：

    docker compose exec -it -u deeptutor deeptutor python scripts/reset_admin_password.py admin

按提示输入两遍新密码（不回显，也不进 shell 历史）。会发生的事：
- 账号文件里这个账号的密码换成新的，它之前所有已登录的浏览器立刻被踢下线；
- 默认不要求下次登录再改密码（管理员是自己选的密码）；给学生重置时加 --force-change；
- “登录失败次数”记在服务进程的内存里，这个脚本清不掉：刚被锁住就等 10 分钟，或重启一次容器。
找不到账号、或账号是 auth.json 里配置的引导管理员时，脚本说明原因并退出，不改任何东西。
"""

from __future__ import annotations

import argparse
import getpass
import os
from pathlib import Path
import sys
from typing import Optional, Sequence

ROOT = Path(__file__).resolve().parent.parent
MIN_PASSWORD_LENGTH = 8  # 与管理员页“重置密码”接口的要求一致


def read_new_password(from_stdin: bool) -> str:
    if from_stdin:
        password = sys.stdin.readline().rstrip("\r\n")
    else:
        password = getpass.getpass("新密码：")
        if password != getpass.getpass("再输一遍："):
            raise SystemExit("两次输入不一致，什么都没改。")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise SystemExit(f"密码至少 {MIN_PASSWORD_LENGTH} 位，什么都没改。")
    return password


def refuse_root_when_data_is_owned_by_someone_else(users_file: Path) -> None:
    """root 写出的账号文件属主是 root，之后应用进程（uid 1000）读写都会失败，等于把站点弄坏。"""
    geteuid = getattr(os, "geteuid", None)
    if geteuid is None or geteuid() != 0 or not users_file.exists():
        return
    if users_file.stat().st_uid != 0:
        raise SystemExit(
            "不要用 root 运行：账号文件属于应用账号，root 写入后应用会读不了。\n"
            "请加 -u deeptutor：docker compose exec -it -u deeptutor deeptutor "
            "python scripts/reset_admin_password.py <用户名>"
        )


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="重置一个账号的密码（服务不用停）")
    parser.add_argument("username", help="要重置的用户名，例如 admin")
    parser.add_argument(
        "--force-change",
        action="store_true",
        help="要求该账号下次登录时自己改密码（给学生重置时用）",
    )
    parser.add_argument(
        "--password-stdin",
        action="store_true",
        help="从标准输入读一行新密码（脚本化用；默认交互输入）",
    )
    args = parser.parse_args(argv)

    sys.path.insert(0, str(ROOT))
    from deeptutor.multi_user import identity
    from deeptutor.services.auth import hash_password

    refuse_root_when_data_is_owned_by_someone_else(identity.USERS_FILE)
    stored = identity.load_users()
    if args.username not in stored:
        configured = identity._env_bootstrap_admin()[0]
        if configured and configured == args.username:
            print(
                f"{args.username} 是 data/user/settings/auth.json 里配置的引导管理员，"
                "它的密码不在账号文件里：改那个文件里的 password_hash 后重启容器。",
                file=sys.stderr,
            )
        else:
            names = "、".join(sorted(stored)) or "（账号文件里还没有任何账号）"
            print(f"找不到账号 {args.username}。现有账号：{names}", file=sys.stderr)
        return 1

    password = read_new_password(args.password_stdin)
    if identity.set_password(args.username, hash_password(password)) is None:
        print("写入失败：账号在这期间被删掉了。", file=sys.stderr)
        return 1
    identity.set_must_change_password(args.username, args.force_change)
    print(
        f"已重置 {args.username} 的密码，它之前所有已登录的浏览器都已被踢下线。"
        + ("下次登录需要自己再改一次密码。" if args.force_change else "")
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
