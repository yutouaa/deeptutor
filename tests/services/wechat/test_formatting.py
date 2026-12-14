"""微信回答整理：公式换成 Unicode、Markdown 去标记、切段。"""

from __future__ import annotations

import pytest

from deeptutor.services.wechat.formatting import (
    MAX_SEGMENT_CHARS,
    fit_segments,
    simplify_latex,
    split_text,
    to_plain_text,
)


@pytest.mark.parametrize(
    ("latex", "expected"),
    [
        (r"x^2 + y^{10}", "x² + y¹⁰"),
        (r"a_1 + a_{n+1}", "a₁ + aₙ₊₁"),
        (r"\frac{a}{b}", "a/b"),
        (r"\frac{x+1}{2}", "(x+1)/2"),
        (r"\dfrac{1}{x^2+1}", "1/(x²+1)"),
        (r"\frac{1}{xy}", "1/(xy)"),
        (r"\frac{dy}{dx}", "dy/dx"),
        (r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}", "x = (-b ± √(b² - 4ac))/(2a)"),
        (r"\sqrt{x}", "√x"),
        (r"\sqrt{x+1}", "√(x+1)"),
        (r"\sqrt{\frac{a}{b}}", "√(a/b)"),
        (r"\sqrt[3]{8}", "∛8"),
        (r"\sqrt[5]{x}", "⁵√x"),
        (r"\pi r^2", "π r²"),
        (r"3 \times 4 \cdot 5 \div 6 \pm 7", "3 × 4 · 5 ÷ 6 ± 7"),
        (r"a \leq b \geq c \neq d \approx e", "a ≤ b ≥ c ≠ d ≈ e"),
        (r"x \to \infty", "x → ∞"),
        (r"30^\circ", "30°"),
        (r"\angle ABC = 90^{\circ}", "∠ ABC = 90°"),
        (r"\triangle ABC \cong \triangle DEF", "△ ABC ≅ △ DEF"),
        (r"\overline{AB} \parallel \overline{CD}", "AB ∥ CD"),
        (r"\alpha + \beta = \gamma", "α + β = γ"),
        (r"\sin x + \cos 2x", "sin x + cos 2x"),
        (r"\log_2 8 = 3", "log₂ 8 = 3"),
        (r"\lim_{x \to 0} \frac{\sin x}{x}", "lim_(x → 0) (sin x)/x"),
        (r"\sum_{i=1}^{n} i", "Σ_(i=1)ⁿ i"),
        (r"\int_0^1 x\,dx", "∫₀¹ x dx"),
        (r"\left( \frac{1}{2} \right)^2", "( 1/2 )²"),
        (r"\left. x \right|_{0}", "x |₀"),
        (r"\text{面积} = \frac{1}{2} ab", "面积 = 1/2 ab"),
        (r"\mathbb{R} \subset \mathbb{C}", "ℝ ⊂ ℂ"),
        (r"\vec{a} \cdot \vec{b}", "a→ · b→"),
        (r"\bar{x}", "x\u0304"),
        (r"\boxed{x = 3}", "【x = 3】"),
        (r"e^{-x} + e^{i\pi}", "e^(-x) + e^(iπ)"),
        (r"10^{-3}", "10⁻³"),
        (r"2^{n+1}", "2ⁿ⁺¹"),
        (r"\{1, 2\} \cup \{3\}", "{1, 2} ∪ {3}"),
        (r"A \cap B = \emptyset", "A ∩ B = ∅"),
        (r"\because a \therefore b", "∵ a ∴ b"),
        (r"50\%", "50%"),
        (r"\begin{cases} x+1 & x>0 \\ 0 & x \le 0 \end{cases}", "x+1  x>0\n0  x ≤ 0"),
        (r"\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}", "1  2\n3  4"),
        (r"a \\ b", "a\nb"),
        (r"\mathcal{A}\mathrm{d}x", "Adx"),
        (r"\unknowncmd{a}", "unknowncmda"),
    ],
)
def test_simplify_latex(latex: str, expected: str) -> None:
    assert simplify_latex(latex) == expected


def test_simplify_latex_never_raises_and_keeps_unbalanced_input_readable() -> None:
    for weird in ("\\frac{a", "\\sqrt", "x^", "\\", "{{{", "a_{", "\\begin{array}", "\\left", "$"):
        assert isinstance(simplify_latex(weird), str)
    assert "a" in simplify_latex("\\frac{a")


def test_inline_and_display_math_inside_prose() -> None:
    text = (
        "设 $x^2 = 4$，则 $x = \\pm 2$。\n\n$$\\frac{a}{b} = c$$\n\n再看 \\(y_1\\) 和 \\[z^3\\]。"
    )
    out = to_plain_text(text)
    assert "设 x² = 4，则 x = ± 2。" in out
    assert "a/b = c" in out
    assert "y₁" in out and "z³" in out
    assert "$" not in out and "\\" not in out


def test_currency_dollar_signs_are_left_alone() -> None:
    text = "这本书 $5 and 那本 $6 都不贵。"
    assert to_plain_text(text) == text
    assert to_plain_text("价格是 $20.") == "价格是 $20."


