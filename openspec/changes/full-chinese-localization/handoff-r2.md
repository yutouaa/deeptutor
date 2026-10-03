# 全中文本地化 FCL-03 CLI 修复交接（02）

日期：2026-10-03  
基线：`ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b`，分支 `codex/ui-hallmark-desktop`

## 本轮完成

- 修复 `FCL-03-CLI-001`：`deeptutor/services/i18n.py` 新增集中式 Typer help 本地化，复用现有语言解析和消息表，覆盖 root、13 个分组（含 `skill`/`skills` alias）及 57 个唯一 command/callback。
- 覆盖命令 docstring、分组 callback、子命令、`Argument`/`Option` help；多行 docstring 的尾部换行保持不变。
- `deeptutor_cli/main.py` 将本地化调用移到所有 root 命令注册完成后，避免遗漏 `run`、`start`、`stop`、`serve`；`registered_callback` 也会被处理。
- 中文映射保留命令名、选项语法、模型名、路径、URL、`SKILL.md`、`L3` 等技术标识和异常文本；`en` 语言保持英文原文。
- 新增 `tests/cli/test_cli_help_localization.py` 与 `tests/cli/test_cli_full_help_smoke.py`，后者递归枚举整个注册命令树并逐个执行中英文 `--help`。

## 验证

- `.venv-06\Scripts\python.exe -m pytest -q --confcutdir=tests/cli --basetemp C:\Users\yuqingxiang\Desktop\deeptutor-pytest-tmp tests/cli/test_cli_help_localization.py tests/cli/test_cli_full_help_smoke.py`：`3 passed`。
- `.venv-06\Scripts\python.exe -m pytest -q --confcutdir=tests/i18n --basetemp C:\Users\yuqingxiang\Desktop\deeptutor-pytest-tmp tests/i18n/test_backend_messages.py tests/i18n/test_cli_messages.py`：`4 passed`。
- `.venv-06\Scripts\python.exe -m pytest -q --confcutdir=tests/capabilities --basetemp C:\Users\yuqingxiang\Desktop\deeptutor-pytest-tmp tests/capabilities/test_all_status_locale_pairs.py tests/capabilities/test_status_i18n_consistency.py`：`4 passed`。
- `py -3.13 -m py_compile deeptutor/services/i18n.py deeptutor_cli/main.py`：通过；`git diff --check`：通过。
- `openspec status --change full-chinese-localization --json`：15/15 tasks complete；`openspec validate full-chinese-localization --type change --strict`：通过。

## 交接边界

- 未创建真实许可、切换付费模型、启动真实模型、调用真实 API 或运行质量集；本轮只执行隔离 `.venv-06` 的本地 CLI help 和既有 locale 单测。
- 未代勾 03 独立 QA、用户参数批准或 04 提交/上游合并。请 01 将当前工作树交给 03，在与冻结源码一致的完整依赖环境复跑 CLI/API 验收；浏览器、真实 API、真实模型和教学质量仍需独立门禁。
- 未修改 `.env`、锁文件、构建产物或 `.codegraph/codegraph.db`；未提交、未推送。

复跑入口：先执行上述两组 `.venv-06` pytest，再运行 Web `npm run i18n:parity`、`npm run i18n:audit -- --strict`、`npm run typecheck`；CLI 全命令 smoke 为 `tests/cli/test_cli_full_help_smoke.py`。
