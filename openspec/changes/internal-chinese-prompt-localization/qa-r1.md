# 03 独立 QA 验收：internal-chinese-prompt-localization（r1）

日期：2026-10-03

## 验收边界

- 验收对象为 01 交接的冻结工作树，HEAD 为 `ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b`；工作树包含 02/05 的未提交变更，QA 未修改业务源代码、测试或 OpenSpec 文件。
- `openspec validate internal-chinese-prompt-localization --type change --strict --no-interactive` 通过。
- 本轮只做离线/静态与本地测试，不启动真实模型、在线业务 API、付费服务或真实主会话。

## 执行结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 内部提示及相关能力聚焦 pytest | 通过 | 组合执行 81 passed；其中 `test_annotate_falls_back_to_a_valid_colour` 首次因 Windows 临时目录 `os.replace` 权限错误失败，使用独立 basetemp 单测重跑 1 passed，未复现产品断言失败；按测试项计 82/82 通过。 |
| 新增后端/CLI 本地化回归 | 通过 | `tests/i18n/test_backend_messages.py`、`test_cli_messages.py`、`tests/capabilities/test_all_status_locale_pairs.py`、`tests/cli/test_cli_help_localization.py`：8 passed。 |
| 隐藏 reasoning 边界 | 通过 | `node --test dist/node-tests/tests/hidden-reasoning-boundary.test.js`：3 passed。 |
| Web exploring 折叠回归 | 通过 | `npx vitest run tests/exploring-auto-fold.spec.tsx`：1 file / 1 test passed。 |
| i18n parity | 通过 | `npm run i18n:parity`：OK。 |
| i18n strict audit | 通过 | `npm run i18n:audit -- --strict` exit 0；中英文及德文使用键覆盖 100%，无 used key 英文回退；审计列出 13 个技术标识/示例/单位类 potential literal，未形成阻断。 |
| Web typecheck | 通过 | `npm run typecheck` exit 0。 |
| 修改后端/CLI 源语法 | 通过 | 进程内 `compile()` 检查 21 个变更 Python 文件，无生成 pyc。 |

## 静态核验结论

- `AssistantResponse` 解析并丢弃 `think` 段，只把有可见 Markdown 的普通片段交给渲染器。
- `SubagentRunTranscript` 对 `reasoning` 事件直接返回 `null`；工具、结果、错误和普通文本仍保留。
- `TracePresentation` 的追踪正文只取允许的 `content`/`observation`/进度和工具事件，未读取 `thinking` 正文；状态行仍可显示阶段、工具和错误等高层信息。
- `GroupSidePanel` 使用 Activity/Shared context 的高层摘要；未发现直接输出隐藏 reasoning 正文的 JSX。中文状态键来自现有 i18n 目录。
- 后端动态提示测试覆盖中文/英文选择、回退和用户文本等动态值保留；本地化外围文案与技术值边界符合规格。

## 未验收项目与签收结论

- 未执行真实模型、在线/付费 API、真实认证业务链路、主会话查询、桌面浏览器视觉/跨浏览器实机、WebKit、真机 D-01—D-03 或学生试用 D-04；本轮也未生成截图、JSON、日志或临时证据文件。
- 上述结果不能替代真实 API、真实模型质量、视觉回归和真机验收；不得把本地单元/静态通过表述为在线集成通过。
- `quality_approved=false`。本轮没有阻断性产品缺陷；Windows 临时目录权限问题属于测试环境清理/文件锁边界，单测隔离重跑通过。

