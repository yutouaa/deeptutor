"""家长机器人发给家长的网页链接：站点地址 + 这个学生现有的家长链接。

链接本身由 ``multi_user.parent_links`` 管（一个学生账号一个，建号时自动有）；机器人只是在家长
同意之后、或家长要的时候把它发过去。这里不做的事：不替学生新建链接（管理员关掉的就是关掉了，
不会因为家长绑了微信又长回来），不记录、不打日志口令。
"""

from __future__ import annotations

import logging

from deeptutor.multi_user import parent_links
from deeptutor.multi_user import wechat_bindings as store

logger = logging.getLogger(__name__)


def parent_link_url(student_id: str) -> str | None:
    """家长能直接打开的完整地址；站点地址没填、或这个学生现在没有链接，就是 ``None``。"""
    base, _source = store.effective_public_url()
    if not base:
        return None
    try:
        link = parent_links.get_link(student_id)
    except parent_links.ParentLinkStorageError:
        logger.warning("parent link record unreadable, not sending it (student %s)", student_id)
        return None
    if link is None:
        return None
    return f"{base}/parent/{link.token}"


__all__ = ["parent_link_url"]
