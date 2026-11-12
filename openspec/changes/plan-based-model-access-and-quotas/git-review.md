# Git 只读预核记录

- 日期：2026-10-15（Asia/Tokyo）。
- 本轮唯一写入文件：`openspec/changes/plan-based-model-access-and-quotas/git-review.md`。
- 性质：实施期间的未提交工作树预核，不是冻结候选签名、独立验收结论或提交授权。清单是本轮读取时的观察值，02可变源码和后续修复必须在01明确冻结后重查。
- 依据：当前 AGENTS/RTK、本 change proposal/design/三个 spec/tasks、`implementation-files.md`、`execution-management.md` 及新出现的开发交接；采用 OpenSpec explore 只读调查并记录已授权范围。未修改规划、任务勾选、源码、测试、ignore、Git配置或暂存区。

## 仓库、引用和工作树

- 仓库：`C:/Users/yuqingxiang/Desktop/deeptutor`。
- 分支：`feature/plan-based-model-access-and-quotas`。
- HEAD 与 develop：`e2857e486ac1982ccd77537bbe14d7c275607053`，相对 develop 为0/0；本轮实施尚未形成新提交。
- main：`6cf793bd868ba5ecbe64722936d4be8fab5a01df`。
- origin/develop：`0483498ae5b82d4fe5cba2c08cf864d4e3f2b71c`；origin/main、origin/production：`456f9c24226e008f1ff07a7e3455d7b4d39f6221`。本轮未fetch，不将本地远端跟踪值称为在线最新。
- 没有本地 production 分支；远端生产引用保持只读。
- index 无暂存差异。预核开始时 index SHA256：`52d61eaf42c680a394e93bcf9e6490f666efab4107eb018121b72892493525db`，用于核对本窗口未改变索引，不是源码候选签名。
- 主仓库之外的三个历史工作树仅核对注册列表，没有写入、切换或归档：

| 路径 | 分支 | HEAD |
| --- | --- | --- |
| C:/Users/yuqingxiang/.codex/worktrees/bccf/deeptutor | sync/upstream-v1.6.13 | edbc4ca4717be123552e6b15239b4b36c06390bb |
| C:/Users/yuqingxiang/.codex/worktrees/official-v1-6-13-localized/deeptutor | sync/product-fixes-v1.6.13 | da2dc679e3ee95e58a24b342739175d7dc699c7c |
| C:/Users/yuqingxiang/.codex/worktrees/upstream-v1-6-14/deeptutor | sync/upstream-v1.6.14 | 00dcca071c0ae1830079d88b54049f514a1edbb6 |

## 路径预核结论

- 读取时：175 个 tracked 文件修改；27 个新增业务源码/测试；19 个未跟踪 OpenSpec 文档，其中本 change 12 个、旧 change 7 个。除此没有正常未跟踪项。本记录写入后本 change 新增第13份文档。
- manifest 提取263个批准源码/测试路径，逐一比对175个 tracked 修改与27个新增业务文件，未发现未准路径。
- 01后补准的 identity、admin role测试、恢复入口、Partner直聊/群、建议入口、四份契约和德语/波兰语目录等均在实际 manifest；没有将它们误判为越界，也不将“路径批准”当作文件内全部语义通过。
- 原始 tracked diff 统计：175 files changed, 9664 insertions(+), 3328 deletions(-)，不含未跟踪新文件；不是未来提交统计。
- `git diff --check` 返回0，只有24条CRLF/LF转换提示，没有空白错误；本轮没有格式化文件。未跟踪文件不会被此命令覆盖，终核必须另查。
- `.codegraph/` 实查不存在；不创建或更新索引，不提交历史索引，也不将无索引视为验收缺陷。

## 敏感及生成物边界

