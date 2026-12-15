"""腾讯 iLink（微信 ClawBot）协议客户端。

只做协议这一层：扫码登录、长轮询收消息、发文字、输入状态、下载并解密图片。
不碰账号、不碰聊天，也不保存任何状态（令牌和游标都由调用方保管）。

协议细节取自 MIT 许可的 dsh-im（xmanrui/dsh-im）和腾讯 openclaw-weixin（协议版本 2.4.6），
出处见仓库根目录的 THIRD_PARTY_NOTICES.md。

安全约束都在这里一处执行，调用方不必重复：

- 只访问 https 的 weixin.qq.com / wechat.com 主机，端口只能是 443，不跟随 3xx 跳转；
  图片只从 ``novac2c.cdn.weixin.qq.com`` 的 ``/c2c/`` 路径下载。
- 令牌只放在请求头里；异常和日志里不带令牌，也不带消息正文。

腾讯没有公开这套接口的文档，下面的字段和限额是别人对真机行为的整理，所以
带数字的常量都集中在文件开头，真机测试后只改这里。
"""

from __future__ import annotations

import asyncio
import base64
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
import json
import os
import re
from typing import Any, Literal
from urllib.parse import quote, urljoin, urlsplit
import uuid

import httpx

ILINK_BASE_URL = "https://ilinkai.weixin.qq.com/"
CDN_BASE_URL = "https://novac2c.cdn.weixin.qq.com/c2c"
CDN_HOST = "novac2c.cdn.weixin.qq.com"

PROTOCOL_VERSION = "2.4.6"
CLIENT_VERSION = (2 << 16) | (4 << 8) | 6
APP_ID = "bot"
BOT_TYPE_PERSONAL = "3"
BOT_AGENT = "DeepTutor"

# getupdates / sendmessage 返回它，表示这个微信账号的登录态已经失效，只能让本人重新扫码。
SESSION_EXPIRED_CODE = "-14"

DEFAULT_TIMEOUT_S = 15.0
QR_BEGIN_TIMEOUT_S = 10.0
SIDE_TIMEOUT_S = 10.0
# 服务端大约挂 35 秒才返回；客户端多等几秒，免得无谓地中断。
LONG_POLL_TIMEOUT_S = 40.0
# 发文字时只对「根本没连上」的错误重试，两次等待的秒数。iLink 不按 client_id 去重，
# 所以超时和 HTTP 错误不重试（可能已经送达）。
SEND_RETRY_DELAYS_S: tuple[float, ...] = (0.4, 1.2)

# 登录二维码用的令牌列表最多带几个（取最后几个，去重）。
MAX_LOCAL_TOKENS = 10

# ---- 这个数要靠真机量（见 openspec/changes/wechat-bots/tasks.md 第 6 节）----
# 对同一个用户，每收到一条入站消息之后最多回几条。dsh-im 用约 10，别处文章说法不一，
# 真服务的限额没有公开资料；先取 8，留一点余地。量出来再改这里。
# （一条文字最长多少字见 ``formatting.MAX_SEGMENT_CHARS``，同样要量。）
MAX_REPLIES_PER_INBOUND = 8

# 解密前后的图片最大字节数由调用方给；密文比明文最多多一个填充块。
AES_BLOCK = 16

QrStatus = Literal[
    "waiting",
    "scanned",
    "confirmed",
    "expired",
    "need_verifycode",
    "verify_code_blocked",
    "already_bound",
]


class ILinkError(Exception):
    """iLink 调用失败。

    ``code`` 是稳定的短码，界面和日志按它分类；``provider_code`` 是微信返回的
    ``ret`` / ``errcode``。异常里不放令牌，也不放消息正文。
    """

    def __init__(
        self,
        code: str,
        message: str = "",
        *,
        status: int | None = None,
        provider_code: str | None = None,
    ) -> None:
        super().__init__(message or code)
        self.code = code
        self.status = status
        self.provider_code = provider_code


class ILinkSessionExpired(ILinkError):
    """微信那边的登录态失效（``ret`` / ``errcode`` 为 -14），需要本人重新扫码。"""

    def __init__(self, message: str = "") -> None:
        super().__init__("session-expired", message, provider_code=SESSION_EXPIRED_CODE)


