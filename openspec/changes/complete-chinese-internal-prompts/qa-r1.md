# 03 独立 QA 验收：complete-chinese-internal-prompts（r1）

日期：2026-10-03（QA-001 修复复验）

## 范围与源状态

- 验收对象为冻结工作树，HEAD：`ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b`；工作树包含 02/05 未提交变更。QA 未修改业务源码、测试源码或 OpenSpec。
- 已读取 proposal、design、两份 spec、tasks、handoff-r1、仓库 AGENTS/README。
- `openspec validate complete-chinese-internal-prompts --type change --strict --no-interactive` 通过；`git diff --check` 通过，仅有 Windows LF/CRLF 提示。

## 已通过检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 动态内部提示与 registry 回归 | 通过 | `test_complete_internal_prompts.py`、prompt localization、德语/乌克兰语 locale、scoped registry、CLI provider view：60 passed。覆盖 reason、brainstorm、动态值、默认提示、provider schema 不变和语言入口。 |
| 全量内置工具 schema 结构与递归语言 smoke | 通过（QA-001 已关闭） | `.venv-06` 可导入 `submit_visualization`；注册表 94/94 工具均能构建 zh/en schema，结构差异 0，递归检查 zh description 无英文残留（`zh_descriptions_without_cjk=0`）。 |
| reason/brainstorm/figure/subagent/LLM 默认提示静态语言检查 | 通过 | 离线 import/assert 检查确认 zh 外围文案、en 回归、图示及 subagent 语言入口存在；reason 不再要求完整 chain-of-thought。 |
| 公开 trace 恢复 | 通过 | Node hidden-reasoning boundary 3 passed：`ModelThinkingCard`、Subagent reasoning、Trace `Thought` 路径均存在；`chinese-copy` 2 passed。 |
| Web focused tests | 通过 | `exploring-auto-fold.spec.tsx` 1 passed；`chat-streaming-status.spec.tsx` 3 passed。 |
| Web i18n/typecheck | 通过 | `npm run i18n:parity` OK；`npm run i18n:audit -- --strict` exit 0；`npm run typecheck` exit 0。审计列出的 13 个 potential literal 均为示例、技术标识或单位类既有项。 |
| Python 语法 | 通过 | 进程内 `compile()` 检查 40 个本轮变更 Python 文件，无 pyc 生成。 |

## QA-001：嵌套工具参数 schema 未完整中文化（已关闭）

- **严重度：P1（已关闭）**
- **受影响版本：** 当前冻结 SHA `ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b`。
- **复现：** 用 `.venv-06\Scripts\python.exe` 创建 `ToolRegistry`，`load_builtins()` 后对 `list_tools()` 的 94 个工具分别调用 `build_openai_schemas([name], language="zh")`，递归检查每个 `description` 是否含中文。
- **首次结果：** 结构校验 94/94 通过，但有 14 个嵌套 description 仍为英文：`ask_user` 5 项、`workspace_present` 1 项、`mastery_quiz` 2 项、`mastery_build` 4 项、`mastery_revise` 2 项。
- **修复复验：** 同一冻结窗口重跑递归 smoke，94/94 工具 zh/en schema 结构差异为 0，`zh_descriptions_without_cjk=0`；focused registry/prompt pytest 由 59 项增至 60 项并全部通过。QA-001 关闭，tasks 3.2 的离线 schema 门禁满足。

## 公开 trace 与在线边界

- `AssistantResponse` 恢复 `ModelThinkingCard`；Subagent transcript 恢复 `reasoning` 行；Trace 恢复 `Thought`/`thinking` 可折叠内容；GroupSidePanel 恢复 `Reasoning steps`，应用自有阶段标签走 i18n。
- provider 原始 reasoning 仅做原文展示，未做自动翻译；本轮没有真实 provider/在线模型验证，不能声称中文语言一致性已通过。

## 未验证与签收

- 未调用真实模型、在线或付费 API，未运行真实认证/业务链路、主会话、浏览器在线集成、WebKit、真机 D-01—D-03 或学生试用 D-04；未生成截图、PNG、JSON、日志或临时证据。
- `quality_approved=false`。QA-001 已关闭，离线规格门禁通过；provider 原始 reasoning 的在线语言一致性、真实模型/API、浏览器在线集成、WebKit、真机和学生试用仍未验收，因此不签质量批准。
