"""A student's plain-chat turn carries the tutoring rules; no other turn does.

The rules are the K12 tutoring method (read the work, find the sticking point,
help at the pace the student needs, check with a new problem) written down as
one system-prompt block. They ride on every student request, so the tests also
pin that the block is static and short.
"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

from deeptutor.agents.chat.agentic_pipeline import AgenticChatPipeline
from deeptutor.core.context import UnifiedContext
from deeptutor.multi_user.student_access import STUDENT_TURN_FLAG

PROMPTS = Path(__file__).resolve().parents[3] / "deeptutor" / "agents" / "chat" / "prompts"
HEADING = "## student_tutoring_policy\n"

#: Phrases that carry the policy's behaviour. A rewrite may reword them, but a
#: rewrite that drops one has dropped a rule, so the test says which.
RULES = {
    "zh": {
        "photo": "看不清的题号和内容要明说",
        "unreadable_is_not_judged": "那一题只写「待确认」，不判对错，也不按他的答案倒推条件",
        "hint_then_wait": "只给最小的提示",
        "every_new_problem": "每道新题都从提示开始，上一题讲过答案也一样",
        "even_when_asked_outright": "他要求「直接给答案」也不例外",
        "worked_example": "例：他说「下一题",
        "no_question_card": "不要用 ask_user",
        "no_answer_in_the_first_hint": "这一轮不给最终答案",
        "answer_after_a_try_or_second_ask": (
            "或看过这道题的提示后再次说要答案，就直接给结论和必要的推理，不要再追问"
        ),
        "facts_are_not_held_back": "或问概念、公式、词义时，直接讲清楚，不用先提示",
        "new_problem": "考点相同、换了条件或情境的新题",
        "grade": "小学题不要用方程组、函数这类初中内容",
        "privacy": "不要询问或记录他的真实姓名、学校、电话",
    },
    "en": {
        "photo": "name the question numbers and parts of a photo you cannot read",
        "unreadable_is_not_judged": "never work the condition back from their answer",
        "hint_then_wait": "give only the smallest hint",
        "every_new_problem": "Every new problem starts with a hint, even right after you gave",
        "even_when_asked_outright": 'even if they say "just give me the answer"',
        "worked_example": 'Example: they say "Next one',
        "no_question_card": "do not use ask_user",
        "no_answer_in_the_first_hint": "do not give the final answer or the working in that reply",
        "answer_after_a_try_or_second_ask": (
            "or ask for the answer again after a hint on this problem, "
            "give the conclusion and the necessary reasoning directly"
        ),
        "facts_are_not_held_back": (
            "ask about a concept, a formula or the meaning of a word, "
            "explain it directly with no hint first"
        ),
        "new_problem": "same skill but different conditions or setting",
        "grade": "do not use middle-school content such as systems of equations or functions",
        "privacy": "Do not ask for or record the student's real name, school or phone number",
    },
}

#: The policy is paid for on the first request of every student conversation,
#: so a long one is a cost decision, not a wording one.
MAX_CHARS = {"zh": 950, "en": 3450}


@pytest.fixture(autouse=True)
def _fake_llm_config(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = SimpleNamespace(
        binding="openai",
        model="gpt-test",
        api_key="sk-test",
        base_url="https://example.test/v1",
        api_version=None,
    )
    monkeypatch.setattr("deeptutor.agents.loop.pipeline.get_llm_config", lambda: cfg)
    monkeypatch.setattr("deeptutor.agents.base_agent.get_llm_config", lambda: cfg)


def _system_prompt(language: str, *, student: bool, capability: str | None = None) -> str:
    context = UnifiedContext(
        user_message="这道题怎么做？",
        language=language,
        active_capability=capability,
        metadata={STUDENT_TURN_FLAG: True} if student else {},
    )
    return AgenticChatPipeline(language=language)._build_system_prompt([], context)


def _shipped(language: str) -> str:
    path = PROMPTS / language / "agentic_chat.yaml"
    return yaml.safe_load(path.read_text(encoding="utf-8"))["student_tutoring_policy"]


@pytest.mark.parametrize("language", ["zh", "en"])
@pytest.mark.parametrize("capability", [None, "chat"])
def test_a_student_chat_turn_carries_the_tutoring_rules(
    language: str, capability: str | None
) -> None:
    prompt = _system_prompt(language, student=True, capability=capability)

    assert prompt.count(HEADING) == 1
    for rule in RULES[language].values():
        assert rule in prompt


@pytest.mark.parametrize("language", ["zh", "en"])
@pytest.mark.parametrize(
    ("student", "capability"),
    [
        (False, None),
        (False, "chat"),
        # A student's solve and question modes run their own playbooks: a full
        # worked solution and a question set, not "a hint, then wait".
        (True, "deep_solve"),
        (True, "deep_question"),
    ],
)
def test_no_other_turn_carries_them(language: str, student: bool, capability: str | None) -> None:
    prompt = _system_prompt(language, student=student, capability=capability)

    assert "student_tutoring_policy" not in prompt
    assert RULES[language]["hint_then_wait"] not in prompt


@pytest.mark.parametrize("language", ["zh", "en"])
def test_the_block_is_the_same_bytes_every_turn(language: str) -> None:
    # Prompt caching keys on the prefix: a block that varied between turns would
    # turn the whole conversation into cache misses.
    first = _system_prompt(language, student=True)
    second = _system_prompt(language, student=True)

    assert first == second
    assert _shipped(language).strip() in first


@pytest.mark.parametrize("language", ["zh", "en"])
def test_the_policy_stays_short(language: str) -> None:
    assert len(_shipped(language)) <= MAX_CHARS[language]


def test_both_languages_carry_the_same_seven_rules() -> None:
    for language in ("zh", "en"):
        lines = [line.strip() for line in _shipped(language).splitlines()]
        numbered = [line for line in lines if line[:2] in {f"{n}." for n in range(1, 10)}]
        assert [line[0] for line in numbered] == list("1234567"), language