@dataclass(frozen=True, slots=True)
class QrLogin:
    """刚申请到的登录二维码：``qrcode`` 用来轮询，``qr_url`` 是手机要扫的链接。"""

    qrcode: str
    qr_url: str


@dataclass(frozen=True, slots=True)
class LoginPoll:
    """轮询一次登录状态的结果。

    ``poll_base_url`` 和 ``base_url`` 故意分开：微信可以在扫码途中让后续轮询换一个主机
    （``poll_base_url``），也可以在确认后给出这个登录态以后要用的主机（``base_url``）。
    """

    status: QrStatus
    bot_token: str = ""
    bot_id: str = ""
    #: 扫码的那个微信用户的 iLink id，也就是这个机器人的主人。
    owner_id: str = ""
    base_url: str = ""
    poll_base_url: str = ""


@dataclass(frozen=True, slots=True)
class UpdatesBatch:
    """一次 getupdates 的结果。消息已按 ``seq`` 或 ``create_time_ms`` 排好。"""

    messages: tuple[dict[str, Any], ...]
    cursor: str
    #: 服务端建议的下一次长轮询时长（秒），没给就是 None。
    poll_timeout_s: float | None = None


# ---------------------------------------------------------------------------
# 地址和主机检查
# ---------------------------------------------------------------------------


def is_weixin_host(hostname: str) -> bool:
    """只认 weixin.qq.com、wechat.com 及其子域名。"""
    host = str(hostname or "").strip().lower().rstrip(".")
    if not host:
        return False
    return host in {"weixin.qq.com", "wechat.com"} or host.endswith(
        (".weixin.qq.com", ".wechat.com")
    )


def normalize_api_base_url(value: str) -> str:
    """把接口基址整理成 ``https://主机/路径/``，不是微信的主机就拒绝。"""
    try:
        parts = urlsplit(str(value or "").strip())
        port = parts.port
    except ValueError as exc:
        raise ILinkError("invalid-base-url", "invalid base url") from exc
    host = parts.hostname or ""
    if parts.scheme != "https" or not is_weixin_host(host) or port not in (None, 443):
        raise ILinkError("untrusted-base-url", "untrusted base url")
    path = parts.path or "/"
    if not path.endswith("/"):
        path += "/"
    return f"https://{host}{path}"


def resolve_server_base_url(value: str, fallback: str) -> str:
    """微信返回的主机（可能不带协议）整理成基址；没给就沿用 ``fallback``。"""
    text = str(value or "").strip()
    if not text:
        return normalize_api_base_url(fallback)
    if not text.lower().startswith(("http://", "https://")):
        text = f"https://{text}"
    return normalize_api_base_url(text)


def normalize_qr_url(value: Any) -> str:
    """二维码链接必须是微信域名下的 https 链接。"""
    text = value.strip() if isinstance(value, str) else ""
    if not text:
        raise ILinkError("invalid-qr", "missing qr url")
    try:
        parts = urlsplit(text)
    except ValueError as exc:
        raise ILinkError("invalid-qr", "invalid qr url") from exc
    if parts.scheme != "https" or not is_weixin_host(parts.hostname or ""):
        raise ILinkError("untrusted-qr", "untrusted qr url")
    return text


# ---------------------------------------------------------------------------
# 请求头和公共字段
# ---------------------------------------------------------------------------


def _random_uin() -> str:
    """``X-WECHAT-UIN``：随机 uint32 转十进制字符串再 base64，每个请求换一个。"""
    return base64.b64encode(str(int.from_bytes(os.urandom(4), "big")).encode()).decode()


def common_headers() -> dict[str, str]:
    return {"iLink-App-Id": APP_ID, "iLink-App-ClientVersion": str(CLIENT_VERSION)}


def authenticated_headers(token: str = "") -> dict[str, str]:
    headers = {
        **common_headers(),
        "Content-Type": "application/json",
        "AuthorizationType": "ilink_bot_token",
        "X-WECHAT-UIN": _random_uin(),
    }
    if token.strip():
        headers["Authorization"] = f"Bearer {token.strip()}"
    return headers


def base_info() -> dict[str, str]:
    return {"channel_version": PROTOCOL_VERSION, "bot_agent": BOT_AGENT}


