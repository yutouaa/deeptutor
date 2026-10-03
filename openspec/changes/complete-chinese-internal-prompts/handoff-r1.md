# complete-chinese-internal-prompts 开发交接（r1）

## 交付范围

- 已按本变更的 proposal/design/spec 实现应用自有内部提示词的语言入口：`reason`、`brainstorm`、阅读图示、subagent、LLM factory/client 默认 system prompt，以及 system health 的诊断提示。中文会话选择简体中文，英文会话继续使用英文；用户名、标题、路径、代码、公式、协议字段和工具名保持原值。
- `reason` 不再要求输出完整 reasoning chain，改为简洁公开结论和必要理由；没有新增隐藏助手推理输出路径。
- 新增集中式工具 schema 本地化边界 `deeptutor/i18n/tool_schema_i18n.py`。`ToolRegistry`、`ScopedToolRegistry`、`ToolLookup` 和 `BaseTool.get_prompt_hints` 支持语言；zh 只复制并替换自然语言 description，工具名、参数名、类型、枚举、required 和 JSON 结构保持不变。solve、reading、course、mastery、IMA、MarginNote 4、Obsidian 等未逐项登记的工具使用可审计中文 fallback。
- 恢复已有公开可折叠 thinking/reasoning/Thought 路径：`AssistantResponse`、`SubagentRunTranscript`、`TracePresentation`、`GroupSidePanel` 继续通过现有 `ModelThinkingCard`/Thought 区段展示。应用自有阶段文案走 zh/en i18n。

## 验证结果

在仓库 `.venv-06` 中运行：

- `pytest tests/i18n/test_complete_internal_prompts.py tests/services/prompt/test_internal_localization.py tests/i18n/test_german_locale.py tests/i18n/test_ukrainian_locale.py -q`：38 passed。
- `pytest tests/runtime/registry/test_scoped_registry.py tests/runtime/providers/test_cli_app_view.py tests/i18n/test_complete_internal_prompts.py -q`：25 passed。
- `python -m compileall -q deeptutor`：通过。
- `npm run typecheck`：通过。
- `npm run i18n:check`：通过；en/zh/de/uk strict，fr 使用现有覆盖率门槛。
- 前端公开 trace 与中文文案 Node focused tests：5 passed。
- `openspec validate complete-chinese-internal-prompts --strict`：通过。
- `git diff --check`：通过；仅有现有 Windows 换行提示。

## 待复跑门禁与边界

- `.venv-06` 的完整注册表 smoke 已检查 94 个内置工具中的 93 个；`submit_visualization` 导入 `deeptutor.visualizers.protocol` 时需要 `jsonschema`，当前隔离环境未安装该依赖。没有安装新依赖，也没有用伪模块替代验证。请在完整开发依赖环境复跑：

  ```powershell
  .venv-06\Scripts\python.exe -m pytest tests/i18n/test_complete_internal_prompts.py tests/runtime/registry/test_scoped_registry.py -q
  ```

  并补跑全注册表 zh/en schema smoke，确认 `submit_visualization` 后再勾选 tasks 3.2。

- 本窗口没有调用真实模型、真实 API、付费模型或质量集，没有生成截图、日志、JSON 或临时证据文件。前端 Node 全量命令仍包含仓库已有的 route/tooling 失败项，本交接只记录与本变更相关的 focused 结果。
- provider 返回的原始 reasoning 不做自动翻译，也不保证语言；它只沿现有 StreamEvent/ModelThinkingCard/TracePresentation 路径提供公开折叠展示。这是在线语言边界，需由 03 在实际 provider 集成条件下验收。

## 交接动作

开发代码、OpenSpec 变更和本中文 handoff 已写入当前工作树。当前窗口不包含 03 独立验收、真实许可创建、主服务数据变更或提交/上游合并；请 01 按上述依赖门禁安排后续复跑并接收开发窗口。
