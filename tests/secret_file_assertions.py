"""Read back the actual file permissions independently of the secret writer."""

from __future__ import annotations

import os
from pathlib import Path
import stat
import subprocess


def assert_owner_only(path: Path) -> None:
    if os.name != "nt":
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        return

    # Ask .NET for the DACL only. Pass the path as data, never as shell source.
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    dacl = subprocess.check_output(
        [
            str(powershell),
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[IO.File]::GetAccessControl($env:TEST_SECRET_PATH).GetSecurityDescriptorSddlForm("
            "[Security.AccessControl.AccessControlSections]::Access)",
        ],
        env={**os.environ, "TEST_SECRET_PATH": str(path)},
        text=True,
        timeout=15,
    )
    assert dacl.strip() == "D:P(A;;FA;;;OW)"