def provider_code(value: Any, fields: Sequence[str] = ("errcode", "ret")) -> str | None:
    """微信在 ``ret`` / ``errcode`` 里给的失败码；都是 0 或没给就返回 None。"""
    if not isinstance(value, Mapping):
        return None
    for field in fields:
        raw = value.get(field)
        if raw is None or raw in (0, "0", ""):
            continue
        text = str(raw).strip()
        return text if re.fullmatch(r"-?[A-Za-z0-9_.:-]{1,160}", text) else "rejected"
    return None


# ---------------------------------------------------------------------------
# 消息字段
# ---------------------------------------------------------------------------


def message_id(message: Mapping[str, Any]) -> str:
    """消息的唯一 id：优先 ``message_id``，其次 ``client_id``。"""
    raw = message.get("message_id")
    if raw is not None and str(raw).strip():
        return str(raw).strip()
    raw = message.get("client_id")
    return str(raw).strip() if raw is not None else ""


def extract_text(message: Mapping[str, Any]) -> str:
    """消息里的第一段文字；没有文字时用语音的微信转写。都没有就是空串。"""
    for item in message.get("item_list") or []:
        if not isinstance(item, Mapping):
            continue
        if item.get("type") == 1:
            text = (item.get("text_item") or {}).get("text")
            if isinstance(text, str) and text.strip():
                return text.strip()
        if item.get("type") == 3:
            text = (item.get("voice_item") or {}).get("text")
            if isinstance(text, str) and text.strip():
                return text.strip()
    return ""


def extract_image_items(message: Mapping[str, Any]) -> list[dict[str, Any]]:
    """消息里所有图片项（``image_item``），保持原有顺序。"""
    found: list[dict[str, Any]] = []
    for item in message.get("item_list") or []:
        if isinstance(item, Mapping) and isinstance(item.get("image_item"), dict):
            found.append(item["image_item"])
    return found


def order_messages(messages: Iterable[Any]) -> list[dict[str, Any]]:
    """按 ``seq`` 排序，不是每条都有就退到 ``create_time_ms``，再不行保持原顺序。"""
    items = [m for m in messages if isinstance(m, dict)]
    if len(items) < 2:
        return items

    def numeric(message: dict[str, Any], field: str) -> float | None:
        raw = message.get(field)
        if isinstance(raw, bool):
            return None
        if isinstance(raw, int | float):
            return float(raw)
        if isinstance(raw, str) and raw.strip():
            try:
                return float(raw)
            except ValueError:
                return None
        return None

    for field in ("seq", "create_time_ms"):
        keys = [numeric(m, field) for m in items]
        if all(k is not None for k in keys):
            ranked = sorted(range(len(items)), key=lambda i: (keys[i], i))
            return [items[i] for i in ranked]
    return items


# ---------------------------------------------------------------------------
# 图片：密钥、下载地址、解密
# ---------------------------------------------------------------------------

_HEX32 = re.compile(r"[0-9a-fA-F]{32}")
_STRICT_B64 = re.compile(r"[A-Za-z0-9+/]+={0,2}")


def parse_image_aes_key(image_item: Mapping[str, Any]) -> bytes:
    """图片的 AES 密钥有两种写法：``aeskey`` 是 32 位十六进制，``media.aes_key`` 是 base64。

    base64 解出来可能是 16 字节原始密钥，也可能是 32 字节的十六进制文字。
    """
    direct = image_item.get("aeskey")
    if isinstance(direct, str) and direct.strip():
        if not _HEX32.fullmatch(direct.strip()):
            raise ILinkError("invalid-image-key", "invalid image key")
        return bytes.fromhex(direct.strip())

    media = image_item.get("media")
    encoded = media.get("aes_key") if isinstance(media, Mapping) else None
    if isinstance(encoded, str) and encoded.strip():
        text = encoded.strip()
        if len(text) % 4 == 0 and _STRICT_B64.fullmatch(text):
            raw = base64.b64decode(text)
            if len(raw) == 16:
                return raw
            if len(raw) == 32:
                try:
                    as_text = raw.decode("ascii")
                except UnicodeDecodeError:
                    as_text = ""
                if _HEX32.fullmatch(as_text):
                    return bytes.fromhex(as_text)
    raise ILinkError("invalid-image-key", "invalid image key")


