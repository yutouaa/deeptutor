from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import random
import sys
import threading
import time

import pytest

KEY = "sk-test-secret-0123456789abcdef"


def _load_module():
    module_path = Path(__file__).resolve().parents[2] / "scripts" / "relay_latency_probe.py"
    spec = importlib.util.spec_from_file_location("relay_latency_probe_under_test", module_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
        return module
    finally:
        sys.modules.pop(spec.name, None)


@pytest.fixture()
def probe():
    return _load_module()


class FakeRelay:
    """可编排的假中转站：第 2 次小调用 429，第 3 次 200 但没有 choices，第 4 次慢。"""

    def __init__(self) -> None:
        self.small_calls = 0
        self.seen: list[tuple[dict, dict]] = []
        self.stream_mode = "gradual"  # gradual | buffered
        self.reasoning = False
        self.lock = threading.Lock()


def _start_relay(relay: FakeRelay):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.0"  # 不带长度、关连接结束：和流式响应的收尾方式一致

        def log_message(self, *args) -> None:  # 安静
            pass

        def _send_json(self, status: int, payload: dict) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length))
            with relay.lock:
                relay.seen.append((dict(self.headers), body))
                if not body.get("stream"):
                    relay.small_calls += 1
                index = relay.small_calls
            if body.get("stream"):
                self._stream()
            elif index == 2:
                self._send_json(429, {"error": "rate limited"})
            elif index == 3:
                self._send_json(200, {"error": {"message": "upstream failed"}})
            else:
                if index == 4:
                    time.sleep(0.3)
                self._send_json(
                    200,
                    {
                        "choices": [{"message": {"content": "好"}, "finish_reason": "stop"}],
                        "usage": {"completion_tokens": 7},
                    },
                )

        def _event(self, delta: dict) -> bytes:
            return f"data: {json.dumps({'choices': [{'delta': delta}]})}\n\n".encode()

        def _stream(self) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            events = [self._event({"content": f"第{n}段"}) for n in range(14)]
            if relay.reasoning:
                events.insert(0, self._event({"reasoning_content": "想一想"}))
            tail = (
                f"data: {json.dumps({'choices': [], 'usage': {'completion_tokens': 14}})}\n\n"
                "data: [DONE]\n\n"
            ).encode()
            if relay.stream_mode == "buffered":
                time.sleep(0.5)
                self.wfile.write(b"".join(events) + tail)
                self.wfile.flush()
                return
            for event in events:
                self.wfile.write(event)
                self.wfile.flush()
                time.sleep(0.04)
            self.wfile.write(tail)
            self.wfile.flush()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture()
def relay(monkeypatch):
    fake = FakeRelay()
    server = _start_relay(fake)
    monkeypatch.setenv("NO_PROXY", "127.0.0.1,localhost")
    monkeypatch.setenv("no_proxy", "127.0.0.1,localhost")
    monkeypatch.setenv("RELAY_BASE_URL", f"http://127.0.0.1:{server.server_address[1]}/v1")
    monkeypatch.setenv("RELAY_API_KEY", KEY)
    monkeypatch.setenv("RELAY_MODEL", "mock-flash")
    try:
        yield fake
    finally:
        server.shutdown()
        server.server_close()


def test_small_calls_count_stalls_and_failures_and_never_leak_the_key(
    probe, relay, tmp_path: Path, capsys
) -> None:
    out = tmp_path / "result.json"

    code = probe.main(
        [
            "--calls", "6", "--minutes", "0", "--stall-seconds", "0.25",
            "--no-stream-check", "--json-out", str(out),
        ]
    )  # fmt: skip

    assert code == 0
    printed = capsys.readouterr().out
    saved = out.read_text(encoding="utf-8")
    assert KEY not in printed and KEY not in saved
    summary = json.loads(saved)["summary"]
    assert summary["calls"] == 6 and summary["ok"] == 4 and summary["failed"] == 2
    assert summary["failures"] == {"http_429": 1, "bad_body": 1}
    assert [stall["index"] for stall in summary["stalls"]] == [4]
    assert summary["latency"]["max"] >= 0.3
    assert "卡顿（单次 ≥ 0.25 秒）：1 次" in printed
    headers, body = relay.seen[0]
    assert headers["Authorization"] == f"Bearer {KEY}"
    assert body["max_tokens"] == 32 and body["thinking"] == {"type": "disabled"}
    assert "reasoning_effort" not in body and "stream" not in body


