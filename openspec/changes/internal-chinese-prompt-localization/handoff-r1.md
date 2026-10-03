# internal-chinese-prompt-localization 开发交接 r1

## 开发结论

本变更已完成实现，覆盖后端动态提示外围文案、Web 可见阶段摘要和隐藏推理隔离。中文会话使用简体中文，英文会话保持英文；用户输入、标题、课程/材料 ID、路径、代码、公式、协议字段、工具参数和媒体时间等动态值保持原文。

已移除以下用户可见路径中的原始隐藏推理正文：

- `AssistantResponse` 不再渲染 `<think>` 段或 `ModelThinkingCard`。
- `SubagentRunTranscript` 丢弃 `reasoning` token。
- `TracePresentation` 不再用 `thinking` 文本填充追踪详情或研究阶段摘要，保留高层阶段、工具、错误和普通回答。
- 伙伴组侧板改为活动摘要标签，不再把面板描述为可查看私有思考。

后端使用现有 `PromptManager`/语言规范化链路，并为观看、阅读、课程学习、音频概览、伙伴组和 setup 的动态系统块补齐中英文外围文案。

## 验证证据

- `python -m compileall`：通过（本变更涉及的后端文件）。
- `.venv-06\Scripts\python.exe -m pytest --basetemp=.pytest-tmp2 tests/services/prompt/test_internal_localization.py tests/capabilities/test_course_study.py tests/reading/test_capability.py tests/video_learning/test_capability.py::test_prompt_marks_transcript_as_untrusted -q`：82 passed。
- Web `npx vitest run tests/exploring-auto-fold.spec.tsx`：1 passed。
- Web `node --test dist/node-tests/tests/hidden-reasoning-boundary.test.js`：3 passed。
- Web `npm run i18n:check`：parity/audit 通过；既有 UI literal 报告仍存在，但没有新增本变更漏译键。
- Web `npm run typecheck`：通过。
- `openspec validate internal-chinese-prompt-localization --strict`：通过。
- `git diff --check`：通过。

## 未决门禁与复跑入口

- 未运行真实后端、真实模型、在线 API、付费调用或质量集；这仍需 01 明确授权后由 03/06 在隔离环境执行。
- 全量 `npm run test:node` 仍命中仓库既有路由契约/边界失败；本变更的新增隐藏推理测试在生成后的单文件 node test 中通过。
- `tests/video_learning/test_capability.py::test_watching_mode_and_loop_capability_are_registered` 在当前 `.venv-06` 缺少 `jsonschema` 时失败；提示本地化 focused 测试不受影响。
- 复跑后端：使用上面的 focused pytest 命令；复跑前端：`npm run i18n:check`、`npm run typecheck`、`npx vitest run tests/exploring-auto-fold.spec.tsx`，并先执行 `npm run test:node` 生成 `dist/node-tests` 后运行隐藏推理单文件测试。

本交接只记录开发实现和静态/离线验证，不代替 03 独立验收、在线集成签收或用户参数批准。
