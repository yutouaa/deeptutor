"""write_secret_text must never leave a secret readable by other users."""

from __future__ import annotations

import os
import stat

import pytest

from deeptutor.utils.secret_files import SECRET_FILE_MODE, write_secret_text
from tests.secret_file_assertions import assert_owner_only


def test_writes_the_content(tmp_path):
    target = tmp_path / "secret.txt"
    write_secret_text(target, "token-value")
    assert target.read_text(encoding="utf-8") == "token-value"


def test_creates_missing_parent(tmp_path):
    target = tmp_path / "nested" / "deeper" / "secret.txt"
    write_secret_text(target, "token-value")
    assert target.exists()


def test_file_is_owner_only(tmp_path):
    target = tmp_path / "secret.txt"
    write_secret_text(target, "token-value")
    assert_owner_only(target)


def test_replaces_a_wide_open_leftover(tmp_path):
    """A replacement must not keep the previous file's permissions."""
    target = tmp_path / "secret.txt"
    target.write_text("old", encoding="utf-8")
    if os.name == "posix":
        target.chmod(0o644)

    write_secret_text(target, "new")

    assert target.read_text(encoding="utf-8") == "new"
    assert_owner_only(target)


@pytest.mark.skipif(os.name != "posix", reason="POSIX umask")
def test_never_widens_via_umask(tmp_path):
    previous = os.umask(0)
    try:
        target = tmp_path / "secret.txt"
        write_secret_text(target, "token-value")
        assert stat.S_IMODE(target.stat().st_mode) == SECRET_FILE_MODE
    finally:
        os.umask(previous)


def test_no_partial_file_when_writing_fails(tmp_path, monkeypatch):
    """A failed write must not leave a secret behind."""
    target = tmp_path / "secret.txt"

    real_fdopen = os.fdopen

    def exploding_fdopen(fd, *args, **kwargs):
        handle = real_fdopen(fd, *args, **kwargs)
        handle.close()
        raise OSError("disk full")

    monkeypatch.setattr(os, "fdopen", exploding_fdopen)

    with pytest.raises(OSError):
        write_secret_text(target, "token-value")
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("operation", ["fsync", "replace"])
def test_failed_update_preserves_previous_file(tmp_path, monkeypatch, operation):
    target = tmp_path / "secret.txt"
    write_secret_text(target, "previous")

    def fail(*args):
        raise OSError("disk error")

    monkeypatch.setattr(os, operation, fail)
    with pytest.raises(OSError, match="disk error"):
        write_secret_text(target, "replacement")
    assert target.read_text(encoding="utf-8") == "previous"
    assert list(tmp_path.iterdir()) == [target]


def test_staged_file_is_private_before_publish(tmp_path, monkeypatch):
    target = tmp_path / "secret.txt"
    original_replace = os.replace

    def publish(source, destination):
        assert source.parent == target.parent
        assert not target.exists()
        assert_owner_only(source)
        original_replace(source, destination)

    monkeypatch.setattr(os, "replace", publish)
    write_secret_text(target, "token-value")
    assert list(tmp_path.iterdir()) == [target]


@pytest.mark.skipif(os.name != "nt", reason="Windows ACLs")
def test_windows_refuses_a_volume_without_persistent_acls(tmp_path, monkeypatch):
    from deeptutor.utils import _windows_secret_files

    target = tmp_path / "secret.txt"
    write_secret_text(target, "previous")
    # Simulate a successful volume query reporting no supported features.
    monkeypatch.setattr(
        _windows_secret_files._kernel, "GetVolumeInformationByHandleW", lambda *_: 1
    )
    with pytest.raises(PermissionError, match="persistent ACLs"):
        write_secret_text(target, "replacement")
    assert target.read_text(encoding="utf-8") == "previous"
    assert list(tmp_path.iterdir()) == [target]