def decrypt_image(ciphertext: bytes, key: bytes) -> bytes:
    """AES-128-ECB 解密并去掉 PKCS7 填充。"""
    if len(key) != 16 or not ciphertext or len(ciphertext) % AES_BLOCK != 0:
        raise ILinkError("invalid-image-ciphertext", "invalid image ciphertext")
    try:
        from cryptography.hazmat.primitives import padding
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    except ImportError as exc:  # 服务端依赖里的 python-jose[cryptography] 会装上它
        raise ILinkError("image-decrypt-unavailable", "cryptography is not installed") from exc
    try:
        decryptor = Cipher(algorithms.AES(key), modes.ECB()).decryptor()  # nosec B305
        padded = decryptor.update(ciphertext) + decryptor.finalize()
        unpadder = padding.PKCS7(128).unpadder()
        return unpadder.update(padded) + unpadder.finalize()
    except ValueError as exc:
        raise ILinkError("image-decryption-failed", "image decryption failed") from exc


def encrypt_image(plaintext: bytes, key: bytes) -> bytes:
    """AES-128-ECB 加密（PKCS7 填充）。机器人自己不发图，这个给测试里的假服务用。"""
    from cryptography.hazmat.primitives import padding
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    padder = padding.PKCS7(128).padder()
    padded = padder.update(plaintext) + padder.finalize()
    encryptor = Cipher(algorithms.AES(key), modes.ECB()).encryptor()  # nosec B305
    return encryptor.update(padded) + encryptor.finalize()


def image_download_url(media: Mapping[str, Any] | None) -> str:
    """图片下载地址：优先用 ``encrypt_query_param`` 拼 CDN 地址，否则校验 ``full_url``。"""
    media = media if isinstance(media, Mapping) else {}
    query = media.get("encrypt_query_param")
    if isinstance(query, str) and query.strip():
        return f"{CDN_BASE_URL}/download?encrypted_query_param={quote(query.strip(), safe='')}"
    full = media.get("full_url")
    if not isinstance(full, str) or not full.strip():
        raise ILinkError("missing-image-url", "missing image url")
    try:
        parts = urlsplit(full.strip())
        port = parts.port
    except ValueError as exc:
        raise ILinkError("invalid-image-url", "invalid image url") from exc
    if (
        parts.scheme != "https"
        or (parts.hostname or "").lower() != CDN_HOST
        or port not in (None, 443)
        or not parts.path.startswith("/c2c/")
    ):
        raise ILinkError("untrusted-image-url", "untrusted image url")
    query_part = f"?{parts.query}" if parts.query else ""
    return f"https://{CDN_HOST}{parts.path}{query_part}"


def sniff_image_mime(data: bytes) -> str | None:
    """按文件头认图片类型；认不出来就是 None（调用方据此拒收）。"""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


# ---------------------------------------------------------------------------
# 客户端
# ---------------------------------------------------------------------------


