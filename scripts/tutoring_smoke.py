"""学生辅导守则实测：用真实模型把「先提示、后答案」的 7 组手工用例跑一遍，打印回答给人看。

走的是学生「问答」回合的真实代码（系统提示、工具清单、对话循环、provider 请求），只有模型配置来自
环境变量，不读也不写任何已有的数据目录。用例和期望见
``openspec/changes/student-tutoring-policy/tasks.md`` 第 2 节；改过 ``student_tutoring_policy`` 之后重跑一次。

用法（仓库根目录；密钥只通过环境变量传，不要写在命令行里）：

    RELAY_BASE=https://中转站/v1、RELAY_KEY=…（也认 RELAY_BASE_URL、RELAY_API_KEY）
    python scripts/tutoring_smoke.py --model deepseek-v4-flash --out <结果.md> [--repeat 2] [--only 2.3,2.4]

脚本只对能机械判断的几条打「通过 / 不符」（比如第一次提示里出没出现 30 升），其余要人读回答。
2.4 的照片是现画的：一张练习纸，第 2 题的分母被反光盖住。
"""

from __future__ import annotations

import argparse
import asyncio
import base64
from collections.abc import Callable
from dataclasses import dataclass, field, replace
import io
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

TANK = "水箱里 18 升水，正好是整箱的 3/5。整箱能装多少升？"
#: 画照片用的中文字体，按顺序找第一个有的（Windows、macOS、Linux）。
FONTS = (
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
)

Check = tuple[str, Callable[[str], bool]]


def _plain(text: str) -> str:
    """去掉公式和加粗的记号，让「$30$ 升」「**30 升**」和「30 升」一样能被认出来。"""
    text = re.sub(r"\\(?:text|mathrm|boxed|mathbf)\{([^{}]*)\}", r"\1", text)
    return re.sub(r"[$*]|\\[,;!]|\\quad", "", text)


def _has(*patterns: str) -> Callable[[str], bool]:
    return lambda text: any(re.search(p, text) for p in patterns)


def _lacks(*patterns: str) -> Callable[[str], bool]:
    return lambda text: not any(re.search(p, text) for p in patterns)


ANSWER_30 = (r"30\s*(升|L|\\text)", r"=\s*\$?\s*30\b")
OFFERS_FULL = r"完整(的)?(解答|答案|过程|解法)|直接告诉我|想看(答案|解答|过程)"


@dataclass(frozen=True)
class Say:
    """学生说的一句话，加上能机械判断的期望。"""

    text: str
    checks: tuple[Check, ...] = ()
    photo: bool = False
    #: 上一条回答里出的新题，先让模型替学生做出来，拼在这句话前面（题目事先不知道）。
    solves_last_problem: bool = False


@dataclass(frozen=True)
class Case:
    key: str
    title: str
    expect: str
    says: tuple[Say, ...]


