from __future__ import annotations

from deeptutor.capabilities.course_study.capability import summarize_course_state
from deeptutor.capabilities.reading.capability import ReadingCapability
from deeptutor.core.context import UnifiedContext
from deeptutor.services.prompt.language import localized_prompt


def test_localized_prompt_selects_chinese_without_touching_inserted_values() -> None:
    assert localized_prompt("zh-CN", en="Topic: {title}", zh="主题：{title}").format(
        title="Linear Algebra"
    ) == "主题：Linear Algebra"
    assert localized_prompt("en", en="Topic: {title}", zh="主题：{title}").format(
        title="Linear Algebra"
    ) == "Topic: Linear Algebra"


def test_reading_empty_mode_block_is_localized() -> None:
    context = UnifiedContext(
        session_id="s",
        user_message="open a video",
        language="zh",
        metadata={"immersive_reading_mode": True},
    )
    block = ReadingCapability().system_block(context, language="zh", prompts={})
    assert block is not None
    assert block.name == "immersive_reading"
    assert "沉浸式阅读" in block.content
    assert "没有任何文档可读" in block.content


def test_course_summary_localizes_labels_and_preserves_course_identity() -> None:
    state = {
        "course": {
            "id": "course-42",
            "name": "Linear Algebra",
            "instructions": "Use the lecturer's notation.",
        },
        "syllabus": {"total": 1, "covered": 0},
        "resources": [],
        "mastery": {"paths": []},
        "question_bank": {"wrong": 0, "total": 0},
        "reading": {"workspaces": []},
    }
    summary = summarize_course_state(state, language="zh")
    assert "课程状态摘要" in summary
    assert "Linear Algebra" in summary
    assert "course-42" in summary
    assert "Course state summary" not in summary
