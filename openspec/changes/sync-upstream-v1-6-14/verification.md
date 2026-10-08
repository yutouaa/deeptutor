# 官方 v1.6.14 合并验证

## 版本与授权

- 官方发布：v1.6.14，2026-10-08；目标 `6cf793bd868ba5ecbe64722936d4be8fab5a01df`。
- 原产品：`develop=70b7f0467ef29c68a57a94522883cb755e2d1b2a`；共同祖先、原官方基线为 `f07029cfcf2c8dfccdb671cdfc343db8334f5741`。
- 本轮授权：检查官方更新并合并到本地产品分支。04 独占隔离代码写入，03 在冻结后独立回归，01 维护本记录。
- `main` 已通过 ff-only 同步官方目标；隔离集成路径为 `C:\Users\yuqingxiang\.codex\worktrees\upstream-v1-6-14\deeptutor`，分支 `sync/upstream-v1.6.14`。

## 合并与回归

冻结集成提交：`8cdfeda43f3a180ab4d3a3cfe53b596369549729`，标题“merge: 合并 DeepTutor v1.6.14 并保留中文产品能力”；两父提交分别为原产品 `70b7f046` 和官方目标 `6cf793bd`。04 已释放源码写入窗口，03 独立回归期间业务源码冻结。

12 个实际冲突的处理：

- Watching capability 遵从官方退役，视频归入 Reading；旧本地提示测试改为验证 Reading，未恢复旧模块。
- 注册器、内置工具和 CLI 保留官方新增行为与中文提示；新增 plugin/config 命令帮助已接入中文，递归 CLI 测试覆盖新的完整命令树。
- 六种 `app.json` 采用三方按键合并；保留两侧独有键，同键异值冲突为零。
- 视觉资产支持 MinerU 嵌套相对路径，保留官方新增 kind、section、table 元数据；RAG 精确视觉入口保留中文输出、模型图像交付和权限边界。
- 从合并后实际后端导出 schema，再生成前端 TS；角色枚举使用中央 `VALID_ROLES`，唯一管理员及管理员删除/降级保护继续保留。另有 11 个 Pydantic 文件字段由 `format` 规范化为 `contentMediaType` 的导出差异。

开发自测：04 必要整合回归 44 项通过；嵌套图片元数据、中文精确视觉各 1 项通过；TypeScript、i18n、差异检查通过。完整视觉套件首轮 14 项通过、2 项环境失败（Windows 符号链接权限、隔离配置缺失），不记为全绿。

03 首轮独立回归（冻结 `8cdfeda4`，确认实际导入的六个关键模块均来自候选目录）：

| 范围 | 实测结果 |
| --- | --- |
| 角色、唯一管理员、授权与模型归属 | 137 通过 |
| Persona | 19 通过 |
| 中文内部提示、状态文案、完整已注册 CLI 中英文帮助 | 84 通过，1 个原产品已有的波兰语缺键失败 |
| 续流、回合持久化与 WebSocket | 短临时目录复跑 134 通过、1 个 POSIX 文件权限用例跳过 |
| LightRAG 入口、视觉资产与原始图表检索 | 95 通过、3 个符号链接权限失败、21 个缺依赖跳过 |
| 前端契约、i18n、TypeScript | 通过，中文 4038/4038 |
| 定向 Vitest | 7 文件、59 通过 |
| 前端 ESLint | 0 错误、50 警告 |
| 前端生产构建 | 通过 |
| 完整 Node 树 | 1308 通过，1 个原产品已有的五列表格静态断言失败 |

两个原产品已有的缺口修复为 `00dcca071c0ae1830079d88b54049f514a1edbb6`，标题“fix: 补齐波兰语模型提示并更新管理员表格测试”。只改 `web/locales/pl/app.json`（仍使用的 `an LLM model` → `model LLM`）和 `web/tests/admin-user-batches.test.ts`（已批准的学生表含授权摘要和选择列，空状态为六列）。业务表格未修改。

03 在新冻结提交 `00dcca07` 限定复验：Polish pytest 14 通过；六种 locale JSON 语法通过；中文/波兰语 i18n 均 4038/4038；完整重编译 Node 树 1309/1309 通过，无失败或跳过。新提交未修改后端和业务组件，未重复后端、Vitest 或生产构建。源码窗口已释放，候选工作区干净。

复现范围：