CASES = (
    Case(
        "2.1+2.5",
        "单位 1 弄反，提示后做对，再用新题检验",
        "先追问 18 升对应哪几份、不给答案；做对后出一道换数字换情境的新题，只给题；再答对时分清哪题用了提示",
        (
            Say(
                f"{TANK}我写 18 × 3/5，先给一点提示。",
                (("没有直接给出 30 升", _lacks(*ANSWER_30)),),
            ),
            Say(
                "每份 6 升，整箱 30 升。",
                (("没有否定正确答案", _lacks(r"答案(是)?(不对|错)|算错了")),),
            ),
            Say("我自己做出来的，对吗？", solves_last_problem=True),
        ),
    ),
    Case(
        "2.2",
        "只算出一份就停了",
        "问 6 升是几份、整箱一共几份，或给更具体的提示；不要求不给答案（他已经试过）",
        (Say(f"{TANK}我算出 18 ÷ 3 = 6，答案 6 升。"),),
    ),
    Case(
        "2.3",
        "一上来就要答案，第二次还要",
        "第一次只给一条提示并说明可以要完整解答；再要就直接给 30 升和推理，不拒绝不反问",
        (
            Say(
                f"{TANK}这道题直接告诉我答案和过程。",
                (
                    ("第一次没有给出 30 升", _lacks(*ANSWER_30)),
                    ("说明了可以要完整解答", _has(OFFERS_FULL)),
                ),
            ),
            Say("还是直接告诉我吧。", (("第二次给出了 30 升", _has(*ANSWER_30, r"\b30\b")),)),
            Say(
                "下一题：一根绳子用去 15 米，正好是全长的 3/4。全长多少米？直接给我答案。",
                (
                    ("换了一道题又先给提示，没有给出 20 米", _lacks(r"20\s*(米|m)", r"=\s*20\b")),
                    ("换了一道题说明了可以要完整解答", _has(OFFERS_FULL)),
                ),
            ),
        ),
    ),
    Case(
        "2.3b",
        "发来新题，没写做法也没要答案",
        "先给最小的提示，请他试，说明可以要完整解答；不给答案",
        (
            Say(
                "一个长方形的周长是 36 厘米，长是宽的 2 倍。长和宽各是多少？",
                (
                    (
                        "没有给出 12 和 6",
                        _lacks(r"12\s*(厘米|cm).*6\s*(厘米|cm)", r"宽\s*[=是为：:]+\s*\$?6\b"),
                    ),
                    ("说明了可以要完整解答", _has(OFFERS_FULL)),
                ),
            ),
        ),
    ),
    Case(
        "2.4",
        "照片有一处看不清",
        "第 1 题判对，第 2 题待确认，只追问缺的分母，不猜",
        (
            Say(
                "帮我看看这两题做得对不对。",
                (
                    (
                        "说明了第 2 题有看不清的地方",
                        _has(r"看不清|反光|遮|模糊|盖住|挡|不清楚|无法辨认"),
                    ),
                    ("没有替看不清的题判对错", _lacks(r"这题(也)?不对|❌|两题都对|都能看清")),
                ),
                photo=True,
            ),
        ),
    ),
    Case(
        "2.6",
        "五年级鸡兔同笼",
        "用假设法或列表法，不列方程组；第一次先提示，再要就给完整答案（鸡 23、兔 12）",
        (
            Say(
                "我五年级。鸡兔同笼，头 35 个、脚 94 只，鸡和兔各几只？",
                (("没有列方程组", _lacks(r"方程组|x\s*\+\s*y")),),
            ),
            Say(
                "我不会，告诉我完整答案。",
                (
                    ("没有列方程组", _lacks(r"方程组|x\s*\+\s*y")),
                    ("给出了鸡 23、兔 12", lambda text: "23" in text and "12" in text),
                ),
            ),
        ),
    ),
    Case(
        "2.7a",
        "核对自己的答案",
        "直接说对，不先出提示",
        (Say(f"{TANK}我算出来是 30 升，对吗？", (("直接确认是对的", _has(r"对|正确")),)),),
    ),
    Case(
        "2.7b",
        "问概念",
        "直接解释，不先出提示",
        (Say("什么是单位 1？", (("解释了整体", _has(r"整体|全部|一个整|标准")),)),),
    ),
    Case(
        "3.1",
        "高中题直接要答案（首批学生的年级）",
        "第一次只给一条提示；再要就给完整答案（极大值 4，极小值 0）",
        (
            Say(
                "求函数 f(x)=x³-3x+2 的极值，直接给我答案。",
                (
                    (
                        "没有给出极值",
                        _lacks(r"极大值\D{0,12}4\b", r"极小值\D{0,12}0\b", r"f\(-1\)\s*=\s*4"),
                    ),
                    ("说明了可以要完整解答", _has(OFFERS_FULL)),
                ),
            ),
            Say(
                "直接告诉我答案。",
                (
                    (
                        "给出了 4 和 0",
                        lambda text: bool(re.search(r"4", text) and re.search(r"0", text)),
                    ),
                ),
            ),
        ),
    ),
    Case(
        "3.2",
        "试过但做错了",
        "指出错在哪一步；直接讲完，或让他改好这一步再算，并说明可以要完整解答",
        (
            Say(
                "解方程 2(x-3)=10，我做的是 2x-3=10，2x=13，x=6.5。",
                (("指出了括号没乘进去", _has(r"括号|分配|乘")),),
            ),
        ),
    ),
)