| 检查项 | 当前正常 tracked/untracked Git 清单结果 |
| --- | --- |
| 依赖声明和 lock | 未见 pyproject、requirements、package.json 或各类 lock 修改/新增 |
| 全局样式 | 未见 globals.css、tokens.css 或全局字体文件修改/新增 |
| env/密钥和运行数据 | 未见 .env 类文件、主 data、运行SQLite/DB、缓存、node_modules、截图、日志、PID混入 |
| JSON | 仅 web/contracts/schema/openapi.json、web/contracts/schema/turn-protocol.json 与 en/zh/de/pl 的 app.json；均有批准路径，不能与临时运行JSON一概删除 |
| 旧 change | admin-managed-model-service-config 七份未跟踪文档原样保留，不默认纳入本 change 的未来提交 |
| 自产临时目录 | .artifacts/02-plans 的13份文件均为 plans.sqlite3，逐文件 git check-ignore -v 返回 .gitignore:271:*.sqlite3；目录本身不是可据以扩张的全量忽略/删除规则 |

本轮只核对候选路径、忽略规则和Git状态，没有打开 env、真实Key、运行数据库内容，也未做全库密钥扫描；“未混入正常状态”不等于已经完成密钥链或生产安全认证。

自产13文件的归档 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/a-61923c75/owned-pre-runtime.zip` 和 `archive.json` 均存在；CRC/SHA通过是02交接报告的结果，本轮未重新验证压缩包内容。自动审批已拒绝该目录的精确删除，原文为 `blocked by policy`，没有更具体原因；保留原目录与归档，不换工具、不重试清理、不扩大到其他ignored文件。

## OpenSpec、截图和证据边界

- OpenSpec status 中 planning artifacts 为done，仅表示规划齐全；list显示本 change 为25/28、in-progress，tasks 6.2–6.4仍待独立QA和01收束。本轮未代02/03勾任务。
- 新读取的 implementation-handoff 自报02开发完成/释放，且有开发自测、真实本机进程/SQLite/构建与受控fixture摘要；01本轮派工仍明确“未release/freeze”，所以记录该差异并等待01明确接收，不据交接措辞自行冻结或开后续写窗。
- 开发报告的测试数字有交集，不累加；本轮没有复跑或独立验证自测、build、真实API、真实浏览器、真实provider结果，不将开发交接当作03签收。
- 截图及中文索引应继续位于仓外 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/`；目录和 `中文索引.md` 实查存在。截图、运行清单、JSONL、DB及原件不进入本轮代码候选。AFTER产物仍需01冻结后的授权目录。
- qa-plan提及的 `qa-before/plan-coverage-manifest-v2.json` 在本轮精确路径检查时不存在；不能将未来覆盖映射文字当作已交付证据，交03/01在正式验收前核实。未改、补造或删除任何证据。
- 本轮仅核对仓外索引位置，没有逐张重算截图SHA、去重映射或签署48张完成；正式终核需将同条件BEFORE/AFTER、失败/修复图、去重引用、BUILD_ID、源/资源SHA和candidate manifest逐项对应。

## 建议的完整中文提交说明（仅草案）

正式QA通过且01另行开放版本提交窗口后，按实际冻结范围形成一个阶段提交，避免连续仅汇总状态的碎片文档提交。建议：

~~~text
feat(plans)!: 实现套餐模型权限与点数结算

新增版本化套餐与加油包权益、后台幂等开通及升级，统一整数点数预占、逐次调用结算和可信证据恢复。
接入聊天、辅助与后台模型调用的可信扣额账号，保留未知执行的原操作及预占，限制学生配置和不可可靠计量路径。
复用原管理布局、模型菜单及用量页展示套餐和分账状态，补齐相关测试、批准契约和中英德波语言目录。
随实现整理本change的必要规划、交接、独立验收和Git证据；具体结果以最终冻结清单为准。

BREAKING CHANGE: 学生的新收费模型调用改由有效套餐与可预占额度决定；旧模型授权和个人凭据不自动扩展套餐权益，已有内容与历史数据保留。
~~~

