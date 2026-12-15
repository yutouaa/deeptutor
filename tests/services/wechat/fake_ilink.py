"""假的 iLink 服务：把 httpx 请求接到一个内存状态机上。

云端沙箱连不上微信，所以微信机器人的测试都打到这里。它按 dsh-im 和腾讯
openclaw-weixin 整理出来的行为来写（扫码状态、长轮询游标、context_token、-14 失效），
并且比真服务更严：发消息必须带最近一条入站消息的 context_token，每条入站消息最多回
``reply_quota`` 次，超出就返回 ``ret=-2``。真服务的真实限额由 yu 真机测试时量。
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import json
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit
import uuid

import httpx

from deeptutor.services.wechat.ilink import CDN_HOST, encrypt_image

JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"fake-jpeg-body" * 8
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 8


@dataclass
class FakeBot:
    """一个已经扫码绑定好的机器人在假服务里的状态。"""

    token: str
    bot_id: str
    owner_id: str
    inbox: list[dict[str, Any]] = field(default_factory=list)
    next_seq: int = 1
    expired: bool = False
    #: 用户 → 最近一条入站消息的 context_token。
    contexts: dict[str, str] = field(default_factory=dict)
    #: 用户 → 自最近一条入站消息以来已经回了几条。
    replies: dict[str, int] = field(default_factory=dict)
    sent: list[dict[str, Any]] = field(default_factory=list)
    typing: list[tuple[str, int]] = field(default_factory=list)
    started: int = 0
    stopped: int = 0
    #: 每条入站消息最多回几次；真服务的限额未知，这里取 dsh-im 用的 10。
    reply_quota: int = 10

    def texts(self, to_user: str | None = None) -> list[str]:
        """发出去的文字，按顺序。"""
        return [
            m["item_list"][0]["text_item"]["text"]
            for m in self.sent
            if to_user is None or m["to_user_id"] == to_user
        ]


@dataclass
class FakeQr:
    qrcode: str
    status: str = "wait"
    owner_id: str = ""
    verify_code: str = ""
    verify_attempts: int = 0
    redirect_host: str = ""
    baseurl: str = ""
    token: str = ""
    bot_id: str = ""
    polled_with: list[str] = field(default_factory=list)


@dataclass
class Recorded:
    method: str
    url: str
    path: str
    query: dict[str, list[str]]
    headers: dict[str, str]
    body: Any


class FakeILink:
    """假 iLink 服务。``client()`` 给出挂着它的 ``httpx.AsyncClient``。"""

    def __init__(self, *, long_poll_s: float = 0.02) -> None:
        self.bots: dict[str, FakeBot] = {}
        self.qrs: dict[str, FakeQr] = {}
        self.requests: list[Recorded] = []
        self.images: dict[str, bytes] = {}
        self.long_poll_s = long_poll_s
        self.qr_begin_bodies: list[dict[str, Any]] = []
        #: 路径末段 → 还要失败几次，以及怎么失败。
        self._faults: dict[str, list[str]] = {}
        self._arrived = asyncio.Event()
        self._counter = 0

    # -- 测试用的控制面 -------------------------------------------------------

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self._handle))

    def new_bot(self, owner_id: str = "wx-owner-1", *, token: str = "") -> FakeBot:
        """直接造一个已绑定的机器人，跳过扫码（网关测试用）。"""
        self._counter += 1
        bot = FakeBot(
            token=token or f"tok-{self._counter}-{uuid.uuid4().hex[:8]}",
            bot_id=f"bot-{self._counter}@im.bot",
            owner_id=owner_id,
        )
        self.bots[bot.token] = bot
        return bot

    def fail(self, endpoint: str, mode: str, times: int = 1) -> None:
        """让 ``endpoint``（路径末段，如 ``sendmessage``）接下来失败 ``times`` 次。

        mode：``network``（连接中断）、``timeout``、``http500``、``ret-2``、``expired``（-14）、``html``。
        """
        self._faults.setdefault(endpoint, []).extend([mode] * times)

    def expire_session(self, bot: FakeBot) -> None:
        bot.expired = True

    def inject(
        self,
        bot: FakeBot,
        item_list: list[dict[str, Any]],
        *,
        from_user: str = "",
        message_id: str = "",
        extra: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        user = from_user or bot.owner_id
        seq = bot.next_seq
        bot.next_seq += 1
        message = {
            "message_id": message_id or f"{1700000000000 + seq}{seq:04d}",
            "from_user_id": user,
            "to_user_id": bot.bot_id,
            "message_type": 1,
            "message_state": 2,
            "create_time_ms": 1700000000000 + seq * 1000,
            "seq": seq,
            "context_token": f"ctx-{bot.bot_id}-{seq}",
            "item_list": item_list,
            **(extra or {}),
        }
        bot.inbox.append(message)
        bot.contexts[user] = message["context_token"]
        bot.replies[user] = 0
        self._arrived.set()
        return message

    def inject_text(self, bot: FakeBot, text: str, **kwargs: Any) -> dict[str, Any]:
        return self.inject(bot, [{"type": 1, "text_item": {"text": text}}], **kwargs)

    def inject_voice(self, bot: FakeBot, transcript: str, **kwargs: Any) -> dict[str, Any]:
        return self.inject(bot, [{"type": 3, "voice_item": {"text": transcript}}], **kwargs)

    def add_image(self, plain: bytes = JPEG_BYTES, *, key_style: str = "hex") -> dict[str, Any]:
        """登记一张图片，返回入站消息里的 ``image_item``。"""
        key = uuid.uuid4().bytes
        param = uuid.uuid4().hex
        self.images[param] = encrypt_image(plain, key)
        item: dict[str, Any] = {"media": {"encrypt_query_param": param}}
        if key_style == "hex":
            item["aeskey"] = key.hex()
        elif key_style == "b64-raw":
            import base64

            item["media"]["aes_key"] = base64.b64encode(key).decode()
        elif key_style == "b64-hex":
            import base64

            item["media"]["aes_key"] = base64.b64encode(key.hex().encode()).decode()
        return item

    def inject_image(
        self, bot: FakeBot, plain: bytes = JPEG_BYTES, *, text: str = "", **kwargs: Any
    ) -> dict[str, Any]:
        items: list[dict[str, Any]] = []
        if text:
            items.append({"type": 1, "text_item": {"text": text}})
        items.append({"type": 2, "image_item": self.add_image(plain)})
        return self.inject(bot, items, **kwargs)

    def scan(self, qrcode: str, *, owner_id: str = "wx-owner-1", redirect_host: str = "") -> None:
        qr = self.qrs[qrcode]
        qr.owner_id = owner_id
        qr.status = "scaned_but_redirect" if redirect_host else "scaned"
        qr.redirect_host = redirect_host

    def require_verify(self, qrcode: str, code: str = "123456") -> None:
        qr = self.qrs[qrcode]
        qr.status = "need_verifycode"
        qr.verify_code = code

    def confirm(self, qrcode: str, *, baseurl: str = "") -> FakeBot:
        qr = self.qrs[qrcode]
        bot = self.new_bot(qr.owner_id or "wx-owner-1")
        qr.status, qr.token, qr.bot_id, qr.baseurl = "confirmed", bot.token, bot.bot_id, baseurl
        return bot

    def set_qr_status(self, qrcode: str, status: str) -> None:
        self.qrs[qrcode].status = status

    def calls(self, endpoint: str) -> list[Recorded]:
        return [r for r in self.requests if r.path.rstrip("/").endswith(endpoint)]

    # -- HTTP 入口 -------------------------------------------------------------

    async def _handle(self, request: httpx.Request) -> httpx.Response:
        parts = urlsplit(str(request.url))
        body: Any = None
        if request.content:
            try:
                body = json.loads(request.content)
            except ValueError:
                body = request.content
        record = Recorded(
            method=request.method,
            url=str(request.url),
            path=parts.path,
            query=parse_qs(parts.query),
            headers={k.lower(): v for k, v in request.headers.items()},
            body=body,
        )
        self.requests.append(record)

        if parts.hostname == CDN_HOST:
            return self._cdn(record)

        endpoint = parts.path.rstrip("/").rsplit("/", 1)[-1]
        fault = self._take_fault(endpoint)
        if fault == "network":
            raise httpx.ConnectError("connection reset", request=request)
        if fault == "timeout":
            raise httpx.ReadTimeout("read timed out", request=request)
        if fault == "http500":
            return httpx.Response(500, json={"errmsg": "boom"})
        if fault == "html":
            return httpx.Response(200, content=b"<html>gateway</html>")
        if fault == "expired":
            return httpx.Response(
                200, json={"ret": -14, "errcode": -14, "errmsg": "session expired"}
            )
        if fault == "ret-2":
            return httpx.Response(200, json={"ret": -2, "errmsg": "prepare failed"})

        if endpoint == "get_bot_qrcode":
            return self._begin_qr(record)
        if endpoint == "get_qrcode_status":
            return self._poll_qr(record)
        bot = self._authorize(record)
        if bot is None:
            return httpx.Response(401, json={"errmsg": "bad token"})
        if bot.expired:
            return httpx.Response(
                200, json={"ret": -14, "errcode": -14, "errmsg": "session expired"}
            )
        if endpoint == "getupdates":
            return await self._get_updates(bot, record)
        if endpoint == "sendmessage":
            return self._send_message(bot, record)
        if endpoint == "getconfig":
            user = record.body.get("ilink_user_id", "")
            return httpx.Response(200, json={"ret": 0, "typing_ticket": f"tt-{user}"})
        if endpoint == "sendtyping":
            bot.typing.append((record.body["ilink_user_id"], record.body["status"]))
            return httpx.Response(200, json={"ret": 0})
        if endpoint == "notifystart":
            bot.started += 1
            return httpx.Response(200, json={"ret": 0})
        if endpoint == "notifystop":
            bot.stopped += 1
            return httpx.Response(200, json={"ret": 0})
        return httpx.Response(404, json={"errmsg": f"unknown endpoint {endpoint}"})

    def _take_fault(self, endpoint: str) -> str:
        queue = self._faults.get(endpoint)
        return queue.pop(0) if queue else ""

    def _authorize(self, record: Recorded) -> FakeBot | None:
        header = record.headers.get("authorization", "")
        token = header.removeprefix("Bearer ").strip()
        return self.bots.get(token)

    def _begin_qr(self, record: Recorded) -> httpx.Response:
        self.qr_begin_bodies.append(record.body if isinstance(record.body, dict) else {})
        qrcode = f"qr-{uuid.uuid4().hex[:12]}"
        self.qrs[qrcode] = FakeQr(qrcode=qrcode)
        return httpx.Response(
            200,
            json={
                "qrcode": qrcode,
                "qrcode_img_content": f"https://liteapp.weixin.qq.com/q/{qrcode}",
            },
        )

    def _poll_qr(self, record: Recorded) -> httpx.Response:
        qrcode = (record.query.get("qrcode") or [""])[0]
        qr = self.qrs.get(qrcode)
        if qr is None:
            return httpx.Response(200, json={"status": "expired"})
        code = (record.query.get("verify_code") or [""])[0]
        qr.polled_with.append(code)
        if qr.status == "need_verifycode" and code:
            qr.verify_attempts += 1
            if code == qr.verify_code:
                qr.status = "scaned"
            elif qr.verify_attempts >= 3:
                qr.status = "verify_code_blocked"
        payload: dict[str, Any] = {"status": qr.status}
        if qr.status == "scaned_but_redirect":
            payload["redirect_host"] = qr.redirect_host
        if qr.status == "confirmed":
            payload.update(
                bot_token=qr.token,
                ilink_bot_id=qr.bot_id,
                ilink_user_id=qr.owner_id,
                baseurl=qr.baseurl,
            )
        return httpx.Response(200, json=payload)

    async def _get_updates(self, bot: FakeBot, record: Recorded) -> httpx.Response:
        cursor = int(record.body.get("get_updates_buf") or 0)
        fresh = [m for m in bot.inbox if m["seq"] > cursor]
        if not fresh:
            self._arrived.clear()
            try:
                await asyncio.wait_for(self._arrived.wait(), timeout=self.long_poll_s)
            except TimeoutError:
                pass
            fresh = [m for m in bot.inbox if m["seq"] > cursor]
        new_cursor = max([cursor, *[m["seq"] for m in fresh]])
        return httpx.Response(
            200,
            json={
                "ret": 0,
                "msgs": fresh,
                "get_updates_buf": str(new_cursor),
                "longpolling_timeout_ms": 35000,
            },
        )

    def _send_message(self, bot: FakeBot, record: Recorded) -> httpx.Response:
        msg = record.body["msg"]
        user = msg["to_user_id"]
        if msg.get("context_token") != bot.contexts.get(user):
            return httpx.Response(200, json={"ret": -2, "errmsg": "bad context_token"})
        if bot.replies.get(user, 0) >= bot.reply_quota:
            return httpx.Response(200, json={"ret": -2, "errmsg": "reply quota exceeded"})
        bot.replies[user] = bot.replies.get(user, 0) + 1
        bot.sent.append(msg)
        return httpx.Response(200, json={"ret": 0})

    def _cdn(self, record: Recorded) -> httpx.Response:
        param = unquote((record.query.get("encrypted_query_param") or [""])[0])
        data = self.images.get(param)
        if data is None:
            return httpx.Response(404, content=b"")
        return httpx.Response(200, content=data, headers={"content-length": str(len(data))})
