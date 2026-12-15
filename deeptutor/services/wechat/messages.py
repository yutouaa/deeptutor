"""微信机器人对学生说的固定句子（只有中文：这个入口只给中国的学生用）。

模型的回答不在这里；这里是配对、命令、出错和额度提示这些机器自己的话。句子写给学生看：
短、不带内部术语，该找谁就说找管理员（付款和开套餐都在线下处理）。
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .quota import QuotaSummary

#: 微信里的「周几」按北京时间算（学生都在国内；服务器的时区不应该影响学生看到的话）。
LOCAL_TZ = timezone(timedelta(hours=8))
_WEEKDAYS = "一二三四五六日"

#: 一次最多看几张图（和网页一致）。
MAX_IMAGES = 4

AI_NOTICE = "我是 AI，回答可能有错，重要的内容请再核对。"

WELCOME = (
    "配对成功，现在可以直接问我了。\n"
    "题目、问题都行，文字、语音、拍照都可以。\n"
    "发 /帮助 看看我能做什么。\n" + AI_NOTICE
)

HELP = (
    "我是你的学习辅导机器人。\n"
    f"· 直接发题目或问题：文字、语音（我看微信转出来的文字）、图片都可以，一次最多 {MAX_IMAGES} 张图\n"
    "· /新对话：换一个话题，从头开始\n"
    "· /额度：看看套餐还剩多少\n"
    "· /帮助：再看一遍这段说明\n"
    "超过 6 小时没说话，我会自动开始新话题。\n"
    "公式我会写成能直接在微信里看的样子；想看完整排版，请到网页上学习。\n" + AI_NOTICE
)

PAIR_PROMPT = (
    "还差最后一步：请把网页上显示的 4 位数字发给我。数字在网页「我的账号」里的微信卡片上。"
)
PAIR_LOCKED = "输错次数太多，这个连接已经取消了。请回到网页重新连接。"
PAIR_EXPIRED = "这个数字已经过期了。请回到网页重新连接。"

NEW_CHAT = "好的，换个话题。想问什么？"
UNKNOWN_COMMAND = "这个命令我不认识。发 /帮助 看看有哪些。"
ACCOUNT_OFF = "这个账号现在不能使用了。请联系管理员。"
#: 只发了图片没写字时，替学生补的一句话。
DEFAULT_IMAGE_PROMPT = "请看图片里的内容，帮我看看这道题。"

IMAGE_LIMIT_NOTE = f"一次最多看 {MAX_IMAGES} 张图，多出来的我先略过了。"
IMAGE_FAILED = "这张图片没能读出来，请再发一次，或者换一张小一点的。"
INTERRUPTED_NOTE = "（回答中途断了，请再问一次。）"
UNSUPPORTED = "我现在只能看文字、语音和图片。别的内容（文件、视频等）请到网页上发。"
VOICE_EMPTY = "这条语音没听清，请再说一次，或者直接打字。"

FAILED_GENERIC = "这次没有得到回答。请再试一次，如果一直这样，请联系管理员。"
FAILED_RETRY = "这次没有成功，请稍后再试。"
TIMED_OUT = "这个问题想了太久，我先停下来了。请换个问法，或者把问题拆小一点再发。"
#: 这段对话里最近的一轮（比如好几张照片）自己就装不下了：再试一遍还是一样，只能换一段新的。
HISTORY_FULL = "这段对话太长了，我装不下了。发 /新对话 重新开始，再把题目发给我。"
REFUSED = "这个请求我现在处理不了。请换个问法，或者到网页上试试。"

TRUNCATED_NOTE = "……（回答太长，后面的没发出来。完整的内容在网页上这段对话里。）"
OUTBOX_PREFIX = "（刚才没发出去的回答）\n"

#: 套餐拒绝回答时的话，和网页 ``turn-error.ts`` 的中文一致。
_PLAN_REFUSALS = {
    "admission_insufficient": "你的剩余额度不够完成这次提问。请联系管理员续费或加量。",
    "plan_missing": "还没有套餐。请联系管理员开通。",
    "plan_expired": "你的套餐已到期。请联系管理员续费。",
    # 下面两个是微信这边自己在起回合前判断的，网页上对应的是「不给选图片 / 没有模型」
    "no_model": "你的套餐里现在没有可用的模型。请联系管理员。",
    "no_vision": "你的套餐里的模型看不了图片。请把题目用文字打出来再发。",
}
_PLAN_REFUSAL_DEFAULT = "你的学习套餐暂时无法回答。请联系管理员。"


def images_partly_failed(count: int) -> str:
    return f"有 {count} 张图片没能读出来，我先看了其余的。"


def pair_wrong(attempts_left: int) -> str:
    return f"数字不对，还可以再试 {max(attempts_left, 0)} 次。请核对网页上显示的 4 位数字。"


def plan_refusal(code: str, student_ready_text: str = "") -> str:
    """套餐拒绝回答（``plan_error_code``）对应的话。``image_limit`` 这类服务端已经写好学生话的原样给。"""
    if code == "image_limit" and student_ready_text.strip():
        return student_ready_text.strip()
    return _PLAN_REFUSALS.get(code, _PLAN_REFUSAL_DEFAULT)


def weekday_of(iso_time: str | None) -> str:
    """ISO 时间 → 「周几」（北京时间）；解析不了就是空串。"""
    if not iso_time:
        return ""
    try:
        moment = datetime.fromisoformat(iso_time.replace("Z", "+00:00"))
    except ValueError:
        return ""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return f"周{_WEEKDAYS[moment.astimezone(LOCAL_TZ).weekday()]}"


def date_of(iso_time: str | None) -> str:
    """ISO 时间 → 「2026-12-31」（北京时间）；解析不了就是空串。"""
    if not iso_time:
        return ""
    try:
        moment = datetime.fromisoformat(iso_time.replace("Z", "+00:00"))
    except ValueError:
        return ""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(LOCAL_TZ).strftime("%Y-%m-%d")


def percent_phrase(summary: QuotaSummary) -> str:
    parts = []
    if summary.total_percent is not None:
        parts.append(f"整个套餐还剩约 {summary.total_percent}%")
    if summary.week_percent is not None:
        parts.append(f"本周还剩约 {summary.week_percent}%")
    return "，".join(parts)


def quota_text(summary: QuotaSummary | None) -> str:
    """``/额度`` 的回答：只有百分比和日期，不说点数。"""
    if summary is None:
        return "暂时查不到额度，请稍后再试。"
    if summary.state == "none":
        return "还没有套餐。请联系管理员开通。"
    if summary.state == "expired":
        return "你的套餐已到期。请联系管理员续费。"
    if summary.state == "total_exhausted":
        return "你的额度已经用完。请联系管理员续费或加量。"
    if summary.state == "week_exhausted":
        day = weekday_of(summary.reset_at)
        return f"本周额度已用完，{day}恢复。" if day else "本周额度已用完。请联系管理员。"
    if summary.state == "held":
        return "上一条回答还在结算，请稍等一下再问。"
    lines = []
    if summary.plan_name:
        lines.append(f"套餐：{summary.plan_name}")
    detail = percent_phrase(summary)
    if detail:
        lines.append(detail + "。")
    if summary.state == "tight":
        lines.append("额度有点紧张了，合理安排一下。")
    day = weekday_of(summary.reset_at)
    if day:
        lines.append(f"本周额度{day}刷新。")
    expiry = date_of(summary.expires_at)
    if expiry:
        lines.append(f"套餐到期：{expiry}。")
    return "\n".join(lines) or "额度充足。"


def quota_reminder(summary: QuotaSummary | None) -> str:
    """回答之后顺带的额度提醒；额度不紧张（或不知道）就是空串。"""
    if summary is None or summary.state != "tight":
        return ""
    detail = percent_phrase(summary)
    return f"（额度提醒：{detail}。）" if detail else "（额度提醒：额度有点紧张了。）"
