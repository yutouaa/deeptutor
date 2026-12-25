"""Opt-in request screening with fastapi-guard.

Disabled by default. When ``system.json`` -> ``security_guard.enabled`` is false
(or ``DEEPTUTOR_GUARD_ENABLED`` is unset), nothing here imports ``guard`` and the
middleware stack is unchanged. See ``docs-for-dev/SECURITY_GUARD.md``.

The guard runs inside the application, in front of the routers. It screens HTTP
requests by client address (rate limit, IP allow/deny lists, ban list) and scans
the URL path, query string and headers for attack patterns. It does not read
request bodies (prompts, documents and chat are free text), does not touch
WebSocket handshakes, and does not use Redis, CORS or security headers.
"""

from __future__ import annotations

import logging
import os
from typing import Any
from urllib.parse import urlsplit

from fastapi import FastAPI

from deeptutor.services.config import load_auth_settings, load_system_settings
from deeptutor.services.config.origins import normalize_origins

logger = logging.getLogger(__name__)
SECURE_API_ENV = "DEEPTUTOR_REQUIRE_SECURE_API"

INSTALL_HINT = (
    "security_guard is enabled but the 'fastapi-guard' package is not installed. "
    "Install it with `pip install 'deeptutor[guard]'` (Docker: set "
    "DEEPTUTOR_EXTRAS=guard), or disable it with security_guard.enabled=false in "
    "system.json / DEEPTUTOR_GUARD_ENABLED=false."
)


def load_guard_settings() -> dict[str, Any]:
    """Effective ``security_guard`` settings (file plus deployment overrides)."""
    return dict(load_system_settings()["security_guard"])


def secure_api_required() -> bool:
    """Deployment assertion, independent of the settings documents it checks."""
    value = os.environ.get(SECURE_API_ENV, "false").strip().lower()
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise RuntimeError(f"{SECURE_API_ENV} must be true or false")


def _https_origin(origin: str) -> bool:
    try:
        parsed = urlsplit(origin)
        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and parsed.username is None
            and "*" not in origin
            and parsed.port != 0
        )
    except ValueError:
        return False


def validate_secure_api(
    system: dict[str, Any], auth: dict[str, Any], guard: dict[str, Any]
) -> list[str]:
    """Return the validated CORS origins, keeping configured values out of errors."""
    origins = normalize_origins([system["cors_origin"], system["cors_origins"]])
    requirements = {
        "auth.enabled=true": auth["enabled"],
        "auth.cookie_secure=true": auth["cookie_secure"],
        "disable_ssl_verify=false": not system["disable_ssl_verify"],
        "ssrf_protection_enabled=true": system["ssrf_protection_enabled"],
        "explicit HTTPS CORS origins only": all(map(_https_origin, origins)),
        "security_guard.enabled=true": guard["enabled"],
        "security_guard.exempt_ips=[]": not guard["exempt_ips"],
        "security_guard.whitelist=[]": not guard["whitelist"],
    }
    missing = [label for label, satisfied in requirements.items() if not satisfied]
    if missing:
        raise RuntimeError(f"{SECURE_API_ENV} requires: " + ", ".join(missing))
    return origins


def build_security_config(settings: dict[str, Any]) -> Any:
    """Translate DeepTutor settings into a ``guard.SecurityConfig``."""
    try:
        from guard import SecurityConfig
    except ImportError as exc:
        raise RuntimeError(INSTALL_HINT) from exc
    from guard_core.handlers.suspatterns_handler import ALL_DETECTION_CATEGORIES

    return SecurityConfig(
        rate_limit=settings["rate_limit"],
        rate_limit_window=settings["rate_limit_window"],
        trusted_proxies=tuple(settings["trusted_proxies"]),
        exempt_ips=tuple(settings["exempt_ips"]),
        whitelist=tuple(settings["whitelist"]) or None,
        blacklist=tuple(settings["blacklist"]),
        # Process-local state: each uvicorn worker keeps its own counters.
        enable_redis=False,
        # DeepTutor sets CORS itself (CORSMiddleware) and owns its response headers.
        enable_cors=False,
        security_headers={"enabled": False},
        # Prompts, documents and chat messages are free text, not attack input.
        detection_scan_body=False,
        # Browsers send the page URL as Referer; guard-core 4.4.0 flags localhost and
        # LAN addresses in it as ssrf (400), so that category stays off.
        enabled_detection_categories=ALL_DETECTION_CATEGORIES - {"ssrf"},
        enable_agent=False,
    )


def install_security_guard(app: FastAPI, settings: dict[str, Any] | None = None) -> bool:
    """Add the guard middleware to ``app`` when enabled; return whether it was added.

    Call this before ``CORSMiddleware`` is added: Starlette puts the last-added
    middleware outermost, so CORS stays outside the guard and 429/403 responses
    still carry CORS headers.
    """
    app.state.require_secure_api = secure_api_required()
    if app.state.require_secure_api:
        system = load_system_settings()
        if settings is None:
            settings = system["security_guard"]
        app.state.secure_cors_origins = validate_secure_api(system, load_auth_settings(), settings)
    elif settings is None:
        settings = load_guard_settings()
    if not settings["enabled"]:
        return False

    config = build_security_config(settings)
    from guard import PureASGISecurityMiddleware

    app.add_middleware(PureASGISecurityMiddleware, config=config)
    logger.info(
        "Security guard enabled: rate_limit=%s/%ss trusted_proxies=%d exempt_ips=%d whitelist=%d blacklist=%d",
        settings["rate_limit"],
        settings["rate_limit_window"],
        len(settings["trusted_proxies"]),
        len(settings["exempt_ips"]),
        len(settings["whitelist"]),
        len(settings["blacklist"]),
    )
    return True
