from __future__ import annotations

import typer
from typer.testing import CliRunner

from deeptutor.services.i18n import localize_cli_text, localize_typer_help


def test_localize_cli_text_preserves_trailing_docstring_newline() -> None:
    text = (
        "Publish a skill: interactively tag it (track + facets), then upload.\n\n"
        "Pre-flights the package format, walks the required track (one-of) and\n"
        "optional facets — pre-filled from SKILL.md frontmatter — shows a summary\n"
        "for confirmation, then publishes. ``--yes`` skips the prompts for CI.\n"
    )

    localized = localize_cli_text(text, language="zh")

    assert localized is not None
    assert localized.endswith("\n")
    assert localized != text
    assert any("\u4e00" <= char <= "\u9fff" for char in localized)


def test_localize_typer_help_covers_callbacks_commands_and_parameters() -> None:
    app = typer.Typer(help="Manage things.")

    @app.callback()
    def root(value: str = typer.Option("", help="Response language.")):
        """Enter interactive chat REPL. Use `deeptutor run` for single-turn execution."""

    @app.command("list")
    def list_items(item: str = typer.Argument(..., help="Knowledge base name.")):
        """List all books in the local workspace."""

    localize_typer_help(app, language="zh")

    assert root.__doc__ != "Enter interactive chat REPL."
    assert any("\u4e00" <= char <= "\u9fff" for char in root.__doc__ or "")
    assert any("\u4e00" <= char <= "\u9fff" for char in list_items.__doc__ or "")

    root_default = root.__defaults__[0]
    list_default = list_items.__defaults__[0]
    assert any("\u4e00" <= char <= "\u9fff" for char in root_default.help)
    assert any("\u4e00" <= char <= "\u9fff" for char in list_default.help)


def test_skill_help_has_english_baseline_and_round_trips_languages() -> None:
    from deeptutor_cli.skill import register

    skill_app = typer.Typer(help="Manage skills and install from hubs.")
    register(skill_app)
    app = typer.Typer(help="DeepTutor CLI")
    app.add_typer(skill_app, name="skill")
    app.add_typer(skill_app, name="skills")
    runner = CliRunner()
    # 官方 v1.7.6 移除了 skill login / logout / update（发布改走 EduHub 的 PR 流程），
    # 现在只剩 search / install / list / remove。
    skill_commands = (
        ["skill", "--help"],
        ["skill", "search", "--help"],
        ["skill", "install", "--help"],
        ["skill", "list", "--help"],
        ["skill", "remove", "--help"],
        ["skills", "--help"],
        ["skills", "search", "--help"],
        ["skills", "install", "--help"],
        ["skills", "list", "--help"],
        ["skills", "remove", "--help"],
    )

    localize_typer_help(app, language="en")
    english = [runner.invoke(app, args) for args in skill_commands]
    assert all(result.exit_code == 0 for result in english)
    assert all(not any("\u4e00" <= char <= "\u9fff" for char in result.stdout) for result in english)

    localize_typer_help(app, language="zh")
    chinese = [runner.invoke(app, args) for args in skill_commands]
    assert all(result.exit_code == 0 for result in chinese)
    assert all(any("\u4e00" <= char <= "\u9fff" for char in result.stdout) for result in chinese)

    localize_typer_help(app, language="en")
    round_trip = [runner.invoke(app, args) for args in skill_commands]
    assert all(result.exit_code == 0 for result in round_trip)
    assert all(not any("\u4e00" <= char <= "\u9fff" for char in result.stdout) for result in round_trip)
