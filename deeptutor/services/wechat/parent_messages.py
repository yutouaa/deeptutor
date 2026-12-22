"""家长机器人对家长说的固定句子（只有中文）。

写给家长看：先说清楚能看到什么、看不到什么，每一步都可以退出。孩子问了什么、发了什么照片，
从来不会出现在这里；这里只有次数、天数、时间、做题的对错数和套餐的百分比。
"""

from __future__ import annotations

from deeptutor.services.study_summary import StudySummary

from .messages import date_of, percent_phrase, weekday_of
from .quota import QuotaSummary

#: 每周自动汇报的时间，写在话里给家长看（代码里的时刻在 ``parent_bot.WEEKLY_*``，改一边要改另一边）。
WEEKLY_WHEN = "每周日晚上 8 点"

PRIVACY_LINE = (
    "我只告诉你次数、对错数和时间，看不到、也不会告诉你孩子问了什么，更看不到孩子发的照片。"
)


def intro(student_name: str, *, with_link: bool = False) -> str:
    """家长第一次说话时的自我介绍和确认请求。「同意」之前不给任何学习情况。

    ``with_link``：同意之后还会收到一个网页链接（站点地址填了、这个学生有链接）才写这一行，
    没有的话不许诺。
    """
    link_line = (
        "· 同意之后我再发你一个网页链接，打开能看到同样的数字，不用登录\n" if with_link else ""
    )
    return (
        "你好！这里是学习辅导平台的「家长通知」机器人。\n"
        f"学生账号「{student_name}」想让你连接上来，连接后你可以随时在这里问孩子的学习情况。\n"
        "\n"
        "我能告诉你的：\n"
        "· 这周、最近 7 天孩子用了几天、提了多少个问题\n"
        "· 最近一次提问是什么时候\n"
        "· 最近 7 天独立做对几道练习题、看了几次完整解答\n"
        "· 学习套餐还剩多少、什么时候到期\n"
        f"{link_line}"
        f"{PRIVACY_LINE}\n"
        f"{WEEKLY_WHEN}我会自动发你一份汇报（微信允许发送时才发得出去），回复「关闭周报」可以关掉。\n"
        "我不会保存你发给我的话，只记得怎样认出你的微信。\n"
        "\n"
        "请确认：\n"
        "1. 你是这位学生的家长或监护人；\n"
        "2. 你同意孩子在微信里使用学习机器人（回答由 AI 给出，可能有错）；\n"
        "3. 你同意按上面的方式收到孩子的学习情况。\n"
        "确认请回复「同意」；不是家长或不同意，请回复「取消」。\n"
        "三天内没有回复，这次连接会自动取消。"
    )


REMIND_CONSENT = (
    "还差一步：请回复「同意」，确认你是这位学生的家长并同意上面的说明；不同意请回复「取消」。"
)

AGREED = (
    "已连接。以后你随时发一句话（比如「学习情况」），我就告诉你孩子最近的使用情况。\n"
    f"{WEEKLY_WHEN}我也会自动发一份汇报。发「帮助」可以看到所有说明。"
)

DECLINED = "好的，已取消，不会再有任何消息。你也可以在微信里把这个机器人关掉。"

HELP = (
    "我是学习辅导平台的家长通知机器人。\n"
    "· 发任意一句话（比如「学习情况」）：看孩子最近的使用情况\n"
    "· 发「链接」：再给你一份网页链接，不用登录就能看同样的数字\n"
    f"· 关闭周报 / 开启周报：{WEEKLY_WHEN}的自动汇报\n"
    "· 取消连接：不再接收，并解除和孩子账号的连接\n"
    f"{PRIVACY_LINE}"
)

UNBOUND = "已取消连接，之后不会再收到任何消息。需要的话，让孩子重新添加就可以。你也可以在微信里把这个机器人关掉。"


def link_message(student_name: str, url: str) -> str:
    """同意之后、或家长要「链接」时发的网页链接（口令就在地址里，所以只发给家长本人）。"""
    return (
        f"「{student_name}」的学习情况也可以在网页上看，不用登录：\n"
        f"{url}\n"
        "网页上同样只有次数、天数、对错数和套餐百分比，看不到聊天内容和照片。\n"
        "拿到这个链接的人都能打开，请只自己保存、不要转发。想再要一次，发「链接」就行。"
    )


LINK_UNAVAILABLE = (
    "暂时没有可用的网页链接。需要的话请联系管理员；平时发任意一句话，我照样告诉你学习情况。"
)

WEEKLY_OFF = "好的，不再自动发周报。想看的时候发一句话就行。"
WEEKLY_ON = f"好的，{WEEKLY_WHEN}我会发周报（微信允许发送时）。"

#: 单独一个「取消」在已连接之后有两种意思，问清楚再动。
AMBIGUOUS_CANCEL = "要解除连接请发「取消连接」；只想关掉每周自动汇报，请发「关闭周报」。"

TEXT_ONLY = "我只看文字消息。发「帮助」看看我能做什么。"
STUDENT_GONE = "这个学习账号现在不能使用了，暂时看不到学习情况。有疑问请联系管理员。"
REPORT_FAILED = "暂时查不到学习情况，请稍后再试。"

WEEKLY_HEADER = "【每周汇报】"


def study_lines(study: StudySummary) -> list[str]:
    """做题情况两行：独立做对几题，看了几次完整解答。只说数字，不评价孩子。"""
    if study.answered:
        practice = f"练习题（最近 {study.days} 天）：做了 {study.answered} 题，独立做对 {study.first_try} 题"
    else:
        practice = f"练习题（最近 {study.days} 天）：还没有做"
    if study.full_solutions:
        solutions = f"直接看完整解答（最近 {study.days} 天）：{study.full_solutions} 次"
    else:
        solutions = f"直接看完整解答（最近 {study.days} 天）：没有"
    return [practice, solutions]


def quota_lines(summary: QuotaSummary | None) -> str:
    """套餐一栏，写给家长看（第三人称）：只有百分比和日期，不说点数。"""
    if summary is None:
        return "学习套餐：暂时查不到。"
    if summary.state == "none":
        return "学习套餐：还没有开通。"
    if summary.state == "expired":
        return "学习套餐：已到期。需要续费请联系管理员。"
    if summary.state == "total_exhausted":
        return "学习套餐：额度已经用完。需要续费或加量请联系管理员。"
    if summary.state == "week_exhausted":
        day = weekday_of(summary.reset_at)
        return f"学习套餐：本周额度已用完，{day}恢复。" if day else "学习套餐：本周额度已用完。"
    if summary.state == "held":
        return "学习套餐：有一条回答还在结算。"
    parts = [f"学习套餐：{summary.plan_name}" if summary.plan_name else "学习套餐"]
    detail = percent_phrase(summary)
    if detail:
        parts.append(detail + ("，额度有点紧张。" if summary.state == "tight" else "。"))
    elif summary.state == "tight":
        parts.append("额度有点紧张。")
    else:
        parts.append("额度充足。")
    expiry = date_of(summary.expires_at)
    if expiry:
        parts.append(f"到期：{expiry}。")
    return "\n".join(parts)
