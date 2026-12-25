"""Helpers for writing files that hold secrets."""

from __future__ import annotations

import contextlib
import os
from pathlib import Path
import secrets

SECRET_FILE_MODE = 0o600
SECRET_DIR_MODE = 0o700


def ensure_private_directory(path: Path) -> Path:
    """Create *path* and keep it accessible only to its owner when possible."""
    path.mkdir(parents=True, exist_ok=True, mode=SECRET_DIR_MODE)
    with contextlib.suppress(OSError):
        path.chmod(SECRET_DIR_MODE)
    return path


def ensure_private_file(path: Path) -> Path:
    """Tighten an existing file to owner-only access when the OS supports it."""
    with contextlib.suppress(OSError):
        path.chmod(SECRET_FILE_MODE)
    return path


def write_secret_text(path: Path, text: str) -> None:
    """Publish a complete owner-only file, keeping the previous version on failure."""
    ensure_private_directory(path.parent)

    # Create privately, not by narrowing permissions after writing. Only clean
    # up a temporary file that this call successfully created.
    temporary = path.with_name(f".dt-{secrets.token_hex(8)}.tmp")
    if os.name == "nt":
        from ._windows_secret_files import open_private_file

        fd = open_private_file(temporary)
    else:
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, SECRET_FILE_MODE)

    try:
        try:
            with os.fdopen(fd, "w", encoding="utf-8", closefd=False) as handle:
                handle.write(text)
                handle.flush()
                os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
