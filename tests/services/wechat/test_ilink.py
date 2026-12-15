"""iLink 协议客户端：打到假服务上，核对请求形状、状态解释、失效处理和安全检查。"""

from __future__ import annotations

import base64
import json

import httpx
import pytest

from deeptutor.services.wechat import ilink
from deeptutor.services.wechat.ilink import (
    ILinkClient,
    ILinkError,
    ILinkSessionExpired,
)
from tests.services.wechat.fake_ilink import JPEG_BYTES, PNG_BYTES, FakeILink

BASE = ilink.ILINK_BASE_URL


@pytest.fixture
def fake() -> FakeILink:
    return FakeILink()


@pytest.fixture
def client(fake: FakeILink) -> ILinkClient:
    return ILinkClient(http=fake.client(), send_retry_delays_s=(0, 0))


# ---------------------------------------------------------------------------
# 地址和主机检查
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "host",
    ["weixin.qq.com", "ilinkai.weixin.qq.com", "a.b.weixin.qq.com", "wechat.com", "x.wechat.com."],
)
def test_weixin_hosts_are_accepted(host: str) -> None:
    assert ilink.is_weixin_host(host)


@pytest.mark.parametrize(
    "host",
    [
        "",
        "qq.com",
        "evilweixin.qq.com",
        "weixin.qq.com.evil.com",
        "weixin.qq.com@evil.com",
        "localhost",
    ],
)
def test_other_hosts_are_refused(host: str) -> None:
    assert not ilink.is_weixin_host(host)


def test_api_base_url_is_normalised_and_checked() -> None:
    assert ilink.normalize_api_base_url("https://ilinkai.weixin.qq.com") == BASE
    assert ilink.normalize_api_base_url("https://u:p@a.weixin.qq.com:443/x?q=1#f") == (
        "https://a.weixin.qq.com/x/"
    )
    for bad in (
        "http://ilinkai.weixin.qq.com/",
        "https://evil.example.com/",
        "https://ilinkai.weixin.qq.com:8443/",
        "https://weixin.qq.com.evil.com/",
        "",
        "not a url",
    ):
        with pytest.raises(ILinkError) as caught:
            ilink.normalize_api_base_url(bad)
        assert caught.value.code in {"untrusted-base-url", "invalid-base-url"}


def test_server_base_url_accepts_bare_hosts_and_falls_back() -> None:
    assert ilink.resolve_server_base_url("redirect.weixin.qq.com", BASE) == (
        "https://redirect.weixin.qq.com/"
    )
    assert ilink.resolve_server_base_url("", BASE) == BASE
    with pytest.raises(ILinkError):
        ilink.resolve_server_base_url("evil.example.com", BASE)


def test_qr_url_must_be_https_on_a_weixin_host() -> None:
    assert ilink.normalize_qr_url("https://liteapp.weixin.qq.com/q/abc") == (
        "https://liteapp.weixin.qq.com/q/abc"
    )
    for bad in ("http://liteapp.weixin.qq.com/q/abc", "https://evil.example.com/q", "", None, 5):
        with pytest.raises(ILinkError):
            ilink.normalize_qr_url(bad)


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------


def test_provider_code_reads_ret_and_errcode() -> None:
    assert ilink.provider_code({"ret": 0, "errcode": 0}) is None
    assert ilink.provider_code({"ret": "0"}) is None
    assert ilink.provider_code({}) is None
    assert ilink.provider_code(None) is None
    assert ilink.provider_code({"ret": -2}) == "-2"
    assert ilink.provider_code({"errcode": -14, "ret": 0}) == "-14"
    assert ilink.provider_code({"ret": "weird code with spaces"}) == "rejected"


def test_headers_carry_client_version_and_a_fresh_uin() -> None:
    first = ilink.authenticated_headers("tok")
    second = ilink.authenticated_headers("tok")
    assert first["Authorization"] == "Bearer tok"
    assert first["AuthorizationType"] == "ilink_bot_token"
    assert first["iLink-App-Id"] == "bot"
    assert first["iLink-App-ClientVersion"] == str((2 << 16) | (4 << 8) | 6)
    assert "Authorization" not in ilink.authenticated_headers("")
    assert "Authorization" not in ilink.common_headers()
    uin = base64.b64decode(first["X-WECHAT-UIN"]).decode()
    assert uin.isdigit() and 0 <= int(uin) < 2**32
    assert first["X-WECHAT-UIN"] != second["X-WECHAT-UIN"]  # 每个请求换一个，撞上的概率是 2^-32


