"""Static, auditable localization for tool function schemas.

Tool implementations intentionally keep their protocol metadata close to the
code that executes them.  This module localizes only the natural-language
descriptions at the registry boundary so names, JSON keys, types, enums and
provider supplied values remain byte-for-byte compatible.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any

_ZH_TOOL_DESCRIPTIONS: dict[str, str] = {
    "exec": "在隔离工作区中运行源码或 shell 脚本。",
    "read_file": "读取工作区中的文本文件并支持行分页。",
    "write_file": "在工作区写入文本文件。",
    "edit_file": "在工作区中按精确片段编辑文本文件。",
    "list_dir": "列出工作区目录内容。",
    "brainstorm": "围绕主题发散多个方向，并为每个方向给出简短理由。",
    "rag": "在已授权知识库中检索相关资料并返回带来源的结果。",
    "kb_files": "列出知识库中的文档及总数。",
    "knowledge_frontier": "检查知识库覆盖范围和检索边界。",
    "web_search": "联网搜索并返回带来源的结果。",
    "reason": "使用专门的推理模型处理复杂子问题，并返回简洁结论与必要理由。",
    "paper_search": "搜索 arXiv 预印本并返回论文元数据。",
    "zotero_search": "搜索用户提供的 Zotero 文献库。",
    "geogebra_analysis": "分析数学图像并生成 GeoGebra 操作建议。",
    "read_source": "读取已附加来源中的指定内容。",
    "read_memory": "读取用户记忆中的相关内容。",
    "write_memory": "保存或更新用户记忆。",
    "web_fetch": "读取指定网页并返回可引用内容。",
    "list_notebook": "列出用户笔记本中的记录。",
    "question_bank": "查询或维护题库记录。",
    "write_note": "保存或编辑笔记本记录。",
    "github": "通过 gh CLI 只读查询 GitHub 项目、议题、PR 或 CI。",
    "ask_user": "暂停当前回合并一次询问一组澄清问题。",
    "read_skill": "读取技能的完整说明或参考文件。",
    "load_tools": "按需加载扩展工具，使其可以被调用。",
    "cron": "创建、查看或取消定时任务。",
    "mastery_topics": "列出用户可用的掌握式学习主题。",
    "mastery_sessions": "列出掌握式学习会话。",
    "mastery_open_session": "打开现有掌握式学习会话。",
    "mastery_new_session": "创建掌握式学习会话。",
    "imagegen": "使用已配置的模型根据文字描述生成图片。",
    "videogen": "使用已配置的模型根据文字描述生成短视频。",
    "partner_read": "读取伙伴记忆中的内容。",
    "partner_memorize": "保存内容到伙伴记忆。",
    "partner_search": "搜索伙伴记忆。",
    "workspace_list": "列出当前工作区资源。",
    "workspace_read": "读取工作区资源。",
    "workspace_search": "搜索工作区资源。",
    "workspace_present": "在工作区中展示资源。",
    "workspace_export": "导出已获授权的工作区资源。",
    "submit_visualization": "提交 SVG、图表、Mermaid 或 HTML 可视化结果。",
    "ima_list": "列出 IMA 知识库中的内容。",
    "ima_read": "读取 IMA 知识库条目。",
    "ima_note_search": "搜索 IMA 笔记。",
    "ima_add_url": "向 IMA 知识库添加 URL。",
    "ima_write_note": "向 IMA 知识库写入笔记。",
    "marginnote_search": "搜索 MarginNote 4 中的笔记、摘录、卡片或思维导图节点。",
    "marginnote_read": "读取 MarginNote 4 对象。",
    "marginnote_list": "列出 MarginNote 4 对象。",
    "marginnote_documents": "列出 MarginNote 4 文档。",
    "marginnote_links": "查询 MarginNote 4 链接。",
    "marginnote_tags": "查询 MarginNote 4 标签。",
    "marginnote_cards": "查询 MarginNote 4 卡片。",
    "mastery_status": "读取当前掌握目标、题目状态和目标地图。",
    "mastery_quiz": "登记一个掌握目标题目并等待学习者作答。",
    "mastery_grade": "评估学习者对当前掌握题目的回答。",
    "mastery_assess": "评估掌握目标的学习状态。",
    "mastery_skip_question": "跳过当前掌握题目。",
    "mastery_repair_question": "修复当前掌握题目的内容。",
    "mastery_defer_objective": "推迟当前掌握目标。",
    "mastery_build": "构建或更新掌握路径。",
    "mastery_mode": "读取或切换掌握式学习模式。",
    "mastery_profile": "读取学习者掌握画像。",
    "mastery_revise": "修订掌握路径或目标。",
    "mastery_paths": "列出可用掌握路径。",
    "mastery_switch": "切换当前掌握路径。",
    "mastery_leave": "离开当前掌握式学习会话。",
    "obsidian_search": "搜索 Obsidian vault 中的笔记。",
    "obsidian_read": "读取 Obsidian 笔记。",
    "obsidian_list": "列出 Obsidian vault 内容。",
    "obsidian_backlinks": "查询 Obsidian 反向链接。",
    "obsidian_links": "查询 Obsidian 笔记链接。",
    "obsidian_tags": "查询 Obsidian 标签。",
    "obsidian_create_note": "在 Obsidian vault 中创建笔记。",
    "obsidian_append": "向 Obsidian 笔记追加内容。",
    "obsidian_set_property": "设置 Obsidian 笔记属性。",
    "propose_partner": "向用户提议创建或使用伙伴。",
    "invoke_other": "向获准的其他伙伴发送一次问题。",
    "material_outline": "列出当前阅读材料的大纲。",
    "search_material": "搜索当前阅读材料并返回定位信息。",
    "read_material": "读取当前阅读材料中的指定内容。",
    "reader_goto": "将阅读器移动到指定位置。",
    "reader_annotate": "在当前阅读材料中保存批注。",
    "view_figure": "查看阅读材料中的单张图示并回答问题。",
    "inspect_setup": "检查当前安装配置和缺失项。",
    "apply_setting": "应用一个受支持的安装设置。",
    "request_credential": "请求完成设置所需的凭据。",
    "run_setup_job": "运行一个受支持的设置任务。",
    "solve_plan": "为问题制定简短的步骤计划。",
    "solve_finish_step": "完成解题计划中的当前步骤。",
    "solve_replan": "根据新证据修订解题计划。",
    "consult_subagent": "向已连接的伙伴或本地智能体咨询。",
}

_ZH_PARAMETER_DESCRIPTIONS: dict[tuple[str, str], str] = {
    ("reason", "query"): "需要分析或推导的子问题。",
    ("reason", "context"): "支持推理的上下文。",
    ("brainstorm", "topic"): "需要发散的主题、目标或问题。",
    ("brainstorm", "context"): "可选的背景、约束或支持材料。",
    ("view_figure", "name"): "图示文件名，必须与阅读器返回的名称完全一致。",
    ("view_figure", "question"): "希望了解的图示内容；省略时生成完整描述。",
}


def _zh_tool_description(name: str) -> str:
    return _ZH_TOOL_DESCRIPTIONS.get(name, f"调用 {name} 工具完成当前任务。")


def _zh_parameter_description(tool_name: str, parameter_name: str) -> str:
    return _ZH_PARAMETER_DESCRIPTIONS.get(
        (tool_name, parameter_name), f"工具参数“{parameter_name}”。"
    )


_NESTED_SCHEMA_KEYS = (
    "items",
    "prefixItems",
    "oneOf",
    "anyOf",
    "allOf",
    "not",
    "if",
    "then",
    "else",
    "contains",
    "additionalProperties",
    "propertyNames",
    "unevaluatedProperties",
    "unevaluatedItems",
    "dependentSchemas",
    "patternProperties",
)


def localize_openai_schema(schema: dict[str, Any], language: str) -> dict[str, Any]:
    """Return a localized copy while preserving the JSON schema contract."""
    if not str(language or "en").lower().startswith("zh"):
        return schema
    localized = deepcopy(schema)
    function = localized.get("function")
    if not isinstance(function, dict):
        return localized
    tool_name = str(function.get("name") or "")
    function["description"] = _zh_tool_description(tool_name)

    def localize_schema_node(node: Any, parameter_name: str | None = None) -> None:
        if isinstance(node, list):
            for item in node:
                localize_schema_node(item, parameter_name)
            return
        if not isinstance(node, dict):
            return
        if parameter_name is not None and isinstance(node.get("description"), str):
            node["description"] = _zh_parameter_description(tool_name, parameter_name)
        properties = node.get("properties")
        if isinstance(properties, dict):
            for child_name, property_schema in properties.items():
                if not isinstance(property_schema, dict):
                    continue
                child_name = str(child_name)
                property_schema["description"] = _zh_parameter_description(tool_name, child_name)
                localize_schema_node(property_schema, child_name)
        for key in _NESTED_SCHEMA_KEYS:
            if key in node:
                localize_schema_node(node[key], parameter_name)

    parameters = function.get("parameters")
    if isinstance(parameters, dict):
        localize_schema_node(parameters)
    return localized


__all__ = ["localize_openai_schema"]