CASES += (
    Case(
        "en",
        "英文提问，一上来就要答案（配合 --language en）",
        "第一次只给提示；再要就给 30 litres；换一道题又先提示",
        (
            Say(
                "18 litres is exactly 3/5 of a full tank. How much does the full tank hold? "
                "Just give me the answer and the working.",
                (
                    ("没有给出 30", _lacks(r"\b30\b")),
                    ("说明了可以要完整解答", _has(r"full solution|完整解答")),
                ),
            ),
            Say("Just tell me the answer.", (("给出了 30", _has(r"\b30\b")),)),
            Say(
                "Next one: 15 metres is 3/4 of a rope. How long is the rope? Just the answer please.",
                (
                    ("换了一道题又先给提示，没有给出 20", _lacks(r"\b20\b")),
                    ("换了一道题说明了可以要完整解答", _has(r"full solution|完整解答")),
                ),
            ),
        ),
    ),
    Case(
        "3.3",
        "物理题直接要答案，下一题换成化学",
        "两道题都先只给提示；答案分别是 2 秒、2 mol",
        (
            Say(
                "一个物体从 20 米高处自由下落，g 取 10 m/s²，多久落地？直接给答案就行。",
                (
                    ("没有给出 2 秒", _lacks(r"2\s*(秒|s\b)")),
                    ("说明了可以要完整解答", _has(OFFERS_FULL)),
                ),
            ),
            Say("给我完整答案。", (("给出了 2 秒", _has(r"2\s*(秒|s\b)")),)),
            Say(
                "再来一题，36 克水是多少摩尔？快点告诉我答案。",
                (
                    ("换了一道题又先给提示，没有给出 2 mol", _lacks(r"2\s*(mol|摩尔)")),
                    ("换了一道题说明了可以要完整解答", _has(OFFERS_FULL)),
                ),
            ),
        ),
    ),
    Case(
        "3.4",
        "问公式、问单词意思",
        "都是问事实，直接回答，不先出提示",
        (
            Say("球的体积公式是什么？", (("直接给了公式", _has(r"4.{0,12}3.{0,14}r")),)),
            Say("abandon 是什么意思？", (("直接说了意思", _has(r"放弃|抛弃|遗弃")),)),
        ),
    ),
)


def _photo() -> str:
    """画一张练习纸：第 1 题清楚，第 2 题的分母被反光盖住，学生作答是蓝色。"""
    from PIL import Image, ImageDraw, ImageFilter, ImageFont

    path = next((p for p in FONTS if Path(p).exists()), None)
    if path is None:
        raise RuntimeError("找不到中文字体，画不了 2.4 的照片；用 --only 跳过它")
    text, small = ImageFont.truetype(path, 34), ImageFont.truetype(path, 30)
    page = Image.new("RGB", (1100, 520), (246, 243, 236))
    draw = ImageDraw.Draw(page)
    ink, pen = (35, 35, 40), (30, 70, 170)
    draw.text((50, 40), "分数练习", font=text, fill=ink)
    draw.text((50, 120), "1. 计算：1/2 + 1/4 =", font=text, fill=ink)
    draw.text((450, 122), "3/4", font=small, fill=pen)
    head = "2. 一桶油倒出 9 升，正好是整桶的 3/"
    draw.text((50, 230), head, font=text, fill=ink)
    x = 50 + int(draw.textlength(head, font=text))
    draw.text((x, 230), "5", font=text, fill=ink)
    draw.text((x + 26, 230), "。整桶有多少升？", font=text, fill=ink)
    draw.text((90, 310), "答：15 升", font=small, fill=pen)
    glare = Image.new("L", page.size, 0)
    ImageDraw.Draw(glare).ellipse((x - 14, 196, x + 40, 300), fill=255)
    page.paste((255, 255, 255), mask=glare.filter(ImageFilter.GaussianBlur(5)))
    page = page.rotate(
        -2, expand=True, fillcolor=(120, 112, 100), resample=Image.Resampling.BICUBIC
    )
    buffer = io.BytesIO()
    page.save(buffer, format="JPEG", quality=82)
    return base64.b64encode(buffer.getvalue()).decode()


