"""The default model an account's picker shows must match the one the turn path uses.

An account is often granted a model that is not the deployment's active model.
The option list used to leave every entry unflagged in that case, so the chat
composer fell back to "Select model" while the turn path already pinned the
first granted model — the user had to pick a model the server had chosen
anyway (#2438).
"""

from deeptutor.multi_user import model_access
from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.models import CurrentUser, UserScope

SHARED_PROFILE = "llm-profile-shared"
LOCAL_PROFILE = "llm-profile-local"


def make_user(tmp_path):
    return CurrentUser(
        id="u_alice",
        username="alice",
        role="user",
        scope=UserScope(kind="user", user_id="u_alice", root=tmp_path / "u_alice"),
    )


def _profile(profile_id: str, model_ids: list[str]) -> dict:
    return {
        "id": profile_id,
        "name": profile_id,
        "binding": "openai",
        "models": [
            {"id": model_id, "name": model_id, "model": f"model-{model_id}"}
            for model_id in model_ids
        ],
    }


def _catalog(*, active: tuple[str, str], profiles: list[dict]) -> dict:
    return {
        "services": {
            "llm": {
                "active_profile_id": active[0],
                "active_model_id": active[1],
                "profiles": profiles,
            }
        }
    }


def _plan_rows(*pairs: tuple[str, list[str]]) -> dict:
    """套餐里的模型，按 redacted_model_access 对学生给出的样子：不带服务商和真实模型名。"""
    return {
        "llm": [
            {
                "profile_id": profile_id,
                "model_id": model_id,
                "label": model_id,
                "name": model_id,
                "model": model_id,
                "provider": "",
                "profile_name": profile_id,
                "source": "plan",
                "available": True,
                "supports_vision": False,
            }
            for profile_id, model_ids in pairs
            for model_id in model_ids
        ]
    }


def _run(tmp_path, monkeypatch, catalog, rows):
    # 旧的逐用户授权（load_grant）已被套餐取代；这里只替换「套餐给了哪些模型」这一步，
    # 默认模型的挑选（allowed_llm_options）照常真实执行。
    monkeypatch.setattr(model_access, "admin_catalog", lambda: catalog)
    monkeypatch.setattr(model_access, "redacted_model_access", lambda user_id=None: rows)
    token = set_current_user(make_user(tmp_path))
    try:
        return model_access.allowed_llm_options()
    finally:
        reset_current_user(token)


def test_granted_model_becomes_the_default_when_the_active_one_is_not_granted(
    tmp_path, monkeypatch
):
    """The picker defaults to the model the turn path pins, not to nothing."""
    allowed = _run(
        tmp_path,
        monkeypatch,
        _catalog(
            active=(SHARED_PROFILE, "m-other"),
            profiles=[_profile(SHARED_PROFILE, ["m-other"]), _profile(LOCAL_PROFILE, ["m-one"])],
        ),
        _plan_rows((LOCAL_PROFILE, ["m-one"])),
    )

    assert [(option["model_id"], option["is_active_default"]) for option in allowed["options"]] == [
        ("m-one", True)
    ]
    assert allowed["active"] == {"profile_id": LOCAL_PROFILE, "model_id": "m-one"}


def test_the_active_model_still_wins_when_the_account_holds_it(tmp_path, monkeypatch):
    """A granted active model keeps the default; the fallback must not reorder it."""
    allowed = _run(
        tmp_path,
        monkeypatch,
        _catalog(
            active=(SHARED_PROFILE, "m-second"),
            profiles=[_profile(SHARED_PROFILE, ["m-first", "m-second"])],
        ),
        _plan_rows((SHARED_PROFILE, ["m-first", "m-second"])),
    )

    assert [(option["model_id"], option["is_active_default"]) for option in allowed["options"]] == [
        ("m-first", False),
        ("m-second", True),
    ]
    assert allowed["active"] == {"profile_id": SHARED_PROFILE, "model_id": "m-second"}


def test_an_account_without_usable_models_keeps_no_default(tmp_path, monkeypatch):
    """The fallback only picks among usable options, so the lock still shows nothing."""
    # 套餐里写着的模型在目录里已经不存在：redacted_model_access 会把它丢掉，一行都不剩。
    allowed = _run(
        tmp_path,
        monkeypatch,
        _catalog(
            active=(SHARED_PROFILE, "m-other"),
            profiles=[_profile(SHARED_PROFILE, ["m-other"]), _profile(LOCAL_PROFILE, ["m-gone"])],
        ),
        _plan_rows(),
    )

    assert allowed["options"] == []
    assert allowed["active"] is None


def test_student_options_carry_a_reasoning_control_but_never_a_toggle(tmp_path, monkeypatch):
    """学生的选项里 reasoning_control 一定在，但服务商和真实模型名已被隐去，所以永远没有开关。

    中转站套餐只计量关闭思考的请求，学生本来就不该看到思考开关；键缺省时前端会崩（#2845、#3053），
    所以 reasoning_control 必须在，reasoning_effort 与 supported_reasoning_efforts 不能是 null。
    """
    catalog = _catalog(
        active=(SHARED_PROFILE, "m-ds"),
        profiles=[_profile(SHARED_PROFILE, ["m-ds", "m-chat", "m-codex"])],
    )
    allowed = _run(
        tmp_path,
        monkeypatch,
        catalog,
        _plan_rows((SHARED_PROFILE, ["m-ds", "m-chat", "m-codex"])),
    )
    assert [option["model_id"] for option in allowed["options"]] == ["m-ds", "m-chat", "m-codex"]
    for option in allowed["options"]:
        assert option["reasoning_control"] == {"mode": "none"}
        assert "supported_reasoning_efforts" not in option
        assert "reasoning_effort" not in option
        assert option["provider"] == ""
