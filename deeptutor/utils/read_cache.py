"""小配置文件的读取缓存：文件没变就不重新读、不重新解析。

一轮提问要把账号表、模型目录、技能说明、各阶段参数这些小文件来回读几十遍，每次都是「打开、
解析、规范化」。人少时感觉不到，几十个人同时提问时，这些重复劳动会把所有人的出字一起拖慢。

判断「没变」看文件的签名（修改时间、大小、inode）。刚写过的文件不放进缓存：文件系统的时间
刻度只有几毫秒，同一刻度里连写两次，签名可能一模一样，那样会读到旧内容。
"""

from __future__ import annotations

from collections import OrderedDict
from copy import deepcopy
from functools import lru_cache
import os
from pathlib import Path
import threading
import time
from typing import Any, Generic, TypeVar

import yaml

T = TypeVar("T")
Signature = tuple[int, int, int]

# 远大于常见文件系统的时间刻度（ext4 约 4 毫秒，部分网络盘 10 毫秒）。
_SETTLE_NS = 100_000_000


def file_signature(path: str | Path) -> Signature | None:
    """文件现在的签名；读不到时为 ``None``。要在读内容**之前**取。"""
    try:
        info = os.stat(path)
    except OSError:
        return None
    return info.st_mtime_ns, info.st_size, info.st_ino


class FileReadCache(Generic[T]):
    """路径 → 解析结果，只在签名一致时命中。

    存进来的对象会原样交给每个读取者，所以放不可变的东西（文本、元组），或者由调用方在取出
    之后自己复制。
    """

    def __init__(self, max_entries: int = 256) -> None:
        self._entries: OrderedDict[str, tuple[Signature, T]] = OrderedDict()
        self._max_entries = max_entries
        self._lock = threading.Lock()

    def get(self, path: str | Path, signature: Signature | None) -> T | None:
        if signature is None:
            return None
        with self._lock:
            entry = self._entries.get(str(path))
        return entry[1] if entry is not None and entry[0] == signature else None

    def put(self, path: str | Path, signature: Signature | None, value: T) -> None:
        if signature is None or time.time_ns() - signature[0] < _SETTLE_NS:
            return
        with self._lock:
            self._entries[str(path)] = (signature, value)
            self._entries.move_to_end(str(path))
            while len(self._entries) > self._max_entries:
                self._entries.popitem(last=False)

    def forget(self, path: str | Path) -> None:
        with self._lock:
            self._entries.pop(str(path), None)


@lru_cache(maxsize=512)
def _parsed_yaml(text: str) -> Any:
    return yaml.safe_load(text)


def safe_load_yaml_text(text: str) -> Any:
    """``yaml.safe_load``，同样的文本只解析一次；每次返回独立的一份，改它不影响别人。"""
    return deepcopy(_parsed_yaml(text))


__all__ = [
    "FileReadCache",
    "Signature",
    "file_signature",
    "safe_load_yaml_text",
]
