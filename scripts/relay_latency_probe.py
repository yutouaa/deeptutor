#!/usr/bin/env python3
"""从真实服务器探测中转站：小调用的卡顿统计，外加一次长流式回答是否逐字到达（只依赖标准库）。

背景：在 yu 的电脑上测过，小调用通常 0.7 到 1.7 秒，但 19 次里有 3 次卡了 22 到 47 秒；
小流式回答也是“一口气到”（中转站可能在缓冲）。原因不明，而且那是从电脑量的，不是从服务器量的。
上线前要在真正的服务器上、用生产密钥再量一次：约 100 次小调用（花费约 1 美分），外加一次长流式回答。

用法（密钥只通过环境变量传，不要写在命令行里，免得进 shell 历史和进程列表）：

    export RELAY_BASE_URL=https://中转站域名/v1
    export RELAY_API_KEY=sk-...
    export RELAY_MODEL=deepseek-v4-flash
    nohup python3 scripts/relay_latency_probe.py --json-out /tmp/relay-probe.json > /tmp/relay-probe.log 2>&1 &

默认：100 次小调用，平均分散在 30 分钟里（间隔忽长忽短，好让“空闲多久之后那一次最慢”看得出来），
然后做一次长流式检查。中途按 Ctrl+C 会直接汇总已经有的结果。

请求形状与产品一致：短问题、max_tokens=32、关闭思考（默认 thinking.type=disabled；
自定义/OpenAI 类绑定用 --thinking-off reasoning 改发 reasoning_effort=none）。
密钥不会被打印，也不会写进 --json-out 的结果文件。
"""

from __future__ import annotations

import argparse
from http.client import HTTPException
import json
import math
import os
import random
import socket
import sys
import time
from typing import Callable, Dict, List, Optional, Sequence
from urllib import error, request
from urllib.parse import urlsplit

SMALL_PROMPT = "用一句话解释什么是导数。"
STREAM_PROMPT = "请详细讲解一元二次方程的求根公式是怎么推导出来的，分步骤写，不少于 600 字。"
THINKING_OFF_MODES = ("thinking", "reasoning", "none")
USER_AGENT = "deeptutor-relay-probe/1.0"


# ---------------------------------------------------------------------------
# 请求
# ---------------------------------------------------------------------------


def build_body(
    model: str, prompt: str, max_tokens: int, thinking_off: str, stream: bool = False
) -> dict:
    body: dict = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
    }
    if thinking_off == "thinking":
        body["thinking"] = {"type": "disabled"}
    elif thinking_off == "reasoning":
        body["reasoning_effort"] = "none"
    if stream:
        body["stream"] = True
        body["stream_options"] = {"include_usage": True}
    return body


def build_request(url: str, key: str, body: dict, user_agent: str) -> request.Request:
    return request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "User-Agent": user_agent,
        },
    )


def classify_exception(exc: BaseException) -> str:
    if isinstance(exc, error.HTTPError):
        return f"http_{exc.code}"
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return "timeout"
    if isinstance(exc, error.URLError):
        reason = exc.reason
        if isinstance(reason, (socket.timeout, TimeoutError)):
            return "timeout"
        return "network"
    if isinstance(exc, (HTTPException, ConnectionError, OSError)):
        return "network"
    return type(exc).__name__


def timed_call(
    url: str, key: str, body: dict, timeout: float, user_agent: str
) -> Dict[str, object]:
    """发一次非流式请求，量整个往返；任何失败都落成一条记录，不抛异常。"""
    started = time.monotonic()
    status = "ok"
    tokens: Optional[int] = None
    finish: Optional[str] = None
    try:
        with request.urlopen(build_request(url, key, body, user_agent), timeout=timeout) as resp:
            raw = resp.read()
        payload = json.loads(raw.decode("utf-8"))
        choices = payload.get("choices") if isinstance(payload, dict) else None
        if not choices:
            status = "bad_body"  # 200 但没有 choices（有些中转站把错误包在 200 里）
        else:
            finish = choices[0].get("finish_reason")
            usage = payload.get("usage") or {}
            tokens = usage.get("completion_tokens")
    except BaseException as exc:  # noqa: BLE001 探测：任何结果都要记下来
        if isinstance(exc, KeyboardInterrupt):
            raise
        status = "bad_body" if isinstance(exc, ValueError) else classify_exception(exc)
    return {
        "seconds": round(time.monotonic() - started, 3),
        "status": status,
        "completion_tokens": tokens,
        "finish_reason": finish,
    }


# ---------------------------------------------------------------------------
# 调度与统计
# ---------------------------------------------------------------------------


