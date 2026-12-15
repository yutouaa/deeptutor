"""把模型的回答整理成适合微信聊天窗口的文字，并切成一段一段。

微信不渲染 Markdown 和 LaTeX，原样发过去学生会看到满屏的 ``**``、``$\\frac{a}{b}$``。
这里做的是尽力而为的整理：去掉标记、把常见公式换成 Unicode 写法，宁可留下原文，
也不丢内容；任何输入都不抛异常。
"""

from __future__ import annotations

import re

#: 单条微信消息的字数上限（dsh-im 的实测值，留出余量）。
MAX_SEGMENT_CHARS = 1800

_SUPERSCRIPT = str.maketrans("0123456789+-=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ")
_SUBSCRIPT = str.maketrans("0123456789+-=()aeoxhklmnpst", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜ")

_SYMBOLS: dict[str, str] = {
    "times": "×",
    "cdot": "·",
    "div": "÷",
    "pm": "±",
    "mp": "∓",
    "ast": "*",
    "star": "★",
    "le": "≤",
    "leq": "≤",
    "leqslant": "≤",
    "ge": "≥",
    "geq": "≥",
    "geqslant": "≥",
    "ne": "≠",
    "neq": "≠",
    "approx": "≈",
    "equiv": "≡",
    "sim": "~",
    "simeq": "≃",
    "cong": "≅",
    "propto": "∝",
    "ll": "≪",
    "gg": "≫",
    "lt": "<",
    "gt": ">",
    "infty": "∞",
    "to": "→",
    "rightarrow": "→",
    "leftarrow": "←",
    "longrightarrow": "→",
    "Rightarrow": "⇒",
    "implies": "⇒",
    "Leftarrow": "⇐",
    "Leftrightarrow": "⇔",
    "iff": "⇔",
    "leftrightarrow": "↔",
    "mapsto": "↦",
    "uparrow": "↑",
    "downarrow": "↓",
    "in": "∈",
    "notin": "∉",
    "ni": "∋",
    "subset": "⊂",
    "subseteq": "⊆",
    "supset": "⊃",
    "supseteq": "⊇",
    "cup": "∪",
    "cap": "∩",
    "setminus": "∖",
    "emptyset": "∅",
    "varnothing": "∅",
    "forall": "∀",
    "exists": "∃",
    "neg": "¬",
    "land": "∧",
    "lor": "∨",
    "because": "∵",
    "therefore": "∴",
    "angle": "∠",
    "triangle": "△",
    "perp": "⊥",
    "parallel": "∥",
    "circ": "°",
    "degree": "°",
    "prime": "′",
    "sum": "Σ",
    "prod": "Π",
    "int": "∫",
    "iint": "∬",
    "oint": "∮",
    "partial": "∂",
    "nabla": "∇",
    "ldots": "…",
    "cdots": "…",
    "dots": "…",
    "vdots": "⋮",
    "ddots": "⋱",
    "ell": "ℓ",
    "hbar": "ħ",
    "lfloor": "⌊",
    "rfloor": "⌋",
    "lceil": "⌈",
    "rceil": "⌉",
    "langle": "⟨",
    "rangle": "⟩",
    "mid": "|",
    "vert": "|",
    "Vert": "‖",
    "lbrace": "{",
    "rbrace": "}",
    "alpha": "α",
    "beta": "β",
    "gamma": "γ",
    "delta": "δ",
    "epsilon": "ε",
    "varepsilon": "ε",
    "zeta": "ζ",
    "eta": "η",
    "theta": "θ",
    "vartheta": "ϑ",
    "iota": "ι",
    "kappa": "κ",
    "lambda": "λ",
    "mu": "μ",
    "nu": "ν",
    "xi": "ξ",
    "pi": "π",
    "rho": "ρ",
    "sigma": "σ",
    "tau": "τ",
    "upsilon": "υ",
    "phi": "φ",
    "varphi": "φ",
    "chi": "χ",
    "psi": "ψ",
    "omega": "ω",
    "Gamma": "Γ",
    "Delta": "Δ",
    "Theta": "Θ",
    "Lambda": "Λ",
    "Xi": "Ξ",
    "Pi": "Π",
    "Sigma": "Σ",
    "Phi": "Φ",
    "Psi": "Ψ",
    "Omega": "Ω",
}
_BLACKBOARD = {"R": "ℝ", "N": "ℕ", "Z": "ℤ", "Q": "ℚ", "C": "ℂ"}
#: 原样保留名字、只去掉反斜杠的函数名。
_FUNCTIONS = frozenset(
    "sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln lg exp lim "
    "limsup liminf max min sup inf det gcd lcm deg dim ker arg mod Pr".split()
)
#: 只留下花括号里内容的命令（字体、强调之类）。
_PASSTHROUGH = frozenset(
    "text textrm textbf textit mathrm mathbf mathit mathcal mathscr mathsf "
    "mathtt boldsymbol bm operatorname overline underline widetilde tilde "
    "overbrace underbrace ensuremath mbox hbox".split()
)
#: 直接丢弃的排版命令。
_DROPPED = frozenset(
    "left right big Big bigg Bigg displaystyle textstyle scriptstyle limits nolimits "
    "nonumber notag".split()
)
_SPACES = frozenset({"quad", "qquad", ",", ";", ":", " ", "enspace", "space"})
_ESCAPED_LITERALS = {
    "{": "{",
    "}": "}",
    "%": "%",
    "$": "$",
    "&": "&",
    "#": "#",
    "_": "_",
    "|": "‖",
}
_SQRT_ROOTS = {"3": "∛", "4": "∜"}


# ---------------------------------------------------------------------------
# LaTeX → Unicode
# ---------------------------------------------------------------------------


def _read_arg(s: str, i: int) -> tuple[str, int]:
    """读一个命令参数：花括号里的内容，或紧跟着的一个字符/一个命令。"""
    n = len(s)
    while i < n and s[i] == " ":
        i += 1
    if i >= n:
        return "", i
    if s[i] == "{":
        depth = 0
        for j in range(i, n):
            if s[j] == "{":
                depth += 1
            elif s[j] == "}":
                depth -= 1
                if depth == 0:
                    return s[i + 1 : j], j + 1
        return s[i + 1 :], n  # 括号没配平，把剩下的全当参数
    if s[i] == "\\":
        j = i + 1
        if j < n and s[j].isalpha():
            while j < n and s[j].isalpha():
                j += 1
        else:
            j = min(j + 1, n)
        return s[i:j], j
    return s[i], i + 1


def _paren(text: str) -> str:
    """分式、根号里的一项：一个数、一个字母或 dx 这样的微分符号不加括号，其余都加。"""
    return text if re.fullmatch(r"\d+(?:\.\d+)?|\w|[d∂][A-Za-z]", text) else f"({text})"


def _script(kind: str, arg: str) -> str:
    text = _convert(arg)
    if text in {"°", "′", "″"}:
        return text
    table = _SUPERSCRIPT if kind == "^" else _SUBSCRIPT
    if text and all(ord(c) in table for c in text):
        return text.translate(table)
    if len(text) == 1:
        return f"{kind}{text}"
    return f"{kind}({text})"


def _convert(s: str) -> str:
    out: list[str] = []
    i, n = 0, len(s)
    while i < n:
        ch = s[i]
        if ch == "\\":
            i = _command(s, i, out)
        elif ch in "^_":
            arg, i = _read_arg(s, i + 1)
            out.append(_script(ch, arg))
        elif ch in "{}":
            i += 1
        elif ch == "&":
            out.append("  ")
            i += 1
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def _command(s: str, i: int, out: list[str]) -> int:
    """处理 ``s[i]`` 处的反斜杠命令，往 ``out`` 里写结果，返回下一个位置。"""
    n = len(s)
    j = i + 1
    if j >= n:
        return n
    if s[j].isalpha():
        k = j
        while k < n and s[k].isalpha():
            k += 1
        name, i = s[j:k], k
    else:
        name, i = s[j], j + 1

    if name == "\\" or name == "newline":
        out.append("\n")
    elif name in _SPACES:
        out.append(" ")
    elif name == "!":
        pass
    elif name in _ESCAPED_LITERALS:
        out.append(_ESCAPED_LITERALS[name])
    elif name in {"frac", "dfrac", "tfrac"}:
        top, i = _read_arg(s, i)
        bottom, i = _read_arg(s, i)
        out.append(f"{_paren(_convert(top))}/{_paren(_convert(bottom))}")
    elif name == "sqrt":
        index = ""
        if i < n and s[i] == "[":
            close = s.find("]", i)
            if close != -1:
                index, i = s[i + 1 : close], close + 1
        body, i = _read_arg(s, i)
        inner = _paren(_convert(body))
        if not index:
            out.append(f"√{inner}")
        elif index in _SQRT_ROOTS:
            out.append(f"{_SQRT_ROOTS[index]}{inner}")
        else:
            out.append(f"{_convert(index).translate(_SUPERSCRIPT)}√{inner}")
    elif name in {"vec", "overrightarrow"}:
        body, i = _read_arg(s, i)
        out.append(f"{_convert(body)}→")
    elif name in {"hat", "widehat"}:
        body, i = _read_arg(s, i)
        out.append(f"{_convert(body)}̂")
    elif name == "bar":
        body, i = _read_arg(s, i)
        out.append(f"{_convert(body)}̄")
    elif name == "boxed":
        body, i = _read_arg(s, i)
        out.append(f"【{_convert(body)}】")
    elif name == "mathbb":
        body, i = _read_arg(s, i)
        out.append(_BLACKBOARD.get(body.strip(), _convert(body)))
    elif name in _PASSTHROUGH:
        body, i = _read_arg(s, i)
        out.append(_convert(body))
    elif name in {"begin", "end"}:
        env, i = _read_arg(s, i)
        if name == "begin" and env.startswith(("array", "tabular")):
            _, i = _read_arg(s, i)  # 列格式，如 {c|c}
    elif name in _DROPPED:
        if name in {"left", "right"} and i < n and s[i] == ".":
            i += 1  # \left. / \right. 是看不见的定界符
    elif name in _SYMBOLS:
        out.append(_SYMBOLS[name])
    elif name in _FUNCTIONS:
        out.append(name)
        if i < n and (s[i].isalnum() or s[i] == "\\"):
            out.append(" ")
    else:
        out.append(name)  # 不认识的命令：留下名字，信息不丢
    return i


def simplify_latex(expr: str) -> str:
    """把一段 LaTeX 公式换成聊天里读得懂的写法。"""
    try:
        text = _convert(expr)
    except Exception:  # 整理失败不能让回答发不出去
        return expr
    text = re.sub(r"[ \t]{3,}", "  ", text)
    text = re.sub(r"[ \t]+\n", "\n", text)
    return re.sub(r"\n[ \t]+", "\n", text).strip()


# ---------------------------------------------------------------------------
# Markdown → 纯文字
# ---------------------------------------------------------------------------

_FENCE = re.compile(r"(```[^\n]*\n.*?(?:```|\Z))", re.DOTALL)
_DISPLAY_MATH = re.compile(r"\$\$(.+?)\$\$|\\\[(.+?)\\\]", re.DOTALL)
_INLINE_MATH = re.compile(r"\\\((.+?)\\\)|(?<![\\$])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![\d$])")
_IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
_LINK = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)[^)]*\)")
_HEADING = re.compile(r"^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$", re.MULTILINE)
_BOLD = re.compile(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1", re.DOTALL)
# 两侧是英文字母或数字时不当强调（2*3*4 是乘法）；紧挨汉字是可以的。
_ITALIC = re.compile(r"(?<![A-Za-z0-9*])\*(?![\s*])([^*\n]+?)(?<![\s*])\*(?![A-Za-z0-9*])")
_STRIKE = re.compile(r"~~(.+?)~~", re.DOTALL)
_INLINE_CODE = re.compile(r"`([^`\n]+)`")
_QUOTE = re.compile(r"^[ \t]{0,3}>[ \t]?", re.MULTILINE)
_RULE = re.compile(r"^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$", re.MULTILINE)
_BULLET = re.compile(r"^([ \t]*)[-*+][ \t]+", re.MULTILINE)
_TABLE_SEPARATOR = re.compile(
    r"^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$"
)
# 网页把单独一行的 [[answer:q1]] 换成答题卡；微信里没有答题卡，留着只是一行莫名其妙的字。
# 题目本身就写在标记上面的文字里，学生直接回一条消息就是回答。
_ANSWER_MARKER_LINE = re.compile(
    r"^[ \t]*\[\[answer:[A-Za-z0-9_-]+\]\][ \t]*(?:\n|\Z)", re.MULTILINE
)
_ANSWER_MARKER = re.compile(r"[ \t]*\[\[answer:[A-Za-z0-9_-]+\]\]")
_BR = re.compile(r"<br\s*/?>", re.IGNORECASE)
_HTML_INLINE = re.compile(
    r"</?(?:b|i|u|em|strong|span|div|p|sup|sub|small|font)\b[^>]*>", re.IGNORECASE
)


def _math_in_prose(text: str) -> str:
    def block(match: re.Match[str]) -> str:
        return f"\n{simplify_latex(match.group(1) or match.group(2) or '')}\n"

    def inline(match: re.Match[str]) -> str:
        return simplify_latex(match.group(1) or match.group(2) or "")

    return _INLINE_MATH.sub(inline, _DISPLAY_MATH.sub(block, text))


def _tables(text: str) -> str:
    lines: list[str] = []
    for line in text.split("\n"):
        stripped = line.strip()
        if stripped.startswith("|") and stripped.count("|") >= 2:
            if _TABLE_SEPARATOR.match(line):
                continue
            cells = [c.strip() for c in stripped.strip("|").split("|")]
            lines.append("  ".join(cells))
        else:
            lines.append(line)
    return "\n".join(lines)


def _prose(text: str) -> str:
    text = _ANSWER_MARKER.sub("", _ANSWER_MARKER_LINE.sub("", text))
    text = _math_in_prose(text)
    text = _tables(text)
    text = _BR.sub("\n", text)
    text = _HTML_INLINE.sub("", text)
    text = _IMAGE.sub(lambda m: f"[图片：{m.group(1)}]" if m.group(1) else "[图片]", text)
    text = _LINK.sub(lambda m: f"{m.group(1)}（{m.group(2)}）", text)
    text = _HEADING.sub(lambda m: f"【{m.group(1)}】", text)
    text = _RULE.sub("────────", text)
    text = _QUOTE.sub("", text)
    text = _BULLET.sub(lambda m: f"{m.group(1)}· ", text)
    text = _BOLD.sub(lambda m: m.group(2), text)
    text = _ITALIC.sub(lambda m: m.group(1), text)
    text = _STRIKE.sub(lambda m: m.group(1), text)
    return _INLINE_CODE.sub(lambda m: m.group(1), text)


def to_plain_text(markdown: str) -> str:
    """Markdown 加 LaTeX 的回答 → 微信里读得顺的纯文字。"""
    text = str(markdown or "").replace("\r\n", "\n").replace("\r", "\n")
    parts = _FENCE.split(text)
    pieces: list[str] = []
    for index, part in enumerate(parts):
        if index % 2 == 1:  # 代码块：去掉围栏，里面的内容原样保留
            body = part.split("\n", 1)[1] if "\n" in part else ""
            body = re.sub(r"\n?```\s*$", "", body)
            pieces.append(body.strip("\n"))
        else:
            try:
                pieces.append(_prose(part))
            except Exception:  # 整理失败就发原文，不能让回答丢掉
                pieces.append(part)
    cleaned = "".join(pieces)
    cleaned = re.sub(r"[ \t]+\n", "\n", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


# ---------------------------------------------------------------------------
# 切段
# ---------------------------------------------------------------------------

_SENTENCE_ENDS = ("。", "！", "？", "；", ".", "!", "?", ";")


def split_text(text: str, max_chars: int = MAX_SEGMENT_CHARS) -> list[str]:
    """切成每段不超过 ``max_chars`` 的几段：先找换行，再找句末，再找空格，实在没有才硬切。"""
    remaining = str(text or "").strip()
    if not remaining:
        return []
    if max_chars < 1:
        raise ValueError("max_chars must be positive")
    chunks: list[str] = []
    floor = max(1, max_chars // 2)
    while len(remaining) > max_chars:
        head = remaining[:max_chars]
        cut = remaining.rfind("\n", 0, max_chars + 1)
        if cut < floor:
            cut = max(head.rfind(mark) + 1 for mark in _SENTENCE_ENDS)
        if cut < floor:
            space = head.rfind(" ")
            cut = space if space >= floor else max_chars
        chunk = remaining[:cut].rstrip()
        if not chunk:  # 防御：绝不产生空段，也不死循环
            cut = max_chars
            chunk = remaining[:cut]
        chunks.append(chunk)
        remaining = remaining[cut:].lstrip()
    if remaining:
        chunks.append(remaining)
    return chunks


def fit_segments(
    text: str,
    *,
    max_chars: int = MAX_SEGMENT_CHARS,
    max_segments: int = 6,
    truncated_note: str = "",
) -> tuple[list[str], bool]:
    """切段，并把总段数限制在 ``max_segments`` 以内。

    超出的部分丢掉，在最后一段末尾接上 ``truncated_note``；返回 ``(段列表, 是否被截断)``。
    """
    segments = split_text(text, max_chars)
    if len(segments) <= max_segments:
        return segments, False
    kept = segments[:max_segments]
    if truncated_note:
        room = max(0, max_chars - len(truncated_note) - 1)
        kept[-1] = f"{kept[-1][:room].rstrip()}\n{truncated_note}"
    return kept, True


__all__ = [
    "MAX_SEGMENT_CHARS",
    "fit_segments",
    "simplify_latex",
    "split_text",
    "to_plain_text",
]