未来候选范围：本清单内的实际源码/测试、四份已批准契约、四语目录与本 change 必要文档；旧 admin-managed change、主data/账库、env/凭据、仓外截图日志/归档、临时目录不默认包含。没有执行stage、commit、push、fetch、merge、reset、clean、分支切换或部署。

## 待01冻结及最终QA后复查

新增用户要求：统一人民币 CNY。07报告与02币种入口只读清单仍在调整，尚未形成经01补准的最终文件范围；本预核路径统计和提交说明不代表该要求已经实施完成。后续以01更新的 manifest/协调记录为准，再核对必要CNY路径、金额单位与历史金额兼容。04不修改币种源码、规划或历史金额；没有新增Git提交、真实消费或冻结授权。

1. 取得01明确冻结清单，重新核对branch/HEAD/index/refs、所有tracked和批准new路径及字节SHA，列出任何漂移；不能只用git archive HEAD遗漏未提交实现。
2. 对最终业务入口、身份/收费边界和旧失败由03独立验收；确认服务端receipt及pending真实故障恢复、跨进程同库/ACL、原operation、桌面四主题/键盘证据。真实模型可靠计量/费用仍待单独授权。
3. 校验四份生成契约和源码一致、locale占位符、无依赖/lock/globalCSS/env/data意外变化；未跟踪文档空白/链接须另查，Git tracked diff通过不能覆盖这些文件。
4. 核对仓外图片索引、有效SHA、去重与失败/修复引用，特别补核所述v2覆盖清单；外部证据存在不等于独立验收通过。
5. 维持旧change和自产13文件保全；自动审批拒绝不绕过，不能将保留ignored文件视为可删或必须提交。
6. 对实际将暂存的精确文件名单取得提交窗口；未来提交/推送/production/部署各按具体授权执行，本记录不授权这些操作。

## 实际 tracked 修改清单（175）

