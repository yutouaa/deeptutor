"""Mask labelled credentials at log output boundaries, not in application state."""

from __future__ import annotations

import re
from typing import Any

_MASK = "[REDACTED]"
_FIELD = (
    r"(?:(?:proxy[-_])?authorization|(?:set[-_])?cookie|(?:[\w]+[-_])?api[-_]?key"
    r"|(?:\w+[-_])?(?:password|secret|token)|(?:access|refresh|id)token|clientsecret"
    r"|signature|x-amz-signature|x-goog-signature|invite_code|pairing_code|password_hash)"
)
_SENSITIVE = re.compile(_FIELD, re.IGNORECASE)
_ASSIGNMENT = re.compile(
    rf"""(?P<label>(?<![\w-])["']?{_FIELD}["']?[ \t]*[:=][ \t]*)"""
    r"""(?:\[REDACTED\]|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|"""
    r"""(?:Bearer[ \t]+|Basic[ \t]+)?[^\s,;'"&#}\]]+)""",
    re.IGNORECASE,
)
_QUERY = re.compile(
    rf"""([?&](?:{_FIELD}|key|sig|code|ticket|pin|x-amz-credential|x-amz-security-token)=)[^&#\s'"]+""",
    re.IGNORECASE,
)
_AUTH = re.compile(r"\b(Bearer)[ \t]+[a-z0-9._~+/-]+=*", re.IGNORECASE)
_COOKIE_HEADER = re.compile(r"\b((?:Set-)?Cookie:[ \t]*)[^\r\n]+", re.IGNORECASE)
_USERINFO = re.compile(r"(\b[a-z][a-z0-9+.-]*://)[^/\s?#@]+@", re.IGNORECASE)


def redact_text(text: str) -> str:
    if not text:
        return text
    text = _USERINFO.sub(rf"\1{_MASK}@", text)
    text = _QUERY.sub(rf"\1{_MASK}", text)
    text = _COOKIE_HEADER.sub(rf"\1{_MASK}", text)
    text = _ASSIGNMENT.sub(rf"\g<label>{_MASK}", text)
    return _AUTH.sub(rf"\1 {_MASK}", text)


def _redact_value(value: Any, depth: int) -> Any:
    if depth >= 10:
        return _MASK
    if isinstance(value, dict):
        return {
            key: _MASK if _SENSITIVE.fullmatch(str(key)) else _redact_value(item, depth + 1)
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [_redact_value(item, depth + 1) for item in value]
    if value is None or isinstance(value, (int, float, bool)):
        return value
    return redact_text(str(value))


def redact_context(context: dict[str, Any]) -> dict[str, Any]:
    return _redact_value(context, 0)