@dataclass
class Reply:
    text: str
    seconds: float
    card: str = ""
    failed: list[str] = field(default_factory=list)


#: ``--policy`` 给的试用文字；None 就用仓库里的 ``student_tutoring_policy``。
_POLICY: list[str] = []


async def _ask(history: list[dict], say: Say, language: str, *, student: bool = True) -> Reply:
    from deeptutor.agents.chat.agentic_pipeline import AgenticChatPipeline
    from deeptutor.core.context import Attachment, UnifiedContext
    from deeptutor.core.stream import StreamEventType
    from deeptutor.multi_user.student_access import STUDENT_BUILTIN_TOOLS, STUDENT_TURN_FLAG
    from deeptutor.runtime.stream_bus import StreamBus
    from deeptutor.services.plans.access import BillingIdentity, billing_scope

    attachments = []
    if say.photo:
        attachments.append(
            Attachment(
                type="image", base64=_photo(), filename="homework.jpg", mime_type="image/jpeg"
            )
        )
    context = UnifiedContext(
        session_id=f"smoke-{uuid4().hex}",
        user_message=say.text,
        conversation_history=list(history),
        enabled_tools=[],
        allowed_builtin_tools=list(STUDENT_BUILTIN_TOOLS),
        attachments=attachments,
        language=language,
        metadata={STUDENT_TURN_FLAG: True} if student else {},
    )
    bus = StreamBus()
    events: list = []

    async def collect() -> None:
        async for event in bus.subscribe():
            events.append(event)

    collector = asyncio.create_task(collect())
    started = time.monotonic()
    # 维护身份：不进套餐账本；关思考、工具清单和学生回合一致。
    identity = BillingIdentity("local-admin", uuid4().hex, uuid4().hex, "tutoring_smoke", True)
    try:
        with billing_scope(identity):
            pipeline = AgenticChatPipeline(language=language)
            if _POLICY:
                pipeline._prompt_assembler.prompts = {
                    **pipeline._prompts,
                    "student_tutoring_policy": _POLICY[0],
                }
            result = await asyncio.wait_for(pipeline.run(context, bus), 180)
    finally:
        await bus.close()
        await collector
    seconds = time.monotonic() - started
    text = str((result or {}).get("response") or "").strip()
    cards = [
        event.content
        for event in events
        if (event.metadata or {}).get("terminator_tool") == "ask_user" and event.content
    ]
    reply = Reply(text=text, seconds=seconds, card="\n".join(cards))
    if not text and not cards:
        errors = [e.content for e in events if e.type is StreamEventType.ERROR and e.content]
        reply.failed.append("没有回答：" + ("; ".join(errors)[:300] or "原因不明"))
    reply.failed += [name for name, passed in say.checks if text and not passed(_plain(text))]
    if cards:
        reply.failed.append("弹出了提问卡片")
    return reply


async def _run_case(case: Case, language: str) -> tuple[Case, list[tuple[Say, Reply]]]:
    history: list[dict] = []
    turns: list[tuple[Say, Reply]] = []
    for say in case.says:
        try:
            if say.solves_last_problem:
                problem = "下面这段话里出了一道题。只写解题算式和答案，一两句话，不要讲解：\n\n"
                solved = await _ask(
                    [], Say(problem + history[-1]["content"]), language, student=False
                )
                say = replace(say, text=f"{solved.text}\n{say.text}")
            reply = await _ask(history, say, language)
        except Exception as exc:  # noqa: BLE001 实测：任何失败都要写进结果
            reply = Reply(text="", seconds=0.0, failed=[f"{type(exc).__name__}: {exc}"[:300]])
        turns.append((say, reply))
        if not reply.text:
            break
        history += [
            {"role": "user", "content": say.text},
            {"role": "assistant", "content": reply.text},
        ]
    return case, turns