def plan_gaps(calls: int, minutes: float, spacing: str, rng: random.Random) -> List[float]:
    """每次调用之前等多少秒；第一次不等。random 时间隔服从指数分布，总长缩放到约 minutes。"""
    if calls <= 0:
        return []
    total = max(minutes, 0.0) * 60.0
    if calls == 1 or total == 0:
        return [0.0] * calls
    slots = calls - 1
    if spacing == "even":
        return [0.0] + [total / slots] * slots
    raw = [rng.expovariate(1.0) for _ in range(slots)]
    scale = total / sum(raw)
    return [0.0] + [value * scale for value in raw]


def percentile(sorted_values: Sequence[float], q: float) -> float:
    """最近秩法分位数；sorted_values 必须已升序且非空。"""
    rank = max(1, math.ceil(q / 100.0 * len(sorted_values)))
    return sorted_values[rank - 1]


def summarize(records: Sequence[Dict[str, object]], stall_seconds: float) -> dict:
    total = len(records)
    ok = [r for r in records if r["status"] == "ok"]
    failures: Dict[str, int] = {}
    for record in records:
        if record["status"] != "ok":
            failures[str(record["status"])] = failures.get(str(record["status"]), 0) + 1
    seconds = sorted(float(r["seconds"]) for r in ok)
    summary: dict = {
        "calls": total,
        "ok": len(ok),
        "failed": total - len(ok),
        "failures": failures,
        "stall_seconds": stall_seconds,
    }
    if seconds:
        summary["latency"] = {
            "min": seconds[0],
            "median": percentile(seconds, 50),
            "p90": percentile(seconds, 90),
            "p95": percentile(seconds, 95),
            "max": seconds[-1],
        }
    stalls = [
        {
            "index": r["index"],
            "seconds": r["seconds"],
            "status": r["status"],
            "idle_before": r["idle_before"],
        }
        for r in records
        if float(r["seconds"]) >= stall_seconds
    ]
    summary["stalls"] = stalls
    summary["stall_rate"] = round(len(stalls) / total, 4) if total else 0.0
    return summary


def run_small_calls(
    url: str,
    key: str,
    model: str,
    *,
    calls: int,
    minutes: float,
    spacing: str,
    seed: Optional[int],
    max_tokens: int,
    thinking_off: str,
    timeout: float,
    user_agent: str,
    sleep: Callable[[float], None] = time.sleep,
    emit: Callable[[str], None] = print,
) -> List[Dict[str, object]]:
    rng = random.Random(seed)
    gaps = plan_gaps(calls, minutes, spacing, rng)
    body = build_body(model, SMALL_PROMPT, max_tokens, thinking_off)
    records: List[Dict[str, object]] = []
    last_finished: Optional[float] = None
    try:
        for index, gap in enumerate(gaps, start=1):
            if gap > 0:
                sleep(gap)
            idle = 0.0 if last_finished is None else time.monotonic() - last_finished
            record = timed_call(url, key, body, timeout, user_agent)
            last_finished = time.monotonic()
            record["index"] = index
            record["idle_before"] = round(idle, 1)
            records.append(record)
            emit(
                f"[{index:>3}/{calls}] {float(record['seconds']):>6.1f} 秒  "
                f"{record['status']}  （上一次结束后空闲 {idle:.0f} 秒）"
            )
    except KeyboardInterrupt:
        emit("收到 Ctrl+C，按已有结果汇总。")
    return records


# ---------------------------------------------------------------------------
# 长流式回答
# ---------------------------------------------------------------------------


def classify_stream(result: dict, stall_seconds: float) -> str:
    if result["status"] != "ok":
        return f"没测成（{result['status']}）"
    total = float(result["total_seconds"])
    first = result["first_text_seconds"]
    if first is None:
        return "没有收到任何文字"
    if result["text_chunks"] < 5 or result["reads"] < 4 or float(first) >= 0.8 * total:
        return "几乎一次性到达（疑似中转站把整段缓冲后才发）"
    if float(result["max_gap_seconds"]) >= stall_seconds:
        return "逐步到达，但中途有长时间停顿"
    return "逐步到达"


