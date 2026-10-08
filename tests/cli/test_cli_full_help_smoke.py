from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

from typer.testing import CliRunner


def _help_commands(app: object) -> list[list[str]]:
    paths: list[list[str]] = [["--help"]]

    def walk(current: object, prefix: list[str]) -> None:
        for command in getattr(current, "registered_commands", ()):
            name = getattr(command, "name", None)
            callback = getattr(command, "callback", None)
            name = name or getattr(callback, "__name__", "").replace("_", "-")
            if name:
                paths.append([*prefix, name, "--help"])
        for group in getattr(current, "registered_groups", ()):
            name = getattr(group, "name", None)
            child = getattr(group, "typer_instance", None)
            if not name or child is None:
                continue
            paths.append([*prefix, name, "--help"])
            walk(child, [*prefix, name])

    walk(app, [])
    return paths


def test_every_registered_cli_help_command_smokes_in_zh_and_en(
    monkeypatch, tmp_path: Path
) -> None:
    runner = CliRunner()
    for language in ("zh", "en"):
        home = tmp_path / f"隔离-{language}"
        settings = home / "data" / "user" / "settings"
        settings.mkdir(parents=True)
        (settings / "interface.json").write_text(
            json.dumps({"language": language}, ensure_ascii=False), encoding="utf-8"
        )
        monkeypatch.setenv("DEEPTUTOR_HOME", str(home))
        sys.modules.pop("deeptutor_cli.main", None)
        cli = importlib.import_module("deeptutor_cli.main")
        cli = importlib.reload(cli)
        from deeptutor.services.i18n import localize_typer_help

        localize_typer_help(cli.app, language=language)

        help_commands = _help_commands(cli.app)
        assert ["plugin", "install", "--help"] in help_commands
        assert ["config", "apply", "--help"] in help_commands
        for args in help_commands:
            result = runner.invoke(cli.app, args)
            assert result.exit_code == 0, (args, result.stdout, result.exception)
            if language == "zh":
                assert any("\u4e00" <= char <= "\u9fff" for char in result.stdout), args
            else:
                assert not any("\u4e00" <= char <= "\u9fff" for char in result.stdout), args

        if language == "zh":
            localize_typer_help(cli.app, language="en")
            result = runner.invoke(cli.app, ["run", "--help"])
            assert result.exit_code == 0
            assert not any("\u4e00" <= char <= "\u9fff" for char in result.stdout)