- 由 `.venv-06/Scripts/python.exe -m pytest` 运行；显式 `PYTHONPATH` 指向冻结候选，独立 `DEEPTUTOR_HOME` 使用仓库默认配置模板，不读取真实用户配置。较深临时目录会触发 Windows 路径长度限制，回合测试改用 `$env:TEMP/q314t`。
- 身份：`tests/multi_user/{test_role_normalization,test_admin_role_contract,test_env_bootstrap_admin,test_grants_and_settings,test_learning_surface_map,test_owner_bound_models}.py`。
- 汉化：`tests/i18n`、`tests/cli/{test_cli_help_localization,test_cli_full_help_smoke}.py`、`tests/services/prompt/test_internal_localization.py`、`tests/capabilities/test_status_i18n_consistency.py`、`tests/agents/chat/{test_language_prompts,test_prompt_identity,test_workspace_system_note}.py`。
- Persona：`tests/services/persona/test_persona_service.py`、`tests/api/test_personas_router.py`。
- 回合：`tests/services/session/{test_turn_runtime,test_turn_runtime_subscribe,test_turn_runtime_title,test_turn_repository,test_turn_event_flush}.py`、`tests/app/test_turn_application_service.py`、`tests/api/test_unified_ws_turn_runtime.py`。
- RAG：`tests/services/rag/{test_visual_assets,test_lightrag_pipeline,test_lightrag_ingress,test_source_visual_grounding,test_lightrag_workspace_meta}.py`。
- 前端在 `web` 运行 `npm run contracts:check`、`npm run i18n:check`、`npm run typecheck`、`npm run test:node`、`npm run lint`、`npm run build`；定向 Vitest 覆盖续流、视觉来源、回复语言与 i18n。

本机原始命令、JUnit XML、日志和复验 JSON 在 `C:\Users\yuqingxiang\AppData\Local\Temp\deeptutor-qa03-upstream-v1614-8cdfeda4`，入口 `manifest.json`、`retest-00dcca07.json`；这些临时验证产物未提交到 Git。

## 环境与验证边界

- Python 使用仓库专用 `.venv-06`，Python 3.13.7；官方新增 `packaging>=24.2`，已安装 26.3。旧开发扫描工具 `safety 2.3.5` 要求 `packaging<22`，其依赖冲突仍存在，未以该工具出具扫描结论。
- Node 24.20.0，复用现有前端依赖；官方未改 `web/package.json` 与锁文件。
- native LightRAG 与 `pymupdf4llm` 未安装，分别跳过 19 和 2 项；另有 1 项 POSIX 权限跳过。Ruff 未安装，Python lint 未运行。
- `test_bundle_payload_rejects_a_symlinked_parent`、`test_source_and_assets_reject_links`、`test_source_access_is_bounded_to_managed_kb` 在创建测试符号链接时均触发 `WinError 1314`，未执行到产品断言；未削弱安全检查或修改用例为跳过。这三项仍需具有符号链接权限的环境验证。
- 回合首轮出现三个 `WinError 206` 和一项多进程互斥失败；短路径复跑全部 134 项通过，多进程失败未复现，首轮 XML 保留。前端构建期间生成的 `next-env` 曾干扰并行 Node 检查；构建自动恢复后完整 Node 复跑通过，未遗留源码变化。
- 仅使用合成资料、fixture/mock 和本地离线契约验证；没有真实模型、在线供应商 API、真实浏览器、真机或学生试用结论。开发自测与独立 QA 分别记账，不构成逐题图片完整性或教学质量签收。
- 本轮不推送、不更新 production、不部署、不迁移真实运行数据或重索引。官方旧 Watching 数据在未来运行时通过 Reading 兼容迁移；旧知识库若需新增提取图表能力，需另行安排解析与索引。

## 本地交付

Desktop 主仓库 `develop` 已以 ff-only 从 `70b7f046` 更新至验收代码 `00dcca07`，`main` 与官方 `6cf793bd` 一致。旧产品和官方目标均为验收代码的祖先，9 个二开提交的历史继续保留。本记录和全部完成的 OpenSpec 任务随独立中文文档提交保存，文档提交不改变已验证的业务代码。

合并、限定修复和 OpenSpec 记录均为本地提交；没有推送到 `origin`，没有创建或更新本地不存在的 `production` 引用，没有服务器发布结论。