def test_order_messages_prefers_seq_then_time_then_arrival() -> None:
    by_seq = [{"id": "b", "seq": 2}, {"id": "a", "seq": "1"}, {"id": "c", "seq": 3}]
    assert [m["id"] for m in ilink.order_messages(by_seq)] == ["a", "b", "c"]
    by_time = [{"id": "b", "create_time_ms": 20}, {"id": "a", "seq": 1, "create_time_ms": 10}]
    assert [m["id"] for m in ilink.order_messages(by_time)] == ["a", "b"]
    mixed = [{"id": "x"}, {"id": "y", "seq": 1}]
    assert [m["id"] for m in ilink.order_messages(mixed)] == ["x", "y"]
    assert ilink.order_messages(["junk", {"id": "z"}, 3]) == [{"id": "z"}]


def test_message_fields() -> None:
    assert ilink.message_id({"message_id": 123}) == "123"
    assert ilink.message_id({"client_id": " c1 "}) == "c1"
    assert ilink.message_id({}) == ""
    text = {"item_list": [{"type": 1, "text_item": {"text": "  你好 "}}]}
    assert ilink.extract_text(text) == "你好"
    voice = {"item_list": [{"type": 3, "voice_item": {"text": "转写的话"}}]}
    assert ilink.extract_text(voice) == "转写的话"
    assert ilink.extract_text({"item_list": [{"type": 2, "image_item": {}}]}) == ""
    two = {"item_list": [{"type": 2, "image_item": {"a": 1}}, {"type": 2, "image_item": {"b": 2}}]}
    assert ilink.extract_image_items(two) == [{"a": 1}, {"b": 2}]


# ---------------------------------------------------------------------------
# 图片：密钥、地址、解密
# ---------------------------------------------------------------------------


def test_image_key_formats() -> None:
    raw = bytes(range(16))
    assert ilink.parse_image_aes_key({"aeskey": raw.hex()}) == raw
    assert ilink.parse_image_aes_key({"media": {"aes_key": base64.b64encode(raw).decode()}}) == raw
    hex_text = base64.b64encode(raw.hex().encode()).decode()
    assert ilink.parse_image_aes_key({"media": {"aes_key": hex_text}}) == raw
    for bad in (
        {},
        {"aeskey": "zz" * 16},
        {"aeskey": "abcd"},
        {"media": {"aes_key": "not base64!!"}},
        {"media": {"aes_key": base64.b64encode(b"short").decode()}},
    ):
        with pytest.raises(ILinkError) as caught:
            ilink.parse_image_aes_key(bad)
        assert caught.value.code == "invalid-image-key"


def test_image_round_trip_and_bad_ciphertext() -> None:
    key = bytes(range(16))
    cipher = ilink.encrypt_image(JPEG_BYTES, key)
    assert len(cipher) % 16 == 0
    assert ilink.decrypt_image(cipher, key) == JPEG_BYTES
    for bad in (b"", b"x" * 15, b"x" * 32):
        with pytest.raises(ILinkError):
            ilink.decrypt_image(bad, key)
    with pytest.raises(ILinkError):
        ilink.decrypt_image(cipher, b"short")


def test_image_download_url_rules() -> None:
    url = ilink.image_download_url({"encrypt_query_param": "a b+c/d"})
    assert url == f"{ilink.CDN_BASE_URL}/download?encrypted_query_param=a%20b%2Bc%2Fd"
    good = f"https://{ilink.CDN_HOST}/c2c/download?x=1"
    assert ilink.image_download_url({"full_url": good}) == good
    for bad in (
        {},
        {"full_url": ""},
        {"full_url": f"http://{ilink.CDN_HOST}/c2c/x"},
        {"full_url": "https://evil.example.com/c2c/x"},
        {"full_url": f"https://{ilink.CDN_HOST}/other/x"},
        {"full_url": f"https://{ilink.CDN_HOST}:8443/c2c/x"},
        {"full_url": f"https://{ilink.CDN_HOST}.evil.com/c2c/x"},
    ):
        with pytest.raises(ILinkError):
            ilink.image_download_url(bad)


