"""进程里共用的那一个 iLink 客户端，测试里可以换成挂着假服务的。"""

from __future__ import annotations

from .ilink import ILinkClient

_client: ILinkClient | None = None


def get_ilink_client() -> ILinkClient:
    """网页绑定流程和网关共用同一个 HTTP 连接池。"""
    global _client
    if _client is None:
        _client = ILinkClient()
    return _client


def set_ilink_client(client: ILinkClient | None) -> None:
    """换掉共用的客户端（测试用）；传 ``None`` 表示丢掉，下次用到再新建。"""
    global _client
    _client = client


async def close_ilink_client() -> None:
    global _client
    client, _client = _client, None
    if client is not None:
        await client.aclose()