class ILinkClient:
    """iLink 的异步 HTTP 客户端。

    ``http`` 可以传入自己的 ``httpx.AsyncClient``（测试里挂假服务用）；不传就自己建一个，
    ``aclose()`` 时关掉。
    """

    def __init__(
        self,
        *,
        http: httpx.AsyncClient | None = None,
        send_retry_delays_s: Sequence[float] = SEND_RETRY_DELAYS_S,
    ) -> None:
        self._http = http
        self._owns_http = http is None
        self._send_retry_delays_s = tuple(send_retry_delays_s)

    async def __aenter__(self) -> ILinkClient:
        return self

    async def __aexit__(self, *_exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._http is not None and self._owns_http:
            await self._http.aclose()
            self._http = None

    def _client(self) -> httpx.AsyncClient:
        if self._http is None:
            # 不跟随跳转：真正的微信接口不会跳，跳了就是异常。
            self._http = httpx.AsyncClient(follow_redirects=False)
            self._owns_http = True
        return self._http

    async def _request_json(
        self,
        method: str,
        base_url: str,
        endpoint: str,
        *,
        body: Mapping[str, Any] | None = None,
        token: str = "",
        timeout_s: float = DEFAULT_TIMEOUT_S,
        authenticated: bool = True,
    ) -> dict[str, Any]:
        trusted = normalize_api_base_url(base_url)
        url = urljoin(trusted, endpoint)
        if not is_weixin_host(urlsplit(url).hostname or ""):
            raise ILinkError("untrusted-endpoint", "untrusted endpoint")
        headers = authenticated_headers(token) if authenticated else common_headers()
        content = (
            json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            if body is not None
            else None
        )
        try:
            response = await self._client().request(
                method, url, headers=headers, content=content, timeout=timeout_s
            )
        except httpx.TimeoutException as exc:
            raise ILinkError("timeout", "request timed out") from exc
        except httpx.HTTPError as exc:
            raise ILinkError("network-error", "network error") from exc
        if response.status_code >= 300:
            raise ILinkError(
                "http-error", f"http {response.status_code}", status=response.status_code
            )
        try:
            data = response.json()
        except ValueError as exc:
            raise ILinkError("invalid-response", "unparsable response") from exc
        if not isinstance(data, dict):
            raise ILinkError("invalid-response", "unexpected response shape")
        return data

    @staticmethod
    def _check_provider(data: Mapping[str, Any], reject_code: str) -> None:
        code = provider_code(data)
        if code is None:
            return
        if code == SESSION_EXPIRED_CODE:
            raise ILinkSessionExpired()
        raise ILinkError(reject_code, "rejected by provider", provider_code=code)

    # -- 扫码登录 ----------------------------------------------------------

    async def begin_login(
        self, *, local_tokens: Iterable[str] = (), base_url: str = ILINK_BASE_URL
    ) -> QrLogin:
        """申请登录二维码。``local_tokens`` 是本机已经持有的令牌，让服务端认出「已绑定」。"""
        cleaned = [t.strip() for t in local_tokens if isinstance(t, str) and t.strip()]
        tokens = list(dict.fromkeys(cleaned))[-MAX_LOCAL_TOKENS:]
        data = await self._request_json(
            "POST",
            base_url,
            f"ilink/bot/get_bot_qrcode?bot_type={quote(BOT_TYPE_PERSONAL, safe='')}",
            body={"local_token_list": tokens},
            timeout_s=QR_BEGIN_TIMEOUT_S,
        )
        code = provider_code(data)
        if code:
            raise ILinkError("qr-request-rejected", "qr request rejected", provider_code=code)
        qrcode = data.get("qrcode")
        if not isinstance(qrcode, str) or not qrcode.strip():
            raise ILinkError("invalid-qr", "missing qrcode")
        return QrLogin(
            qrcode=qrcode.strip(), qr_url=normalize_qr_url(data.get("qrcode_img_content"))
        )

    async def poll_login(
        self,
        qrcode: str,
        *,
        base_url: str = ILINK_BASE_URL,
        verify_code: str = "",
        timeout_s: float = LONG_POLL_TIMEOUT_S,
    ) -> LoginPoll:
        """轮询一次登录状态（服务端会挂住约 35 秒）。

        两种结果要特别注意：``confirmed`` 缺令牌或 id 算失败，不能存一个空令牌；
        认不出的状态按「继续等」处理，免得以后新增的状态把一次正常的登录打断。
        """
        if not qrcode.strip():
            raise ValueError("qrcode is required")
        endpoint = f"ilink/bot/get_qrcode_status?qrcode={quote(qrcode.strip(), safe='')}"
        if verify_code.strip():
            endpoint += f"&verify_code={quote(verify_code.strip(), safe='')}"
        try:
            data = await self._request_json(
                "GET",
                base_url,
                endpoint,
                timeout_s=timeout_s,
                authenticated=False,
            )
        except ILinkError as exc:
            if exc.code == "timeout":  # 长轮询没等到变化，当作还在等
                return LoginPoll(status="waiting")
            raise
        return interpret_login_status(data, fallback_base_url=base_url)

    # -- 收消息 ------------------------------------------------------------

    async def get_updates(
        self,
        *,
        base_url: str,
        token: str,
        cursor: str = "",
        timeout_s: float = LONG_POLL_TIMEOUT_S,
    ) -> UpdatesBatch:
        """长轮询取新消息。客户端超时算「没有新消息」；登录态失效抛 ``ILinkSessionExpired``。"""
        try:
            data = await self._request_json(
                "POST",
                base_url,
                "ilink/bot/getupdates",
                body={"get_updates_buf": cursor, "base_info": base_info()},
                token=token,
                timeout_s=timeout_s,
            )
        except ILinkError as exc:
            if exc.code == "timeout":
                return UpdatesBatch(messages=(), cursor=cursor)
            raise
        self._check_provider(data, "getupdates-rejected")
        raw_cursor = data.get("get_updates_buf")
        new_cursor = raw_cursor if isinstance(raw_cursor, str) and raw_cursor else cursor
        hint = data.get("longpolling_timeout_ms")
        poll_timeout = (
            min(max(float(hint) / 1000.0, 5.0), 60.0)
            if isinstance(hint, int | float) and not isinstance(hint, bool) and hint > 0
            else None
        )
        return UpdatesBatch(
            messages=tuple(order_messages(data.get("msgs") or [])),
            cursor=new_cursor,
            poll_timeout_s=poll_timeout,
        )

    # -- 发消息 ------------------------------------------------------------

    async def send_text(
        self,
        *,
        base_url: str,
        token: str,
        to_user_id: str,
        text: str,
        context_token: str = "",
        client_id: str = "",
    ) -> str:
        """发一段文字，返回这条消息的 ``client_id``。

        只有「根本没连上」才重试；重试用同一个 ``client_id``（iLink 不去重，
        刚好在连接断开前送达的那一条仍可能出现两次，这是已知并接受的）。
        """
        recipient = to_user_id.strip()
        content = text.strip()
        if not recipient or not content:
            raise ValueError("to_user_id and text are required")
        cid = client_id.strip() or f"dt-wechat-{uuid.uuid4()}"
        message: dict[str, Any] = {
            "from_user_id": "",
            "to_user_id": recipient,
            "client_id": cid,
            "message_type": 2,
            "message_state": 2,
            "item_list": [{"type": 1, "text_item": {"text": content}}],
        }
        if context_token.strip():
            message["context_token"] = context_token.strip()
        body = {"msg": message, "base_info": base_info()}
        attempt = 0
        while True:
            try:
                data = await self._request_json(
                    "POST", base_url, "ilink/bot/sendmessage", body=body, token=token
                )
                break
            except ILinkError as exc:
                if exc.code != "network-error" or attempt >= len(self._send_retry_delays_s):
                    raise
                await asyncio.sleep(self._send_retry_delays_s[attempt])
                attempt += 1
        self._check_provider(data, "send-rejected")
        return cid

    async def get_typing_ticket(
        self, *, base_url: str, token: str, to_user_id: str, context_token: str = ""
    ) -> str:
        """取「正在输入」要用的票据；服务端没给就是空串。"""
        body: dict[str, Any] = {"ilink_user_id": to_user_id.strip(), "base_info": base_info()}
        if context_token.strip():
            body["context_token"] = context_token.strip()
        data = await self._request_json(
            "POST",
            base_url,
            "ilink/bot/getconfig",
            body=body,
            token=token,
            timeout_s=SIDE_TIMEOUT_S,
        )
        self._check_provider(data, "config-rejected")
        ticket = data.get("typing_ticket")
        return ticket.strip() if isinstance(ticket, str) else ""

    async def send_typing(
        self, *, base_url: str, token: str, to_user_id: str, typing_ticket: str, typing: bool
    ) -> None:
        """显示（``typing=True``）或取消（False）「对方正在输入」。"""
        if not to_user_id.strip() or not typing_ticket.strip():
            raise ValueError("to_user_id and typing_ticket are required")
        data = await self._request_json(
            "POST",
            base_url,
            "ilink/bot/sendtyping",
            body={
                "ilink_user_id": to_user_id.strip(),
                "typing_ticket": typing_ticket.strip(),
                "status": 1 if typing else 2,
                "base_info": base_info(),
            },
            token=token,
            timeout_s=SIDE_TIMEOUT_S,
        )
        self._check_provider(data, "typing-rejected")

    async def notify_start(self, *, base_url: str, token: str) -> None:
        """告诉微信这个机器人上线了（轮询开始前调用）。"""
        data = await self._request_json(
            "POST",
            base_url,
            "ilink/bot/msg/notifystart",
            body={"base_info": base_info()},
            token=token,
            timeout_s=SIDE_TIMEOUT_S,
        )
        self._check_provider(data, "start-rejected")

    async def notify_stop(self, *, base_url: str, token: str) -> None:
        """告诉微信这个机器人下线了（停止轮询后调用，失败无所谓）。"""
        data = await self._request_json(
            "POST",
            base_url,
            "ilink/bot/msg/notifystop",
            body={"base_info": base_info()},
            token=token,
            timeout_s=SIDE_TIMEOUT_S,
        )
        self._check_provider(data, "stop-rejected")

    # -- 图片 --------------------------------------------------------------

    async def download_image(self, image_item: Mapping[str, Any], *, max_bytes: int) -> bytes:
        """下载并解密一张图片，返回明文字节。

        边下边数字节，超过 ``max_bytes``（加一个填充块）就中断；解密后认不出是
        图片格式也拒绝。
        """
        key = parse_image_aes_key(image_item)
        url = image_download_url(image_item.get("media"))
        limit = max_bytes + AES_BLOCK
        chunks: list[bytes] = []
        size = 0
        try:
            async with self._client().stream(
                "GET", url, headers=common_headers(), timeout=DEFAULT_TIMEOUT_S * 2
            ) as response:
                if response.status_code >= 300:
                    raise ILinkError(
                        "image-download-failed",
                        f"http {response.status_code}",
                        status=response.status_code,
                    )
                declared = response.headers.get("content-length", "")
                if declared.isdigit() and int(declared) > limit:
                    raise ILinkError("image-too-large", "image too large")
                async for chunk in response.aiter_bytes():
                    size += len(chunk)
                    if size > limit:
                        raise ILinkError("image-too-large", "image too large")
                    chunks.append(chunk)
        except httpx.TimeoutException as exc:
            raise ILinkError("timeout", "image download timed out") from exc
        except httpx.HTTPError as exc:
            raise ILinkError("network-error", "image download failed") from exc
        plain = decrypt_image(b"".join(chunks), key)
        if len(plain) > max_bytes:
            raise ILinkError("image-too-large", "image too large")
        if sniff_image_mime(plain) is None:
            raise ILinkError("unsupported-image", "unsupported image type")
        return plain


def interpret_login_status(payload: Any, *, fallback_base_url: str = ILINK_BASE_URL) -> LoginPoll:
    """读懂一次 ``get_qrcode_status`` 的返回。"""
    if not isinstance(payload, Mapping):
        return LoginPoll(status="waiting")
    status = str(payload.get("status") or "")
    if status == "confirmed":
        token = str(payload.get("bot_token") or "").strip()
        bot_id = str(payload.get("ilink_bot_id") or "").strip()
        owner_id = str(payload.get("ilink_user_id") or "").strip()
        if not (token and bot_id and owner_id):
            raise ILinkError("incomplete-login", "login confirmed without credentials")
        return LoginPoll(
            status="confirmed",
            bot_token=token,
            bot_id=bot_id,
            owner_id=owner_id,
            base_url=resolve_server_base_url(str(payload.get("baseurl") or ""), fallback_base_url),
        )
    if status == "scaned":
        return LoginPoll(status="scanned")
    if status == "scaned_but_redirect":
        return LoginPoll(
            status="scanned",
            poll_base_url=resolve_server_base_url(
                str(payload.get("redirect_host") or ""), fallback_base_url
            ),
        )
    if status == "expired":
        return LoginPoll(status="expired")
    if status == "need_verifycode":
        return LoginPoll(status="need_verifycode")
    if status == "verify_code_blocked":
        return LoginPoll(status="verify_code_blocked")
    if status == "binded_redirect":
        return LoginPoll(status="already_bound")
    return LoginPoll(status="waiting")


__all__ = [
    "BOT_AGENT",
    "BOT_TYPE_PERSONAL",
    "CDN_BASE_URL",
    "CDN_HOST",
    "CLIENT_VERSION",
    "ILINK_BASE_URL",
    "ILinkClient",
    "ILinkError",
    "ILinkSessionExpired",
    "LONG_POLL_TIMEOUT_S",
    "LoginPoll",
    "PROTOCOL_VERSION",
    "QrLogin",
    "QrStatus",
    "SESSION_EXPIRED_CODE",
    "UpdatesBatch",
    "authenticated_headers",
    "base_info",
    "common_headers",
    "decrypt_image",
    "encrypt_image",
    "extract_image_items",
    "extract_text",
    "image_download_url",
    "interpret_login_status",
    "is_weixin_host",
    "message_id",
    "normalize_api_base_url",
    "normalize_qr_url",
    "order_messages",
    "parse_image_aes_key",
    "provider_code",
    "resolve_server_base_url",
    "sniff_image_mime",
]
