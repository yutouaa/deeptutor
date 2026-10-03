# 全中文本地化开发交接（02）

日期：2026-10-02  
基线：`ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b`，分支 `codex/ui-hallmark-desktop`

## 已完成

- Web 中文资源：补齐语言、产品标签、提示词、单位和动态 capability label；保持 en 值、插值占位符和技术标识不变。
- Web 直接文案：伙伴语言选项、响应语言选项、使用量单位已接入现有 `t()`；新增 `web/tests/chinese-copy.test.ts`。
- 后端：扩展 `deeptutor/services/i18n.py` 的 API/CLI 固定消息表，增加英文/中文键和占位符自检；`deeptutor/api/main.py` 的 HTTPException handler 只翻译已登记固定 detail，保留状态码、headers、`detail` 字段、动态异常和诊断标识。
- 能力状态：新增全仓 status en/zh 键一致性测试；现有五组状态目录均已通过扫描，无需修改英文状态协议。
- CLI：复用 `services.i18n.t()`，覆盖主 Typer help、知识库、Book、聊天、伙伴、会话、笔记本、记忆、doctor 和 provider 的核心反馈；命令、选项、路径、模型名和异常原文保持原样。
- 审计：`web/scripts/i18n_audit.mjs` 增加小范围 `TECHNICAL_LITERAL_ALLOWLIST`；strict synthetic regression 会拒绝未登记自然语言 literal。

## 变更文件

- Web：`web/locales/en/app.json`、`web/locales/zh/app.json`、`web/locales/zh/common.json`、伙伴/聊天/设置组件、`web/scripts/i18n_audit.mjs`、`web/tests/chinese-copy.test.ts`、`web/tests/i18n-audit.spec.ts`。
- Python：`deeptutor/services/i18n.py`、`deeptutor/api/main.py`、`deeptutor_cli/main.py`、`common.py`、`chat.py`、`kb.py`、`book.py`、`partner.py`、`session_cmd.py`、`notebook.py`、`memory.py`、`doctor.py`、`provider_cmd.py`。
- 测试：`tests/i18n/test_backend_messages.py`、`tests/i18n/test_cli_messages.py`、`tests/capabilities/test_all_status_locale_pairs.py`。
- 规格：本目录 `proposal.md`、`specs/localized-user-experience/spec.md`、`design.md`、`tasks.md`。

## 验证证据

- `npm run i18n:parity`：通过。
- `npm run i18n:audit -- --strict`：通过；3913/3913 used keys，13 个剩余命中均为登记的技术/输入值。
- `npx vitest run tests/i18n-audit.spec.ts --reporter=dot`：7 passed。
- `npm run typecheck`：通过。
- `node --test dist/node-tests/tests/chinese-copy.test.js`：2 passed。
- `py -3.13 -m pytest -q --confcutdir=tests/i18n tests/i18n/test_backend_messages.py tests/i18n/test_cli_messages.py`：4 passed。
- `py -3.13 -m pytest -q --confcutdir=tests/capabilities tests/capabilities/test_all_status_locale_pairs.py tests/capabilities/test_status_i18n_consistency.py`：4 passed。
- `py_compile`：所有变更 Python 文件通过。

## 边界与待03复核

- 当前机器原始 Python 环境缺少完整项目依赖；CLI `Typer CliRunner` 和真实 API 路由 smoke 未执行到业务层，缺失依赖属于环境门禁，不是静态实现失败。不要把本交接当在线 API/模型/付费许可签收。
- 没有创建真实许可、切换付费模型、启动真实模型或运行质量集；后端 HTTP handler 需要03在完整隔离依赖环境做中英文请求级验收。
- strict audit 的 13 个命中保留在 allowlist：邮箱、URL/路径、模型/API 示例、`SOUL.md`、`L3`、`Redis`、`px/MB` 和数学/排版符号。

## 保全核对

- 未修改 `.env`、`package-lock.json`/其他锁文件、`.next`/构建产物或 `.codegraph/codegraph.db`。
- 未代勾03验收、用户参数批准或04提交/上游合并；请01安排03在隔离完整依赖环境复跑真实 API 中文/英文响应，并决定是否放行后端接入。

复跑入口：先在隔离完整依赖环境运行上面的 Python pytest 命令，再执行 Web parity/audit/typecheck；API 请求应覆盖已登记固定 detail 的中英文语言设置和原始 status/headers/字段稳定性。