def test_sniff_image_mime() -> None:
    assert ilink.sniff_image_mime(JPEG_BYTES) == "image/jpeg"
    assert ilink.sniff_image_mime(PNG_BYTES) == "image/png"
    assert ilink.sniff_image_mime(b"GIF89a....") == "image/gif"
    assert ilink.sniff_image_mime(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "image/webp"
    assert ilink.sniff_image_mime(b"<html>") is None
    assert ilink.sniff_image_mime(b"") is None


# ---------------------------------------------------------------------------
# 扫码登录
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_begin_login_sends_unique_recent_tokens(fake: FakeILink, client: ILinkClient) -> None:
    tokens = [f"t{i}" for i in range(14)] + ["t13", " ", ""]
    qr = await client.begin_login(local_tokens=tokens)
    assert qr.qrcode in fake.qrs
    assert qr.qr_url == f"https://liteapp.weixin.qq.com/q/{qr.qrcode}"
    sent = fake.qr_begin_bodies[0]["local_token_list"]
    assert sent == [f"t{i}" for i in range(4, 14)]
    call = fake.calls("get_bot_qrcode")[0]
    assert call.method == "POST" and call.query == {"bot_type": ["3"]}
    assert "authorization" not in call.headers
    assert call.headers["authorizationtype"] == "ilink_bot_token"


@pytest.mark.asyncio
async def test_begin_login_refuses_untrusted_qr_url() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, json={"qrcode": "q1", "qrcode_img_content": "https://evil.example.com/q"}
        )

    client = ILinkClient(http=httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    with pytest.raises(ILinkError) as caught:
        await client.begin_login()
    assert caught.value.code == "untrusted-qr"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload", "code"),
    [
        ({"ret": -1, "qrcode": "q"}, "qr-request-rejected"),
        ({"qrcode": ""}, "invalid-qr"),
        ({}, "invalid-qr"),
    ],
)
async def test_begin_login_rejections(payload: dict, code: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    client = ILinkClient(http=httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    with pytest.raises(ILinkError) as caught:
        await client.begin_login()
    assert caught.value.code == code


@pytest.mark.asyncio
async def test_poll_login_walks_through_the_statuses(fake: FakeILink, client: ILinkClient) -> None:
    qr = await client.begin_login()
    assert (await client.poll_login(qr.qrcode)).status == "waiting"
    fake.scan(qr.qrcode, owner_id="wx-me")
    assert (await client.poll_login(qr.qrcode)).status == "scanned"
    bot = fake.confirm(qr.qrcode, baseurl="https://hz.weixin.qq.com")
    done = await client.poll_login(qr.qrcode)
    assert done.status == "confirmed"
    assert (done.bot_token, done.bot_id, done.owner_id) == (bot.token, bot.bot_id, "wx-me")
    assert done.base_url == "https://hz.weixin.qq.com/"
    poll = fake.calls("get_qrcode_status")[0]
    assert poll.method == "GET" and "authorization" not in poll.headers
    assert "x-wechat-uin" not in poll.headers


@pytest.mark.asyncio
async def test_poll_login_redirect_moves_the_poll_host(
    fake: FakeILink, client: ILinkClient
) -> None:
    qr = await client.begin_login()
    fake.scan(qr.qrcode, redirect_host="other.weixin.qq.com")
    poll = await client.poll_login(qr.qrcode)
    assert poll.status == "scanned"
    assert poll.poll_base_url == "https://other.weixin.qq.com/"


@pytest.mark.asyncio
async def test_poll_login_verify_code_flow(fake: FakeILink, client: ILinkClient) -> None:
    qr = await client.begin_login()
    fake.scan(qr.qrcode)
    fake.require_verify(qr.qrcode, "654321")
    assert (await client.poll_login(qr.qrcode)).status == "need_verifycode"
    assert (await client.poll_login(qr.qrcode, verify_code="000000")).status == "need_verifycode"
    assert (await client.poll_login(qr.qrcode, verify_code="654321")).status == "scanned"
    assert fake.qrs[qr.qrcode].polled_with[-1] == "654321"


@pytest.mark.asyncio
async def test_poll_login_blocked_expired_and_already_bound(
    fake: FakeILink, client: ILinkClient
) -> None:
    qr = await client.begin_login()
    for status, expected in (
        ("verify_code_blocked", "verify_code_blocked"),
        ("expired", "expired"),
        ("binded_redirect", "already_bound"),
        ("some_future_status", "waiting"),
    ):
        fake.set_qr_status(qr.qrcode, status)
        assert (await client.poll_login(qr.qrcode)).status == expected


@pytest.mark.asyncio
async def test_poll_login_confirmed_without_credentials_is_an_error(
    fake: FakeILink, client: ILinkClient
) -> None:
    qr = await client.begin_login()
    fake.set_qr_status(qr.qrcode, "confirmed")  # 假服务这时没有令牌可给
    with pytest.raises(ILinkError) as caught:
        await client.poll_login(qr.qrcode)
    assert caught.value.code == "incomplete-login"


@pytest.mark.asyncio
async def test_poll_login_refuses_an_untrusted_confirmed_host(
    fake: FakeILink, client: ILinkClient
) -> None:
    qr = await client.begin_login()
    fake.scan(qr.qrcode)
    fake.confirm(qr.qrcode, baseurl="https://evil.example.com")
    with pytest.raises(ILinkError) as caught:
        await client.poll_login(qr.qrcode)
    assert caught.value.code == "untrusted-base-url"


@pytest.mark.asyncio
async def test_poll_login_timeout_counts_as_still_waiting(
    fake: FakeILink, client: ILinkClient
) -> None:
    qr = await client.begin_login()
    fake.fail("get_qrcode_status", "timeout")
    assert (await client.poll_login(qr.qrcode)).status == "waiting"


# ---------------------------------------------------------------------------
# 收消息
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_updates_delivers_in_order_and_advances_the_cursor(
    fake: FakeILink, client: ILinkClient
) -> None:
    bot = fake.new_bot("wx-me")
    first = fake.inject_text(bot, "一")
    second = fake.inject_text(bot, "二")
    batch = await client.get_updates(base_url=BASE, token=bot.token, cursor="")
    assert [ilink.message_id(m) for m in batch.messages] == [
        first["message_id"],
        second["message_id"],
    ]
    assert batch.cursor == "2"
    assert batch.poll_timeout_s == 35.0
    again = await client.get_updates(base_url=BASE, token=bot.token, cursor=batch.cursor)
    assert again.messages == () and again.cursor == "2"
    third = fake.inject_text(bot, "三")
    later = await client.get_updates(base_url=BASE, token=bot.token, cursor=again.cursor)
    assert [ilink.message_id(m) for m in later.messages] == [third["message_id"]]
    call = fake.calls("getupdates")[0]
    assert call.headers["authorization"] == f"Bearer {bot.token}"
    assert call.body["base_info"]["channel_version"] == "2.4.6"


@pytest.mark.asyncio
async def test_get_updates_session_expired(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot()
    fake.expire_session(bot)
    with pytest.raises(ILinkSessionExpired) as caught:
        await client.get_updates(base_url=BASE, token=bot.token)
    assert caught.value.code == "session-expired" and caught.value.provider_code == "-14"


@pytest.mark.asyncio
async def test_get_updates_other_failures(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot()
    fake.fail("getupdates", "ret-2")
    with pytest.raises(ILinkError) as caught:
        await client.get_updates(base_url=BASE, token=bot.token)
    assert caught.value.code == "getupdates-rejected" and caught.value.provider_code == "-2"
    fake.fail("getupdates", "http500")
    with pytest.raises(ILinkError) as caught:
        await client.get_updates(base_url=BASE, token=bot.token)
    assert caught.value.code == "http-error" and caught.value.status == 500
    fake.fail("getupdates", "html")
    with pytest.raises(ILinkError) as caught:
        await client.get_updates(base_url=BASE, token=bot.token)
    assert caught.value.code == "invalid-response"
    fake.fail("getupdates", "network")
    with pytest.raises(ILinkError) as caught:
        await client.get_updates(base_url=BASE, token=bot.token)
    assert caught.value.code == "network-error"


@pytest.mark.asyncio
async def test_get_updates_timeout_is_an_empty_batch(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot()
    fake.fail("getupdates", "timeout")
    batch = await client.get_updates(base_url=BASE, token=bot.token, cursor="7")
    assert batch.messages == () and batch.cursor == "7"


@pytest.mark.asyncio
async def test_bad_token_is_an_http_error(fake: FakeILink, client: ILinkClient) -> None:
    with pytest.raises(ILinkError) as caught:
        await client.get_updates(base_url=BASE, token="nope")
    assert caught.value.code == "http-error" and caught.value.status == 401


# ---------------------------------------------------------------------------
# 发消息
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_send_text_payload(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot("wx-me")
    message = fake.inject_text(bot, "问题")
    client_id = await client.send_text(
        base_url=BASE,
        token=bot.token,
        to_user_id="wx-me",
        text=" 回答 ",
        context_token=message["context_token"],
    )
    assert client_id.startswith("dt-wechat-")
    sent = bot.sent[0]
    assert sent["to_user_id"] == "wx-me" and sent["from_user_id"] == ""
    assert sent["message_type"] == 2 and sent["message_state"] == 2
    assert sent["item_list"] == [{"type": 1, "text_item": {"text": "回答"}}]
    assert sent["client_id"] == client_id
    assert fake.calls("sendmessage")[0].headers["content-type"] == "application/json"


@pytest.mark.asyncio
async def test_send_text_rejected_without_the_right_context_token(
    fake: FakeILink, client: ILinkClient
) -> None:
    bot = fake.new_bot("wx-me")
    fake.inject_text(bot, "问题")
    with pytest.raises(ILinkError) as caught:
        await client.send_text(
            base_url=BASE, token=bot.token, to_user_id="wx-me", text="x", context_token="stale"
        )
    assert caught.value.code == "send-rejected" and caught.value.provider_code == "-2"


@pytest.mark.asyncio
async def test_send_text_session_expired(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot("wx-me")
    message = fake.inject_text(bot, "问题")
    fake.fail("sendmessage", "expired")
    with pytest.raises(ILinkSessionExpired):
        await client.send_text(
            base_url=BASE,
            token=bot.token,
            to_user_id="wx-me",
            text="x",
            context_token=message["context_token"],
        )


@pytest.mark.asyncio
async def test_send_text_retries_only_when_nothing_arrived(
    fake: FakeILink, client: ILinkClient
) -> None:
    bot = fake.new_bot("wx-me")
    token = fake.inject_text(bot, "问题")["context_token"]
    fake.fail("sendmessage", "network", times=2)
    cid = await client.send_text(
        base_url=BASE, token=bot.token, to_user_id="wx-me", text="ok", context_token=token
    )
    attempts = fake.calls("sendmessage")
    assert len(attempts) == 3
    assert {a.body["msg"]["client_id"] for a in attempts} == {cid}
    assert len(bot.sent) == 1

    fake.fail("sendmessage", "network", times=3)
    with pytest.raises(ILinkError) as caught:
        await client.send_text(
            base_url=BASE, token=bot.token, to_user_id="wx-me", text="ok", context_token=token
        )
    assert caught.value.code == "network-error"

    before = len(fake.calls("sendmessage"))
    fake.fail("sendmessage", "http500")
    with pytest.raises(ILinkError):
        await client.send_text(
            base_url=BASE, token=bot.token, to_user_id="wx-me", text="ok", context_token=token
        )
    fake.fail("sendmessage", "timeout")
    with pytest.raises(ILinkError):
        await client.send_text(
            base_url=BASE, token=bot.token, to_user_id="wx-me", text="ok", context_token=token
        )
    assert len(fake.calls("sendmessage")) == before + 2  # 超时和 HTTP 错误不重发


@pytest.mark.asyncio
async def test_send_text_needs_a_recipient_and_text(client: ILinkClient) -> None:
    with pytest.raises(ValueError):
        await client.send_text(base_url=BASE, token="t", to_user_id="", text="x")
    with pytest.raises(ValueError):
        await client.send_text(base_url=BASE, token="t", to_user_id="u", text="   ")


@pytest.mark.asyncio
async def test_typing_and_notify_calls(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot("wx-me")
    ticket = await client.get_typing_ticket(
        base_url=BASE, token=bot.token, to_user_id="wx-me", context_token="c"
    )
    assert ticket == "tt-wx-me"
    await client.send_typing(
        base_url=BASE, token=bot.token, to_user_id="wx-me", typing_ticket=ticket, typing=True
    )
    await client.send_typing(
        base_url=BASE, token=bot.token, to_user_id="wx-me", typing_ticket=ticket, typing=False
    )
    assert bot.typing == [("wx-me", 1), ("wx-me", 2)]
    await client.notify_start(base_url=BASE, token=bot.token)
    await client.notify_stop(base_url=BASE, token=bot.token)
    assert (bot.started, bot.stopped) == (1, 1)
    with pytest.raises(ValueError):
        await client.send_typing(
            base_url=BASE, token=bot.token, to_user_id="wx-me", typing_ticket="", typing=True
        )


@pytest.mark.asyncio
async def test_notify_start_reports_an_expired_session(
    fake: FakeILink, client: ILinkClient
) -> None:
    bot = fake.new_bot()
    fake.expire_session(bot)
    with pytest.raises(ILinkSessionExpired):
        await client.notify_start(base_url=BASE, token=bot.token)


# ---------------------------------------------------------------------------
# 图片下载
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize("style", ["hex", "b64-raw", "b64-hex"])
async def test_download_image_decrypts(fake: FakeILink, client: ILinkClient, style: str) -> None:
    item = fake.add_image(PNG_BYTES, key_style=style)
    assert await client.download_image(item, max_bytes=10_000) == PNG_BYTES
    assert fake.calls("download")[0].headers.get("authorization") is None


@pytest.mark.asyncio
async def test_download_image_size_limit(fake: FakeILink, client: ILinkClient) -> None:
    item = fake.add_image(JPEG_BYTES + b"x" * 4000)
    with pytest.raises(ILinkError) as caught:
        await client.download_image(item, max_bytes=1000)
    assert caught.value.code == "image-too-large"


@pytest.mark.asyncio
async def test_download_image_rejects_non_images(fake: FakeILink, client: ILinkClient) -> None:
    item = fake.add_image(b"<html>not an image at all</html>")
    with pytest.raises(ILinkError) as caught:
        await client.download_image(item, max_bytes=10_000)
    assert caught.value.code == "unsupported-image"


@pytest.mark.asyncio
async def test_download_image_missing_file_and_untrusted_url(
    fake: FakeILink, client: ILinkClient
) -> None:
    item = fake.add_image()
    item["media"]["encrypt_query_param"] = "does-not-exist"
    with pytest.raises(ILinkError) as caught:
        await client.download_image(item, max_bytes=10_000)
    assert caught.value.code == "image-download-failed" and caught.value.status == 404
    evil = {"aeskey": "00" * 16, "media": {"full_url": "https://evil.example.com/c2c/x"}}
    with pytest.raises(ILinkError) as caught:
        await client.download_image(evil, max_bytes=10_000)
    assert caught.value.code == "untrusted-image-url"
    assert not [r for r in fake.requests if "evil" in r.url]


# ---------------------------------------------------------------------------
# 安全：跳转、令牌不外泄
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_redirects_are_not_followed() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(302, headers={"location": "https://evil.example.com/steal"})

    client = ILinkClient()
    client._http = httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=False)
    with pytest.raises(ILinkError) as caught:
        await client.get_updates(base_url=BASE, token="secret-token")
    assert caught.value.code == "http-error" and caught.value.status == 302
    assert seen == [f"{BASE}ilink/bot/getupdates"]
    await client.aclose()


@pytest.mark.asyncio
async def test_untrusted_base_url_never_sends_a_request(
    fake: FakeILink, client: ILinkClient
) -> None:
    with pytest.raises(ILinkError):
        await client.get_updates(base_url="https://evil.example.com/", token="secret-token")
    assert fake.requests == []


@pytest.mark.asyncio
async def test_token_and_text_do_not_leak_into_errors(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot("wx-me")
    fake.inject_text(bot, "问题")
    secret_text = "这是一段不该出现在异常里的学生提问"
    with pytest.raises(ILinkError) as caught:
        await client.send_text(
            base_url=BASE,
            token=bot.token,
            to_user_id="wx-me",
            text=secret_text,
            context_token="stale",
        )
    rendered = f"{caught.value!s} {caught.value!r} {caught.value.code}"
    assert bot.token not in rendered and secret_text not in rendered


@pytest.mark.asyncio
async def test_json_body_keeps_chinese_text_unescaped(fake: FakeILink, client: ILinkClient) -> None:
    bot = fake.new_bot("wx-me")
    token = fake.inject_text(bot, "问题")["context_token"]
    captured: list[bytes] = []
    original = fake._handle

    async def spy(request: httpx.Request) -> httpx.Response:
        captured.append(request.content)
        return await original(request)

    client = ILinkClient(http=httpx.AsyncClient(transport=httpx.MockTransport(spy)))
    await client.send_text(
        base_url=BASE, token=bot.token, to_user_id="wx-me", text="你好，世界", context_token=token
    )
    assert "你好，世界".encode() in captured[0]
    assert json.loads(captured[0])["msg"]["item_list"][0]["text_item"]["text"] == "你好，世界"