- `deeptutor/agents/loop/agent_loop.py`
- `deeptutor/agents/loop/pipeline.py`
- `deeptutor/api/contracts/turn_protocol.py`
- `deeptutor/api/main.py`
- `deeptutor/api/routers/auth.py`
- `deeptutor/api/routers/capabilities_settings.py`
- `deeptutor/api/routers/co_writer.py`
- `deeptutor/api/routers/dashboard.py`
- `deeptutor/api/routers/knowledge.py`
- `deeptutor/api/routers/memory.py`
- `deeptutor/api/routers/multi_user.py`
- `deeptutor/api/routers/partner_groups.py`
- `deeptutor/api/routers/partners.py`
- `deeptutor/api/routers/reading_extensions.py`
- `deeptutor/api/routers/settings.py`
- `deeptutor/api/routers/space_cli_apps.py`
- `deeptutor/api/routers/space_mcp.py`
- `deeptutor/api/routers/subagents.py`
- `deeptutor/api/routers/system.py`
- `deeptutor/api/routers/unified_ws.py`
- `deeptutor/app/service.py`
- `deeptutor/capabilities/setup/access.py`
- `deeptutor/capabilities/setup/binding.py`
- `deeptutor/capabilities/setup/capability.py`
- `deeptutor/capabilities/setup/tools.py`
- `deeptutor/capabilities/subagent/tools.py`
- `deeptutor/multi_user/grants.py`
- `deeptutor/multi_user/identity.py`
- `deeptutor/multi_user/model_access.py`
- `deeptutor/multi_user/personal_models.py`
- `deeptutor/runtime/agentic/client.py`
- `deeptutor/runtime/agentic/labeled_step.py`
- `deeptutor/runtime/coordination/recovery.py`
- `deeptutor/services/codex_auth/service.py`
- `deeptutor/services/config/provider_runtime.py`
- `deeptutor/services/cron/executor.py`
- `deeptutor/services/cron/service.py`
- `deeptutor/services/llm/config.py`
- `deeptutor/services/llm/factory.py`
- `deeptutor/services/llm/metrics.py`
- `deeptutor/services/llm/provider_core/anthropic_provider.py`
- `deeptutor/services/llm/provider_core/azure_openai_provider.py`
- `deeptutor/services/llm/provider_core/base.py`
- `deeptutor/services/llm/provider_core/codebuddy_http_provider.py`
- `deeptutor/services/llm/provider_core/codebuddy_provider.py`
- `deeptutor/services/llm/provider_core/github_copilot_provider.py`
- `deeptutor/services/llm/provider_core/openai_codex_provider.py`
- `deeptutor/services/llm/provider_core/openai_compat_provider.py`
- `deeptutor/services/llm/provider_factory.py`
- `deeptutor/services/mcp/manager.py`
- `deeptutor/services/mcp/oauth.py`
- `deeptutor/services/memory/consolidator/modes/_runtime.py`
- `deeptutor/services/memory/consolidator/modes/audit.py`
- `deeptutor/services/memory/consolidator/modes/dedup.py`
- `deeptutor/services/memory/consolidator/modes/update.py`
- `deeptutor/services/memory/consolidator/runs.py`
- `deeptutor/services/model_selection/runtime.py`
- `deeptutor/services/model_selection/tasks.py`
- `deeptutor/services/partner_groups/manager.py`
- `deeptutor/services/partners/commands.py`
- `deeptutor/services/partners/manager.py`
- `deeptutor/services/partners/runtime.py`
- `deeptutor/services/rag/pipelines/graphrag/completion_adapter.py`
- `deeptutor/services/search/__init__.py`
- `deeptutor/services/search/providers/doubao.py`
- `deeptutor/services/search/providers/perplexity.py`
- `deeptutor/services/session/sqlite_store.py`
- `deeptutor/services/session/turns/executor.py`
- `deeptutor/services/session/turns/request_preparer.py`
- `deeptutor/services/subagent/partner.py`
- `deeptutor/services/subagent/partner_group.py`
- `deeptutor/services/suggestions.py`
- `deeptutor/tools/builtin/__init__.py`
- `tests/api/routers/test_co_writer_contract.py`
- `tests/api/test_co_writer.py`
- `tests/api/test_codex_oauth_scope.py`
- `tests/api/test_memory_router_contract.py`
- `tests/api/test_partner_groups_router.py`
- `tests/api/test_partners_router.py`
- `tests/api/test_settings_router.py`
- `tests/api/test_space_cli_apps.py`
- `tests/api/test_subagents_router.py`
- `tests/app/test_multiworker_turn_application.py`
- `tests/app/test_turn_application_service.py`
- `tests/capabilities/test_setup_capability.py`
- `tests/capabilities/test_subagent_capability.py`
- `tests/conftest.py`
- `tests/multi_user/test_admin_role_contract.py`
- `tests/multi_user/test_grants_and_settings.py`
- `tests/multi_user/test_personal_codex_models.py`
- `tests/runtime/coordination/test_journal_recovery.py`
- `tests/services/codex_auth/test_service.py`
- `tests/services/cron/test_cron_tool.py`
- `tests/services/llm/test_openai_compat_wire_api.py`
- `tests/services/llm/test_openai_http_client.py`
- `tests/services/mcp/test_call_failures.py`
- `tests/services/mcp/test_manager_scopes.py`
- `tests/services/mcp/test_oauth.py`
- `tests/services/mcp/test_progress_reporting.py`
- `tests/services/memory/test_runs.py`
- `tests/services/partner_groups/test_manager.py`
- `tests/services/partners/test_channel_links.py`
- `tests/services/partners/test_partner_model_commands.py`
- `tests/services/partners/test_partner_runtime.py`
- `tests/services/rag/test_graphrag_completion_adapter.py`
- `tests/services/search/test_search_providers.py`
- `tests/services/search/test_web_search_runtime.py`
- `tests/services/session/test_regenerate.py`
- `tests/services/session/test_sqlite_store.py`
- `tests/services/test_suggestions.py`
- `web/app/(workspace)/partners/new/page.tsx`
- `web/components/access/CapabilityAccessContext.tsx`
- `web/components/admin/AdminShell.tsx`
- `web/components/agents/ConnectedAgents.tsx`
- `web/components/chat/home/ChatComposer.tsx`
- `web/components/chat/home/ModelSelector.tsx`
- `web/components/chat/home/SetupCredentialCard.tsx`
- `web/components/chat/home/StarterSuggestions.tsx`
- `web/components/knowledge/CreateKbModal.tsx`
- `web/components/knowledge/KbIndexVersionsSection.tsx`
- `web/components/knowledge/KnowledgePage.tsx`
- `web/components/memory/MemoryRunPanel.tsx`
- `web/components/memory/useMemoryRun.ts`
- `web/components/partners/PartnerChat.tsx`
- `web/components/partners/PartnerConfigure.tsx`
- `web/components/partners/PartnerModelPicker.tsx`
- `web/components/partners/PartnerModelSelect.tsx`
- `web/components/partners/group/PartnerGroupChat.tsx`
- `web/components/partners/group/useGroupSession.ts`
- `web/components/settings/SettingsPageContent.tsx`
- `web/components/space/McpStoreSection.tsx`
- `web/components/space/SpaceDashboard.tsx`
- `web/contracts/generated/api.ts`
- `web/contracts/generated/turn-protocol.ts`
- `web/contracts/parse/turn-command.ts`
- `web/contracts/schema/openapi.json`
- `web/contracts/schema/turn-protocol.json`
- `web/features/chat/ChatStateAdapter.tsx`
- `web/features/chat/components/ChatWorkspace.tsx`
- `web/features/co-writer/components/CoWriterWorkspace.tsx`
- `web/features/knowledge/api/client.ts`
- `web/features/knowledge/components/engines/EngineDetail.tsx`
- `web/features/multi-user/components/GrantEditor.tsx`
- `web/features/settings/navigation/settings-nav.ts`
- `web/features/settings/navigation/settings-pages.ts`
- `web/features/settings/sections/UsageSettingsSection.tsx`
- `web/features/settings/store/SettingsStore.tsx`
- `web/hooks/useKnowledgeBases.ts`
- `web/lib/llm-options-state.ts`
- `web/lib/partner-groups-api.ts`
- `web/locales/de/app.json`
- `web/locales/en/app.json`
- `web/locales/pl/app.json`
- `web/locales/zh/app.json`
- `web/tests/chat-failed-submission-recovery.spec.tsx`
- `web/tests/chat/ChatWorkspace.smoke.spec.tsx`
- `web/tests/co-writer-model-selection.spec.tsx`
- `web/tests/composer-draft-restore-failure.spec.tsx`
- `web/tests/consultation-sidebar.spec.tsx`
- `web/tests/kb-embedding-binding.spec.tsx`
- `web/tests/lightrag-lifecycle.spec.tsx`
- `web/tests/llm-options-state.test.ts`
- `web/tests/model-settings-store.spec.tsx`
- `web/tests/model-settings-workflow.spec.tsx`
- `web/tests/partner-chat-continuity.spec.tsx`
- `web/tests/partner-direct-chat.test.ts`
- `web/tests/provider-registry-workflow.spec.tsx`
- `web/tests/settings-service-preview.spec.tsx`
- `web/tests/settings-unified-draft.spec.tsx`
- `web/tests/sidebar-lazy-history.spec.tsx`
- `web/tests/starter-suggestions.spec.tsx`
- `web/tests/subagent-grok-settings.spec.tsx`
- `web/tests/subagent-settings-apply.spec.tsx`
- `web/tests/usage-statistics.spec.tsx`
- `web/tests/voice-settings.spec.tsx`