def stream_check(
    url: str,
    key: str,
    model: str,
    *,
    max_tokens: int,
    thinking_off: str,
    timeout: float,
    total_limit: float,
    stall_seconds: float,
    user_agent: str,
) -> dict:
    body = build_body(model, STREAM_PROMPT, max_tokens, thinking_off, stream=True)
    started = time.monotonic()
    result: dict = {
        "status": "ok",
        "headers_seconds": None,
        "first_text_seconds": None,
        "total_seconds": None,
        "text_chunks": 0,
        "reads": 0,
        "max_gap_seconds": 0.0,
        "reasoning_chunks": 0,
        "completion_tokens": None,
        "done_marker": False,
    }
    last_text_at: Optional[float] = None
    buffer = b""
    try:
        with request.urlopen(build_request(url, key, body, user_agent), timeout=timeout) as resp:
            result["headers_seconds"] = round(time.monotonic() - started, 3)
            while True:
                data = resp.read1(8192)
                if not data:
                    break
                now = time.monotonic() - started
                result["reads"] += 1
                buffer += data
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    line = line.strip()
                    if not line.startswith(b"data:"):
                        continue
                    payload = line[5:].strip()
                    if payload == b"[DONE]":
                        result["done_marker"] = True
                        continue
                    try:
                        event = json.loads(payload.decode("utf-8"))
                    except ValueError:
                        continue
                    usage = event.get("usage") if isinstance(event, dict) else None
                    if isinstance(usage, dict) and usage.get("completion_tokens") is not None:
                        result["completion_tokens"] = usage["completion_tokens"]
                    for choice in (event.get("choices") or []) if isinstance(event, dict) else []:
                        delta = choice.get("delta") or {}
                        if delta.get("reasoning_content"):
                            result["reasoning_chunks"] += 1
                        if delta.get("content"):
                            result["text_chunks"] += 1
                            if result["first_text_seconds"] is None:
                                result["first_text_seconds"] = round(now, 3)
                            elif last_text_at is not None:
                                gap = now - last_text_at
                                result["max_gap_seconds"] = max(result["max_gap_seconds"], gap)
                            last_text_at = now
                if now > total_limit:
                    result["status"] = "too_slow"
                    break
    except BaseException as exc:  # noqa: BLE001
        if isinstance(exc, KeyboardInterrupt):
            raise
        result["status"] = classify_exception(exc)
    result["total_seconds"] = round(time.monotonic() - started, 3)
    result["max_gap_seconds"] = round(result["max_gap_seconds"], 3)
    result["verdict"] = classify_stream(result, stall_seconds)
    return result


# ---------------------------------------------------------------------------
# 输出
# ---------------------------------------------------------------------------


def safe_base(url: str) -> str:
    """只留协议、主机和路径，去掉可能夹带的账号、查询串。"""
    parts = urlsplit(url)
    host = parts.hostname or ""
    if parts.port:
        host = f"{host}:{parts.port}"
    return f"{parts.scheme}://{host}{parts.path}"


