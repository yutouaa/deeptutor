"""Small data models for DeepTutor's optional multi-user layer."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from deeptutor.runtime.home import resolve_once

Role = Literal["admin", "user"]
AccountPreset = Literal["standard", "learner", "custom", "student"]
ScopeKind = Literal["admin", "user"]

#: Every valid account preset. ``student`` is the invite-only paid-beta account:
#: an allowlist shell plus a server-enforced grant (see ``student_access``).
VALID_PRESETS: frozenset[str] = frozenset({"standard", "learner", "custom", "student"})

#: The single source of truth for valid role values. Every role-bearing
#: store/validator must accept exactly this set; authorization itself stays
#: least-privilege — only "admin" elevates.
VALID_ROLES: frozenset[str] = frozenset({"admin", "user"})


def normalize_role(value: str, default: str = "user") -> str:
    """Normalize public account roles to the two supported values.

    Historical labels (``teacher``, ``student`` and other legacy values) are
    deliberately treated as ordinary users. Only an explicit ``admin`` value
    retains elevated access; corrupted input never gains privileges.
    """
    if value == "admin":
        return "admin"
    return "user"


@dataclass(frozen=True, slots=True)
class UserRecord:
    id: str
    username: str
    role: Role = "user"
    created_at: str = ""
    disabled: bool = False
    # Avatar marker: "" (deterministic fallback), "icon:<name>:<color>" for a
    # picked icon, or "img:<version>" when the user uploaded an image (the
    # version is bumped on every upload so clients can cache-bust).
    avatar: str = ""

    # Account presets describe how a normal ``user`` is configured. They are
    # deliberately not a third identity role: admins remain admins and every
    # preset remains an ordinary account.
    preset: AccountPreset = "standard"

    def public_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "username": self.username,
            "role": self.role,
            "created_at": self.created_at,
            "disabled": self.disabled,
            "avatar": self.avatar,
            "preset": self.preset,
        }


@dataclass(frozen=True, slots=True)
class UserScope:
    kind: ScopeKind
    user_id: str
    root: Path

    @property
    def cache_key(self) -> str:
        return f"{self.kind}:{self.user_id}:{resolve_once(self.root)}"


@dataclass(frozen=True, slots=True)
class CurrentUser:
    id: str
    username: str
    role: Role
    scope: UserScope

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    def public_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "username": self.username,
            "role": self.role,
            "is_admin": self.is_admin,
        }


@dataclass(frozen=True, slots=True)
class KnowledgeResource:
    id: str
    name: str
    base_dir: Path
    source: Literal["admin", "user"]
    assigned: bool = False
    read_only: bool = False
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def physical_name(self) -> str:
        return self.name


LOCAL_ADMIN_ID = "local-admin"
LOCAL_ADMIN_USERNAME = "local"