def test_thinking_off_modes_change_only_the_wire_fields(probe, relay) -> None:
    probe.main(
        ["--calls", "1", "--minutes", "0", "--no-stream-check", "--thinking-off", "reasoning"]
    )
    probe.main(["--calls", "1", "--minutes", "0", "--no-stream-check", "--thinking-off", "none"])

    _, reasoning_body = relay.seen[0]
    _, plain_body = relay.seen[1]
    assert reasoning_body["reasoning_effort"] == "none" and "thinking" not in reasoning_body
    assert "thinking" not in plain_body and "reasoning_effort" not in plain_body


def test_stream_check_tells_gradual_from_buffered(probe, relay, capsys) -> None:
    relay.stream_mode = "gradual"
    probe.main(["--only-stream-check", "--stall-seconds", "5"])
    assert "判断：逐步到达" in capsys.readouterr().out

    relay.stream_mode = "buffered"
    probe.main(["--only-stream-check", "--stall-seconds", "5"])
    assert "几乎一次性到达" in capsys.readouterr().out


def test_stream_check_warns_when_thinking_is_still_on(probe, relay, capsys) -> None:
    relay.reasoning = True
    probe.main(["--only-stream-check", "--stall-seconds", "5"])

    assert "关闭思考没有生效" in capsys.readouterr().out


def test_missing_settings_is_a_usage_error(probe, monkeypatch, capsys) -> None:
    for name in ("RELAY_BASE_URL", "RELAY_API_KEY", "RELAY_MODEL"):
        monkeypatch.delenv(name, raising=False)

    assert probe.main(["--calls", "1"]) == 2
    error = capsys.readouterr().err
    assert "RELAY_BASE_URL" in error and "RELAY_API_KEY" in error and "RELAY_MODEL" in error


def test_connection_failures_are_recorded_not_raised(probe, monkeypatch, capsys) -> None:
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setenv("RELAY_BASE_URL", "http://127.0.0.1:1/v1")  # 没人监听
    monkeypatch.setenv("RELAY_API_KEY", KEY)
    monkeypatch.setenv("RELAY_MODEL", "m")

    code = probe.main(["--calls", "2", "--minutes", "0", "--no-stream-check", "--timeout", "2"])

    assert code == 1  # 一次都没成功
    assert "network ×2" in capsys.readouterr().out


def test_percentile_uses_nearest_rank(probe) -> None:
    values = [float(n) for n in range(1, 101)]
    assert probe.percentile(values, 50) == 50.0
    assert probe.percentile(values, 95) == 95.0
    assert probe.percentile([3.0], 99) == 3.0


def test_plan_gaps_spread_calls_over_the_requested_time(probe) -> None:
    even = probe.plan_gaps(11, 1.0, "even", random.Random(1))
    assert even[0] == 0.0 and len(even) == 11 and sum(even) == pytest.approx(60.0)

    first = probe.plan_gaps(101, 30.0, "random", random.Random(7))
    again = probe.plan_gaps(101, 30.0, "random", random.Random(7))
    assert first == again and first[0] == 0.0 and sum(first) == pytest.approx(1800.0)
    assert max(first) > 3 * (1800.0 / 100)  # 间隔确实忽长忽短，不是匀速

    assert probe.plan_gaps(5, 0.0, "random", random.Random(1)) == [0.0] * 5
    assert probe.plan_gaps(0, 30.0, "random", random.Random(1)) == []


def test_summarize_lists_stalls_with_idle_time(probe) -> None:
    records = [
        {"index": 1, "seconds": 1.0, "status": "ok", "idle_before": 0.0},
        {"index": 2, "seconds": 46.6, "status": "ok", "idle_before": 20.0},
        {"index": 3, "seconds": 120.0, "status": "timeout", "idle_before": 5.0},
        {"index": 4, "seconds": 0.8, "status": "http_500", "idle_before": 18.0},
    ]

    summary = probe.summarize(records, 10.0)

    assert summary["ok"] == 2 and summary["failures"] == {"timeout": 1, "http_500": 1}
    assert [stall["index"] for stall in summary["stalls"]] == [2, 3]
    assert summary["stall_rate"] == 0.5
    assert summary["latency"]["max"] == 46.6