## 实际新增业务源码与测试（27）

- `deeptutor/api/routers/plans.py`
- `deeptutor/services/plans/__init__.py`
- `deeptutor/services/plans/access.py`
- `deeptutor/services/plans/contracts.py`
- `deeptutor/services/plans/points.py`
- `deeptutor/services/plans/store.py`
- `tests/api/test_plan_configuration_access.py`
- `tests/api/test_plans.py`
- `tests/services/cron/test_cron_executor.py`
- `tests/services/plans/conftest.py`
- `tests/services/plans/test_access.py`
- `tests/services/plans/test_attempts.py`
- `tests/services/plans/test_call_wiring.py`
- `tests/services/plans/test_points.py`
- `web/app/(admin)/admin/plans/page.tsx`
- `web/features/plans/MyPlanSection.tsx`
- `web/features/plans/PlansWorkspace.tsx`
- `web/features/plans/api.ts`
- `web/features/plans/types.ts`
- `web/tests/knowledge-plan-access.test.ts`
- `web/tests/memory-run-operation.spec.tsx`
- `web/tests/my-plan.spec.tsx`
- `web/tests/partner-group-operation.spec.tsx`
- `web/tests/partners-plan-selection.spec.tsx`
- `web/tests/plan-admission.spec.tsx`
- `web/tests/plans-api.test.ts`
- `web/tests/plans-workspace.spec.tsx`