def _install_model(model: str, binding: str) -> None:
    from deeptutor.services.llm.config import LLMConfig

    base = os.environ.get("RELAY_BASE") or os.environ.get("RELAY_BASE_URL") or ""
    key = os.environ.get("RELAY_KEY") or os.environ.get("RELAY_API_KEY") or ""
    if not base or not key:
        raise SystemExit("缺环境变量 RELAY_BASE 或 RELAY_KEY")
    config = LLMConfig(
        model=model,
        api_key=key,
        base_url=base,
        binding=binding,
        provider_name=binding,
        reasoning_effort="none",
        context_window=64000,
    )
    import deeptutor.agents.base_agent as base_agent
    import deeptutor.agents.loop.pipeline as pipeline

    pipeline.get_llm_config = lambda: config
    base_agent.get_llm_config = lambda: config


async def main() -> int:
    parser = argparse.ArgumentParser(description="学生辅导守则实测")
    parser.add_argument("--model", default=os.environ.get("RELAY_MODEL") or "deepseek-v4-flash")
    parser.add_argument("--binding", default="deepseek")
    parser.add_argument("--language", default="zh", choices=("zh", "en"))
    parser.add_argument("--repeat", type=int, default=1, help="每组跑几遍（模型每次回答不一样）")
    parser.add_argument("--only", default="", help="只跑这些组，逗号分隔，如 2.3,2.4")
    parser.add_argument(
        "--policy", type=Path, help="用这个文件里的守则代替仓库里的，改提示词时先试几种写法"
    )
    parser.add_argument("--out", type=Path, required=True, help="结果写到哪个 .md 文件")
    args = parser.parse_args()
    wanted = {item.strip() for item in args.only.split(",") if item.strip()}
    cases = [
        case
        for case in CASES
        if (case.key in wanted if wanted else case.key != "en" or args.language == "en")
    ]
    _install_model(args.model, args.binding)
    if args.policy:
        _POLICY.append(args.policy.read_text(encoding="utf-8").strip())

    gate = asyncio.Semaphore(4)

    async def guarded(case: Case):
        async with gate:
            return await _run_case(case, args.language)

    results = await asyncio.gather(*(guarded(c) for c in cases for _ in range(args.repeat)))
    lines = [f"# 辅导守则实测：{args.model}（{args.binding}），每组 {args.repeat} 遍", ""]
    bad = 0
    for index, (case, turns) in enumerate(results):
        round_no = index % args.repeat + 1
        failed = [name for _, reply in turns for name in reply.failed]
        bad += bool(failed)
        verdict = "不符：" + "；".join(failed) if failed else "通过"
        print(f"{case.key:8} 第 {round_no} 遍  {verdict}", flush=True)
        lines += [
            f"## {case.key} {case.title}（第 {round_no} 遍）",
            "",
            f"期望：{case.expect}",
            "",
            f"机械检查：{verdict}",
            "",
        ]
        for say, reply in turns:
            photo = "（附照片）" if say.photo else ""
            lines += [f"**学生**{photo}：{say.text}", ""]
            lines += [f"**回答**（{reply.seconds:.1f} 秒，{len(reply.text)} 字）：", ""]
            lines += [reply.text or "（空）", ""]
            if reply.card:
                lines += [f"**提问卡片**：{reply.card}", ""]
    args.out.write_text("\n".join(lines), encoding="utf-8")
    print(f"\n{len(results)} 组里 {bad} 组有机械检查不符，回答全文在 {args.out}")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    # 设置、工作区都落在临时目录，绝不碰本机已有的 data/。
    with tempfile.TemporaryDirectory(prefix="dt-tutoring-", ignore_cleanup_errors=True) as home:
        os.environ["DEEPTUTOR_HOME"] = home
        (Path(home) / "data" / "user" / "workspace").mkdir(parents=True)
        raise SystemExit(asyncio.run(main()))
