# 全中文本地化 FCL-03 CLI r2 修复交接（02）

日期：2026-10-03  
基线：`ef2d9e5c3c99fd073742c5aadc2bb9584b1e503b`，分支 `codex/ui-hallmark-desktop`

## 本轮修复

- 针对 03 报告的 FCL-03-CLI-002：为 `skill`/`skills` 的 login、logout、update callback docstring 和参数 help 增加英文显示基线；未修改 `deeptutor_cli/skill.py` 原始文案。两个 alias 的 8 个英文 help 入口均通过无中文检查。
- 针对 FCL-03-CLI-003：`localize_typer_help()` 保存 Typer callback、命令和参数的原始显示文本，每次按目标语言从基线重建；英文分支不再提前返回，支持同一解释器 zh→en 恢复。
- CLI catalog 同时补充 `cli.*` 分组标题的中英文映射，使显式语言渲染不依赖导入时的 settings 状态。
- 保留命令名、选项语法、模型名、路径、URL、技术字段和异常文本；未修改 03 的 QA 报告及其证据文件。

## 验证证据

- `.venv-06\Scripts\python.exe -m pytest -q --confcutdir=tests/cli --basetemp C:\Users\yuqingxiang\Desktop\deeptutor-pytest-tmp tests/cli/test_cli_help_localization.py tests/cli/test_cli_full_help_smoke.py`：`4 passed`。
  - 覆盖 8 个 `skill`/`skills` 英文入口无中文、8 个中文入口含中文。
  - 覆盖同一 app zh→en 回切及完整 77 个 help 入口；两种语言退出码均为 0，英文入口无中文，中文入口含中文。
- `.venv-06\Scripts\python.exe -m pytest -q --confcutdir=tests/i18n --basetemp C:\Users\yuqingxiang\Desktop\deeptutor-pytest-tmp tests/i18n/test_backend_messages.py tests/i18n/test_cli_messages.py`：`4 passed`。
- `.venv-06\Scripts\python.exe -m pytest -q --confcutdir=tests/capabilities --basetemp C:\Users\yuqingxiang\Desktop\deeptutor-pytest-tmp tests/capabilities/test_all_status_locale_pairs.py tests/capabilities/test_status_i18n_consistency.py`：`4 passed`。
- `.venv-06\Scripts\python.exe -m py_compile deeptutor/services/i18n.py deeptutor_cli/main.py`：通过；`git diff --check`：通过。
- `openspec validate full-chinese-localization --type change --strict`：通过；完成后应由 `openspec status` 显示 18/18 tasks。

## 交接边界

- 未启动真实模型、真实 API、付费调用或许可流程；本轮只运行隔离 `.venv-06` 的本地 help、i18n、capability 测试。
- 未代勾 03 独立 QA、用户参数批准或 04 提交/上游合并；请 01 让 03 在当前源码复跑其 77 入口报告，确认 FCL-03-CLI-002/003 关闭。
- 未修改 `.env`、锁文件、构建产物、`.codegraph/codegraph.db` 或 `openspec/qa/full-chinese-localization/qa-r2.md`；未提交、未推送。

复跑入口：执行上面的两组 Python pytest；如需独立命令树输出，使用 `tests/cli/test_cli_full_help_smoke.py`，其固定断言 77 个入口和同进程 zh→en 回切。