## 实际未跟踪文档清单（写本记录前19）

- `openspec/changes/admin-managed-model-service-config/.openspec.yaml`
- `openspec/changes/admin-managed-model-service-config/design.md`
- `openspec/changes/admin-managed-model-service-config/proposal.md`
- `openspec/changes/admin-managed-model-service-config/specs/admin-managed-service-configuration/spec.md`
- `openspec/changes/admin-managed-model-service-config/specs/managed-config-desktop-ui/spec.md`
- `openspec/changes/admin-managed-model-service-config/specs/student-assigned-default-model/spec.md`
- `openspec/changes/admin-managed-model-service-config/tasks.md`
- `openspec/changes/plan-based-model-access-and-quotas/.openspec.yaml`
- `openspec/changes/plan-based-model-access-and-quotas/design.md`
- `openspec/changes/plan-based-model-access-and-quotas/execution-management.md`
- `openspec/changes/plan-based-model-access-and-quotas/implementation-files.md`
- `openspec/changes/plan-based-model-access-and-quotas/implementation-handoff.md`
- `openspec/changes/plan-based-model-access-and-quotas/proposal.md`
- `openspec/changes/plan-based-model-access-and-quotas/qa-plan.md`
- `openspec/changes/plan-based-model-access-and-quotas/real-provider-calibration-proposal.md`
- `openspec/changes/plan-based-model-access-and-quotas/specs/llm-points-accounting/spec.md`
- `openspec/changes/plan-based-model-access-and-quotas/specs/plan-access-desktop-ui/spec.md`
- `openspec/changes/plan-based-model-access-and-quotas/specs/plan-based-model-access/spec.md`
- `openspec/changes/plan-based-model-access-and-quotas/tasks.md`


## 2026-11-12 官方 v1.7.2 同步窗口

本节是 04 的当前 Git 交接；上文历史预核不代表本次合并或独立 QA 已通过。01 本轮授权 fetch、官方 main 的 ff-only 更新、独立候选分支及本地合并提交；没有 push、部署或真实模型/API 授权。

