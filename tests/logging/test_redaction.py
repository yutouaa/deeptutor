from __future__ import annotations

import json
import logging
import sys

import pytest

from deeptutor.logging.formatters import ConsoleFormatter, JsonlFormatter
from deeptutor.logging.process_stream import ProcessLogEvent
from deeptutor.logging.redaction import redact_text


@pytest.mark.parametrize(
    "message",
    [
        "Authorization: Bearer sample-value",
        "proxy-authorization: Basic sample-value",
        "Cookie: pref=blue; dt_token=sample-value; other=sample-value",
        "Set-Cookie: dt_token=sample-value; HttpOnly",
        "retry Bearer sample-value",
        "X-API-Key: sample-value",
        "current_password='a sample-value with spaces'",
        '{"client_secret": "test \\"quoted\\" sample-value"}',
        "{'refreshToken': 'sample-value'}",
        "OPENAI_API_KEY=sample-value",
        "redis://alice:sample-value@example.test:1234/0",
        "https://example.test/?key=sample-value&sig=sample-value&code=sample-value",
        "https://example.test/?X-Amz-Signature=sample-value&X-Amz-Security-Token=sample-value",
    ],
)
def test_masked_log_lines_are_stable(message):
    masked = redact_text(message)
    assert "sample-value" not in masked
    assert "[REDACTED]" in masked
    assert redact_text(masked) == masked


def test_redaction_preserves_operational_fields_and_ordinary_text():
    text = "Basic knowledge: token_count=42 total_tokens=42 code=200 task_id=123"
    assert redact_text(text) == text
    assert redact_text("/search?token=sample-value&page=2") == "/search?token=[REDACTED]&page=2"


def test_all_output_paths_redact_without_mutating_shared_records():
    try:
        raise ValueError("client_secret=sample-exception")
    except ValueError:
        record = logging.LogRecord(
            "deeptutor.test",
            logging.ERROR,
            __file__,
            1,
            "api_key=%s status=503",
            ("sample-argument",),
            sys.exc_info(),
        )
    context = {"task_id": "task-1", "tags": [{"password": "sample-context", "count": 2}]}
    record.log_context = context
    console = ConsoleFormatter().format(record)
    parsed = json.loads(JsonlFormatter().format(record))
    event = ProcessLogEvent.from_record(record)
    for output in (console, parsed["message"], event.message):
        assert "sample-argument" not in output
        assert "status=503" in output
    for diagnostic in (console, parsed["exception"]):
        assert "ValueError" in diagnostic
        assert "sample-exception" not in diagnostic
    assert (
        parsed["context"]
        == event.context
        == {
            "task_id": "task-1",
            "tags": [{"password": "[REDACTED]", "count": 2}],
        }
    )
    assert record.getMessage() == "api_key=sample-argument status=503"
    assert context["tags"][0]["password"] == "sample-context"


def test_captured_stdout_is_private_even_without_a_log_record():
    event = ProcessLogEvent(
        message="GET /callback?code=mock-code&count=3",
        context={"headers": {"Authorization": "mock-header"}},
    )
    assert event.message == "GET /callback?code=[REDACTED]&count=3"
    assert event.to_dict()["context"]["headers"]["Authorization"] == "[REDACTED]"