def render_report(
    summary: dict, stream: Optional[dict], *, host: str, model: str, mode: str
) -> str:
    lines = ["== 中转站延迟探测 ==", f"地址 {host}  模型 {model}  关闭思考方式 {mode}"]
    if summary["calls"]:
        failed_detail = "，".join(f"{k} ×{v}" for k, v in sorted(summary["failures"].items()))
        lines.append(
            f"小调用 {summary['calls']} 次：成功 {summary['ok']}，失败 {summary['failed']}"
            + (f"（{failed_detail}）" if failed_detail else "")
        )
        latency = summary.get("latency")
        if latency:
            lines.append(
                "成功调用耗时（秒）：最快 {min:.1f}  中位 {median:.1f}  P90 {p90:.1f}  "
                "P95 {p95:.1f}  最慢 {max:.1f}".format(**latency)
            )
        stalls = summary["stalls"]
        lines.append(
            f"卡顿（单次 ≥ {summary['stall_seconds']:g} 秒）：{len(stalls)} 次，"
            f"占 {summary['stall_rate'] * 100:.1f}%"
        )
        for stall in stalls:
            lines.append(
                f"  第 {stall['index']} 次：{float(stall['seconds']):.1f} 秒（{stall['status']}），"
                f"前面空闲了 {float(stall['idle_before']):.0f} 秒"
            )
    if stream is not None:
        lines.append("")
        lines.append("== 长流式回答 ==")
        if stream["status"] == "ok" or stream["text_chunks"]:
            lines.append(
                f"响应头 {stream['headers_seconds']} 秒，首个文字 {stream['first_text_seconds']} 秒，"
                f"整段 {stream['total_seconds']} 秒；文字块 {stream['text_chunks']} 个"
                f"（网络读取 {stream['reads']} 次），最长停顿 {stream['max_gap_seconds']} 秒，"
                f"输出 token {stream['completion_tokens']}"
            )
        if stream["reasoning_chunks"]:
            lines.append(
                f"注意：收到 {stream['reasoning_chunks']} 块思考内容，说明关闭思考没有生效。"
            )
        lines.append(f"判断：{stream['verdict']}")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# 命令行
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="探测中转站的卡顿和流式行为（环境变量 RELAY_BASE_URL / RELAY_API_KEY / RELAY_MODEL）"
    )
    parser.add_argument("--base-url", help="覆盖 RELAY_BASE_URL（含 /v1）")
    parser.add_argument("--model", help="覆盖 RELAY_MODEL")
    parser.add_argument("--calls", type=int, default=100, help="小调用次数，默认 100")
    parser.add_argument("--minutes", type=float, default=30.0, help="分散在多少分钟里，默认 30")
    parser.add_argument("--spacing", choices=("random", "even"), default="random")
    parser.add_argument("--seed", type=int, help="随机间隔的种子，复现用")
    parser.add_argument("--max-tokens", type=int, default=32, help="小调用的输出上限，默认 32")
    parser.add_argument("--stall-seconds", type=float, default=10.0, help="算作卡顿的秒数，默认 10")
    parser.add_argument("--timeout", type=float, default=120.0, help="单次读写超时秒数，默认 120")
    parser.add_argument(
        "--thinking-off",
        choices=THINKING_OFF_MODES,
        default="thinking",
        help="怎么关思考：thinking=发 thinking.type=disabled（DeepSeek 类），"
        "reasoning=发 reasoning_effort=none（自定义/OpenAI 类），none=什么都不发",
    )
    parser.add_argument("--stream-max-tokens", type=int, default=1200)
    parser.add_argument("--stream-limit", type=float, default=300.0, help="长流式最多等多少秒")
    parser.add_argument("--no-stream-check", action="store_true", help="不做长流式检查")
    parser.add_argument("--only-stream-check", action="store_true", help="只做长流式检查")
    parser.add_argument("--user-agent", default=USER_AGENT)
    parser.add_argument("--json-out", help="把完整结果（不含密钥）写成 JSON 文件")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    base = (args.base_url or os.environ.get("RELAY_BASE_URL") or "").strip()
    key = os.environ.get("RELAY_API_KEY", "").strip()
    model = (args.model or os.environ.get("RELAY_MODEL") or "").strip()
    missing = [
        name
        for name, value in (
            ("RELAY_BASE_URL", base),
            ("RELAY_API_KEY", key),
            ("RELAY_MODEL", model),
        )
        if not value
    ]
    if missing:
        print(
            "缺少：" + "、".join(missing) + "（用环境变量传入，密钥不要写在命令行里）",
            file=sys.stderr,
        )
        return 2
    if not base.startswith(("https://", "http://")):
        print("RELAY_BASE_URL 要以 https:// 开头（含 /v1）", file=sys.stderr)
        return 2
    url = base.rstrip("/") + "/chat/completions"
    host = safe_base(base)

    records: List[Dict[str, object]] = []
    summary = summarize([], args.stall_seconds)
    if not args.only_stream_check:
        print(
            f"开始：{args.calls} 次小调用，约 {args.minutes:g} 分钟（{host}，模型 {model}）。"
            "中途 Ctrl+C 可提前汇总。",
            flush=True,
        )
        records = run_small_calls(
            url,
            key,
            model,
            calls=args.calls,
            minutes=args.minutes,
            spacing=args.spacing,
            seed=args.seed,
            max_tokens=args.max_tokens,
            thinking_off=args.thinking_off,
            timeout=args.timeout,
            user_agent=args.user_agent,
            emit=lambda text: print(text, flush=True),
        )
        summary = summarize(records, args.stall_seconds)

    stream: Optional[dict] = None
    if not args.no_stream_check:
        print("开始长流式检查……", flush=True)
        try:
            stream = stream_check(
                url,
                key,
                model,
                max_tokens=args.stream_max_tokens,
                thinking_off=args.thinking_off,
                timeout=args.timeout,
                total_limit=args.stream_limit,
                stall_seconds=args.stall_seconds,
                user_agent=args.user_agent,
            )
        except KeyboardInterrupt:
            print("收到 Ctrl+C，跳过长流式检查。")

    report = render_report(summary, stream, host=host, model=model, mode=args.thinking_off)
    print()
    print(report.replace(key, "***"))
    if args.json_out:
        document = {
            "base_url": host,
            "model": model,
            "thinking_off": args.thinking_off,
            "summary": summary,
            "records": records,
            "stream": stream,
        }
        text = json.dumps(document, ensure_ascii=False, indent=2).replace(key, "***")
        with open(args.json_out, "w", encoding="utf-8") as handle:
            handle.write(text + "\n")
        print(f"完整结果已写入 {args.json_out}")
    if records and summary["ok"] == 0:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