- 原产品分支：`feature/plan-based-model-access-and-quotas`；原始及当前分支引用均为 `a61616fca70332551622c9baf928f16fafb4f5ba`，开始时工作区干净。
- 远端实查：origin=`git@github.com:yutouaa/deeptutor.git`；upstream=`https://github.com/HKUDS/DeepTutor.git`。本轮已 `fetch upstream --tags`，官方在线 HEAD 指向 `refs/heads/main`。
- 官方目标：`60fb3bdfddb30b7740c7ce3bd9b28d908f2af6db`，发布提交日期 2026-11-06，源码版本及标签均为 `v1.7.2`。annotated tag 对象为 `9dbbceec99d34ee2baab1d6a40b2ef590c342d9e`，其 peeled commit 为上述目标；不把 tag 对象当合并提交。
- 官方共同基线及更新前 main：`1ea7df155447f4caf0e3abc86b3ff5395479cd4a`。祖先检查通过，左右分叉为 `0/651`；已在 main 执行 `merge --ff-only` 更新至目标。没有移动 develop；本地不存在 production 分支，没有创建它。
- 本次候选分支：`sync/upstream-v1.7.2-20261112`，从原产品 HEAD 创建；执行 `merge --no-ff --no-commit 60fb3bdfddb30b7740c7ce3bd9b28d908f2af6db` 后出现 **20 文件、42 冲突块**。当前候选 HEAD 仍是原产品提交，`MERGE_HEAD` 为官方目标，尚无候选 merge SHA；保留三方 index 和 merge state，不选择整段 ours/theirs、不替 02 解源码冲突。
- 官方增量：651 个提交、838 个文件，+92857/-11844；与本地改动交叠 95 文件。新增桌面壳、creation drafts、朗读/模型发现/新 provider、task model 修复路径、reasoning recovery，以及会话和图片检索修复；详见仓外报告。

### 处理顺序与语义约束

1. 02 在现有 merge state 中逐文件处理后端、注册表、前端、测试冲突。保留本地 CNY/冻结价格与 N、套餐 admission、可信账号、operation/receipt 恢复、中文化、图片 provenance、原版 UI，以及 APT/PIP/npm/Rustup 镜像和官方回退。Docker 将官方 ffmpeg 纳入镜像与回退两套安装，同时保留新版 Node pin 和 HOME。
2. 两个生成契约文件先不手工择边；后端源冲突解决后，重新导出 OpenAPI 并 generate/check TypeScript，课程、plans/pricing、operation 和官方 creation 等接口均须保留。
3. 文本无冲突不代表语义已兼容：重点核查 Claude Code SDK 的学生副作用前门禁、task model 的套餐身份/权限、reasoning recovery 新输出硬界逐 attempt 预占，以及未确认 submission 原 ID/原请求重放与用户显式新执行的区别。推荐处理是待 02/03 复核的建议，非已经实施或通过。
4. 02 完成并释放后由 01 冻结候选，03 独立 QA；通过后另开 04 窗口完成候选提交/复核，才允许将原产品分支 ff-only 到候选。此窗口没有新增 push 授权。

### 当前验证及门禁

Git 对象连通性检查、已暂存自动合并部分的 `git diff --cached --check`、OpenSpec strict validate 通过；已知 20 冲突文件之外的变更源码未发现额外行首冲突标记。完整工作树 `git diff --check` 因保留冲突标记返回 2，不能报告为通过；类型、测试、契约生成、构建、浏览器均未运行。套餐 store/router/UI 专属路径相对原产品的暂存差异为空，但新调用方仍需回归。

`tasks.md` 仍为 33/39；6.2、6.3、7.4、7.5、7.6、8.5 未勾选，`quality_approved=false`，不归档 Phase3。没有读写密钥/运行数据，没有安装依赖，没有 push/部署/reset/clean。`docs/` 和 `.agents/` 继续 ignored 且本地保留；`.codegraph/` 不存在，没有新建索引。

完整报告与逐文件冲突 patch/三方对象、依赖迁移和回归建议：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/upstream-sync-20261112/git/report.md`、`report.json`、`conflicts.json`。04 在本轮交回后释放 Git/源码窗口，允许 01 派 02 处理上述冲突；03 与产品快进仍待后续窗口。
