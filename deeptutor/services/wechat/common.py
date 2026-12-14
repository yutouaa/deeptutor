"""各种机器人处理器共用的小东西。"""

from __future__ import annotations

import unicodedata


class BotGone(Exception):
    """这个机器人不用再跑了：被解绑、配对被锁、账号不能用了。

    ``reason`` 是稳定的短码，只写进日志和审计，不给用户看。
    """

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def normalize_text(text: str | None) -> str:
    """全角转半角、去首尾空白：用户在手机上打出来的 ``／帮助``、``１２３４`` 也认得。"""
    return unicodedata.normalize("NFKC", text or "").strip()


__all__ = ["BotGone", "normalize_text"]
