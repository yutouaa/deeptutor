"""Runtime home resolution for installed and source DeepTutor runs."""

from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path

DEEPTUTOR_HOME_ENV = "DEEPTUTOR_HOME"
PACKAGE_ROOT = Path(__file__).resolve().parents[2]


def validate_runtime_home(home: str | Path) -> None:
    """Reject runtime homes that point inside this checkout's data tree."""

    resolved = Path(home).expanduser().resolve()
    invalid_homes = {
        PACKAGE_ROOT / "data",
        PACKAGE_ROOT / "data" / "user",
    }
    if resolved in invalid_homes:
        raise ValueError(
            f"Invalid DeepTutor runtime home: {resolved}. Runtime data must live under "
            f"{PACKAGE_ROOT / 'data'} without nesting. Start DeepTutor with "
            f"DEEPTUTOR_HOME={PACKAGE_ROOT} from {PACKAGE_ROOT}."
        )


@lru_cache(maxsize=4096)
def _resolved(path: str) -> Path:
    return Path(path).resolve()


def resolve_once(path: str | Path) -> Path:
    """``Path.resolve()`` 的记忆版，只用于部署期间不会变的根目录（运行目录、各账号的工作区）。

    ``resolve`` 要对路径的每一级查一次盘，而这些根目录一轮提问要解析几百次。相对路径依赖当前
    目录，不记。
    """
    text = str(path)
    return _resolved(text) if os.path.isabs(text) else Path(text).resolve()


def get_runtime_home(home: str | Path | None = None) -> Path:
    """Return the directory that owns runtime data for this process.

    Priority:
    1. Explicit *home* argument.
    2. ``DEEPTUTOR_HOME`` environment variable.
    3. Current working directory.

    The returned path is the workspace root; runtime data lives below
    ``<home>/data``.
    """

    raw = home if home is not None else os.getenv(DEEPTUTOR_HOME_ENV)
    if raw is None or str(raw).strip() == "":
        return Path.cwd().resolve()
    return resolve_once(Path(raw).expanduser())


def get_runtime_data_root(home: str | Path | None = None) -> Path:
    """Return ``<runtime-home>/data``."""

    return get_runtime_home(home) / "data"


__all__ = [
    "DEEPTUTOR_HOME_ENV",
    "PACKAGE_ROOT",
    "get_runtime_home",
    "get_runtime_data_root",
    "resolve_once",
    "validate_runtime_home",
]