def test_markdown_markup_is_stripped() -> None:
    text = (
        "# 标题\n\n"
        "**重点**和*强调*以及~~删除~~，还有`code`。\n\n"
        "- 第一条\n"
        "* 第二条\n"
        "  - 缩进的\n\n"
        "1. 有序\n2. 也有序\n\n"
        "> 引用的话\n\n"
        "---\n\n"
        "[官网](https://example.com/a) 和 ![图](https://example.com/p.png)\n"
    )
    out = to_plain_text(text)
    assert out.startswith("【标题】")
    assert "重点和强调以及删除，还有code。" in out
    assert "· 第一条\n· 第二条\n  · 缩进的" in out
    assert "1. 有序\n2. 也有序" in out
    assert "引用的话" in out and "> " not in out
    assert "────────" in out
    assert "官网（https://example.com/a）" in out
    assert "[图片：图]" in out
    for leftover in ("**", "~~", "`", "](", "# "):
        assert leftover not in out


def test_multiplication_and_snake_case_survive() -> None:
    assert to_plain_text("2*3*4 = 24") == "2*3*4 = 24"
    assert to_plain_text("变量 my_var_name 不变") == "变量 my_var_name 不变"


def test_code_fences_keep_their_content_verbatim() -> None:
    text = "看代码：\n\n```python\nx = **kwargs\nprint('$a$ \\frac{1}{2}')\n```\n\n完了 **粗**"
    out = to_plain_text(text)
    assert "x = **kwargs" in out
    assert "print('$a$ \\frac{1}{2}')" in out
    assert "```" not in out
    assert out.endswith("完了 粗")


def test_unclosed_code_fence_does_not_swallow_or_crash() -> None:
    out = to_plain_text("先说\n```python\nprint(1)")
    assert "print(1)" in out and "```" not in out


def test_tables_become_aligned_lines() -> None:
    table = "| 名称 | 值 |\n| --- | :---: |\n| a | 1 |\n| b | 2 |\n"
    out = to_plain_text(table)
    assert out == "名称  值\na  1\nb  2"


def test_html_breaks_and_tags() -> None:
    assert to_plain_text("a<br>b<br/>c <b>粗</b> x < y") == "a\nb\nc 粗 x < y"


def test_blank_lines_are_collapsed_and_ends_trimmed() -> None:
    assert to_plain_text("\n\n  你好  \n\n\n\n\n再见\r\n") == "你好\n\n再见"
    assert to_plain_text("") == ""
    assert to_plain_text(None) == ""  # type: ignore[arg-type]


def test_plain_chinese_answer_is_unchanged() -> None:
    text = "第一步：把方程两边同时减去 3。\n第二步：除以 2，得到 x = 5。"
    assert to_plain_text(text) == text


def test_answer_card_markers_are_dropped_because_wechat_has_no_card() -> None:
    """网页把单独一行的 [[answer:q1]] 换成答题卡；微信里留着就是一行怪字。"""
    text = "做做看：\n1. 2+3 等于几？\n[[answer:q1]]\n2. 4+5 等于几？\n[[answer:q2]]\n"
    assert to_plain_text(text) == "做做看：\n1. 2+3 等于几？\n2. 4+5 等于几？"
    assert to_plain_text("写出答案 [[answer:q-1]] 谢谢") == "写出答案 谢谢"
    assert to_plain_text("  [[answer:q1]]  \n只剩一句") == "只剩一句"


def test_answer_card_markers_inside_code_are_left_alone() -> None:
    text = "标记长这样：\n```\n[[answer:q1]]\n```"
    assert to_plain_text(text) == "标记长这样：\n[[answer:q1]]"


# ---------------------------------------------------------------------------
# 切段
# ---------------------------------------------------------------------------


def test_short_text_is_one_segment() -> None:
    assert split_text("你好") == ["你好"]
    assert split_text("   ") == []
    assert split_text("") == []


def test_split_prefers_newlines_then_sentence_ends() -> None:
    lines = [f"第{i}行内容" + "字" * 40 for i in range(100)]
    chunks = split_text("\n".join(lines), 500)
    assert all(len(c) <= 500 for c in chunks)
    assert "\n".join(chunks).replace("\n", "") == "".join(lines)
    assert all(not c.endswith("字内") for c in chunks)  # 没有把一行切成两半
    sentence = "这是一句话。" * 400
    pieces = split_text(sentence, 100)
    assert all(len(p) <= 100 and p.endswith("。") for p in pieces)
    assert "".join(pieces) == sentence


def test_split_hard_cuts_when_there_is_no_break() -> None:
    pieces = split_text("字" * 4500, MAX_SEGMENT_CHARS)
    assert [len(p) for p in pieces] == [1800, 1800, 900]
    assert split_text("a" * 10, 3) == ["aaa", "aaa", "aaa", "a"]


def test_split_never_returns_empty_or_oversized_chunks() -> None:
    nasty = ("\n" * 5 + "x" * 7 + " " * 3) * 50
    for limit in (1, 2, 7, 10, 33):
        chunks = split_text(nasty, limit)
        assert chunks and all(c and len(c) <= limit for c in chunks)
        assert "".join(chunks).replace("\n", "").replace(" ", "") == nasty.replace(
            "\n", ""
        ).replace(" ", "")
    with pytest.raises(ValueError):
        split_text("abc", 0)


def test_fit_segments_truncates_with_a_note() -> None:
    text = "字" * 10_000
    segments, truncated = fit_segments(
        text, max_chars=1800, max_segments=3, truncated_note="（后面省略）"
    )
    assert truncated and len(segments) == 3
    assert segments[-1].endswith("（后面省略）") and len(segments[-1]) <= 1800
    short, cut = fit_segments("很短", max_segments=3, truncated_note="（省略）")
    assert short == ["很短"] and not cut
