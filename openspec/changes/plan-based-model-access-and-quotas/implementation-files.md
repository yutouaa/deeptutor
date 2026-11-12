# 实施文件与可恢复基线

本清单为01批准的02单源码窗口。基线：`feature/plan-based-model-access-and-quotas@e2857e486ac1982ccd77537bbe14d7c275607053`；开工时业务源码无修改，仅两个规划change未跟踪。`.codegraph/`不存在，不创建索引。

可恢复依据为该HEAD及本清单；不执行reset/clean，不删除数据。运行时、auth/grants、积分账及TEMP全部使用隔离目录，06原件不改。真实桌面修改前基线由06/03在固定HEAD环境封存；后端实施不等待该截图，02不代03签浏览器结果。

## 批准文件

### newBackend

- `deeptutor/services/plans/__init__.py`
- `deeptutor/services/plans/store.py`
- `deeptutor/services/plans/points.py`
- `deeptutor/services/plans/access.py`
- `deeptutor/services/plans/contracts.py`
- `deeptutor/api/routers/plans.py`

### core

- `deeptutor/api/main.py`
- `deeptutor/app/service.py`
- `deeptutor/core/turn_request.py`
- `deeptutor/services/session/sqlite_store.py`
- `deeptutor/services/session/protocol.py`
- `deeptutor/services/session/turns/request_preparer.py`
- `deeptutor/services/session/turns/executor.py`
- `deeptutor/services/session/turns/title_service.py`
- `deeptutor/services/session/context_builder.py`
- `deeptutor/api/routers/unified_ws.py`
- `deeptutor/api/contracts/turn_protocol.py`

### access

- `deeptutor/multi_user/model_access.py`
- `deeptutor/multi_user/personal_models.py`
- `deeptutor/multi_user/grants.py`
- `deeptutor/api/routers/auth.py`
- `deeptutor/api/routers/multi_user.py`
- `deeptutor/services/config/provider_runtime.py`
- `deeptutor/services/model_selection/runtime.py`
- `deeptutor/services/model_selection/tasks.py`
- `deeptutor/api/routers/settings.py`
- `deeptutor/api/routers/system.py`
- `deeptutor/api/routers/capabilities_settings.py`
- `deeptutor/api/routers/knowledge.py`
- `deeptutor/api/routers/space_mcp.py`
- `deeptutor/api/routers/space_cli_apps.py`
- `deeptutor/services/mcp/manager.py`
- `deeptutor/services/mcp/oauth.py`
- `deeptutor/services/codex_auth/service.py`
- `deeptutor/capabilities/setup/capability.py`
- `deeptutor/capabilities/setup/binding.py`
- `deeptutor/capabilities/setup/tools.py`
- `deeptutor/tools/builtin/__init__.py`

### llm

- `deeptutor/services/llm/metrics.py`
- `deeptutor/services/llm/factory.py`
- `deeptutor/services/llm/provider_factory.py`
- `deeptutor/services/llm/provider_core/base.py`
- `deeptutor/services/llm/provider_core/openai_compat_provider.py`
- `deeptutor/services/llm/provider_core/anthropic_provider.py`
- `deeptutor/services/llm/provider_core/azure_openai_provider.py`
- `deeptutor/services/llm/request_compat.py`
- `deeptutor/runtime/agentic/client.py`
- `deeptutor/agents/loop/agent_loop.py`

### jobs

- `deeptutor/api/routers/co_writer.py`
- `deeptutor/api/routers/memory.py`
- `deeptutor/services/memory/consolidator/runs.py`
- `deeptutor/services/memory/consolidator/modes/_runtime.py`
- `deeptutor/services/memory/consolidator/modes/audit.py`
- `deeptutor/services/memory/consolidator/modes/update.py`
- `deeptutor/services/memory/consolidator/modes/dedup.py`
- `deeptutor/services/partners/manager.py`
- `deeptutor/services/partners/runtime.py`
- `deeptutor/services/partners/commands.py`
- `deeptutor/api/routers/partners.py`
- `deeptutor/services/subagent/partner.py`
- `deeptutor/services/subagent/partner_group.py`
- `deeptutor/services/partner_groups/manager.py`
- `deeptutor/agents/loop/pipeline.py`
- `deeptutor/services/cron/service.py`
- `deeptutor/services/cron/executor.py`
- `deeptutor/services/suggestions.py`
- `deeptutor/capabilities/subagent/tools.py`
- `deeptutor/api/routers/subagents.py`
- `deeptutor/services/search/providers/perplexity.py`
- `deeptutor/services/search/providers/doubao.py`
- `deeptutor/services/search/__init__.py`
- `deeptutor/services/rag/pipelines/graphrag/completion_adapter.py`
- `deeptutor/api/routers/reading_extensions.py`

### newWeb

- `web/app/(admin)/admin/plans/page.tsx`
- `web/features/plans/api.ts`
- `web/features/plans/types.ts`
- `web/features/plans/PlansWorkspace.tsx`
- `web/features/plans/MyPlanSection.tsx`

### web

- `web/components/admin/AdminShell.tsx`
- `web/features/multi-user/components/GrantEditor.tsx`
- `web/features/multi-user/types.ts`
- `web/features/settings/sections/UsageSettingsSection.tsx`
- `web/lib/llm-options.ts`
- `web/lib/llm-options-state.ts`
- `web/hooks/useLLMOptions.ts`
- `web/components/chat/home/ModelSelector.tsx`
- `web/components/access/CapabilityAccessContext.tsx`
- `web/components/chat/home/ChatComposer.tsx`
- `web/components/chat/home/StandaloneComposer.tsx`
- `web/features/chat/components/ChatWorkspace.tsx`
- `web/features/chat/ChatStateAdapter.tsx`
- `web/contracts/parse/turn-command.ts`
- `web/features/co-writer/components/CoWriterWorkspace.tsx`
- `web/components/memory/MemoryRunPanel.tsx`
- `web/components/memory/useMemoryRun.ts`
- `web/app/(workspace)/partners/new/page.tsx`
- `web/components/partners/PartnerConfigure.tsx`
- `web/features/settings/navigation/settings-nav.ts`
- `web/features/settings/navigation/settings-pages.ts`
- `web/features/settings/store/SettingsStore.tsx`
- `web/components/settings/SettingsPageContent.tsx`
- `web/components/settings/SettingsToolbar.tsx`
- `web/components/settings/SettingsMain.tsx`
- `web/components/knowledge/KnowledgePage.tsx`
- `web/components/knowledge/CreateKbModal.tsx`
- `web/components/knowledge/KbIndexVersionsSection.tsx`
- `web/features/knowledge/components/engines/EngineDetail.tsx`
- `web/components/agents/ConnectedAgents.tsx`
- `web/components/space/SpaceDashboard.tsx`
- `web/components/space/McpStoreSection.tsx`
- `web/components/chat/home/SetupCredentialCard.tsx`
- `web/locales/en/app.json`
- `web/locales/zh/app.json`

### generated

- `web/contracts/schema/openapi.json`
- `web/contracts/schema/turn-protocol.json`
- `web/contracts/generated/api.ts`
- `web/contracts/generated/turn-protocol.ts`

### newTests

- `tests/services/plans/conftest.py`
- `tests/services/plans/test_points.py`
- `tests/services/plans/test_access.py`
- `tests/services/plans/test_attempts.py`
- `tests/services/plans/test_call_wiring.py`
- `tests/api/test_plans.py`
- `tests/api/test_plan_configuration_access.py`
- `web/tests/plans-api.test.ts`
- `web/tests/plans-workspace.spec.tsx`
- `web/tests/my-plan.spec.tsx`
- `web/tests/plan-admission.spec.tsx`
- `web/tests/memory-run-operation.spec.tsx`
- `web/tests/fixtures/plan-access.json`
- `tests/services/cron/test_cron_executor.py`

### backendTests

- `tests/conftest.py`
- `tests/multi_user/conftest.py`
- `tests/app/test_turn_application_service.py`
- `tests/app/test_multiworker_turn_application.py`
- `tests/services/session/test_sqlite_store.py`
- `tests/services/session/test_regenerate.py`
- `tests/services/session/test_turn_runtime_title.py`
- `tests/services/session/test_context_builder.py`
- `tests/services/llm/test_usage_ledger.py`
- `tests/services/llm/test_metrics.py`
- `tests/services/llm/test_key_rotation.py`
- `tests/services/llm/test_factory_provider_exec.py`
- `tests/services/llm/test_provider_retry_classification.py`
- `tests/services/llm/test_responses_input_status_retry.py`
- `tests/services/llm/test_responses_forced_tool_choice.py`
- `tests/services/llm/test_openai_compat_responses_fallback.py`
- `tests/services/llm/test_anthropic_provider_fixes.py`
- `tests/services/llm/test_azure_openai_provider.py`
- `tests/core/test_agentic_client_provider_kwargs.py`
- `tests/core/test_agentic_client_api_format.py`
- `tests/core/test_labeled_step_image_fallback.py`
- `tests/agents/chat/test_agent_loop.py`
- `tests/multi_user/test_grants_and_settings.py`
- `tests/multi_user/test_capability_access.py`
- `tests/multi_user/test_owner_bound_models.py`
- `tests/multi_user/test_personal_codex_models.py`
- `tests/multi_user/test_learning_surface_map.py`
- `tests/multi_user/test_learning_policy_http.py`
- `tests/multi_user/test_settings_status_redaction.py`
- `tests/api/test_settings_router.py`
- `tests/api/test_codex_oauth_scope.py`
- `tests/api/test_codex_oauth_callback.py`
- `tests/api/test_system_router.py`
- `tests/api/test_knowledge_router.py`
- `tests/api/test_space_mcp.py`
- `tests/api/test_space_cli_apps.py`
- `tests/api/test_subagents_router.py`
- `tests/api/test_co_writer.py`
- `tests/api/routers/test_co_writer_contract.py`
- `tests/api/test_memory_router_contract.py`
- `tests/api/test_unified_ws_protocol.py`
- `tests/api/test_unified_ws_turn_runtime.py`
- `tests/api/test_frontend_contract_export.py`
- `tests/services/mcp/test_manager_scopes.py`
- `tests/services/mcp/test_oauth.py`
- `tests/services/codex_auth/test_service.py`
- `tests/services/model_selection/test_llm_selection.py`
- `tests/capabilities/test_setup_capability.py`
- `tests/capabilities/test_subagent_capability.py`
- `tests/services/memory/test_runs.py`
- `tests/services/memory/test_modes.py`
- `tests/services/memory/test_consolidator.py`
- `tests/services/partners/conftest.py`
- `tests/services/partners/test_partner_runtime.py`
- `tests/services/partners/test_partner_model_commands.py`
- `tests/services/partners/test_channel_links.py`
- `tests/services/partner_groups/test_manager.py`
- `tests/services/partner_groups/test_consultation_idle.py`
- `tests/services/cron/test_cron_tool.py`
- `tests/services/cron/test_cron_service.py`
- `tests/services/cron/test_cron_repository.py`
- `tests/services/search/test_search_providers.py`
- `tests/services/search/test_web_search_runtime.py`
- `tests/services/rag/test_graphrag_completion_adapter.py`
- `tests/services/rag/test_graphrag_pipeline.py`
- `tests/services/test_suggestions.py`
- `tests/services/test_chat_hints.py`

### webTests

- `web/tests/llm-options-state.test.ts`
- `web/tests/llm-options-transport.test.ts`
- `web/tests/turn-runtime-client.test.ts`
- `web/tests/chat-resend-failed-turn.test.ts`
- `web/tests/chat-failed-submission-recovery.spec.tsx`
- `web/tests/chat-stream-resume-route.spec.ts`
- `web/tests/co-writer-model-selection.spec.tsx`
- `web/tests/settings-continuous-navigation.test.ts`
- `web/tests/settings-unified-draft.spec.tsx`
- `web/tests/usage-statistics.spec.tsx`
- `web/tests/partners-channel-onboarding.test.ts`
- `web/tests/partner-direct-chat.test.ts`
- `web/tests/mcp-space-surface.test.ts`
- `web/tests/generated-contracts.test.ts`
- `web/tests/turn-protocol-parser.test.ts`
- `web/tests/start-turn-input.test.ts`

条件批准：只有turn wire字段变化时可改 `web/features/chat/model/start-turn.ts`。实际修改清单与测试、构建摘要将在交接文档登记。


## 01补充批准的必要路径

以下为单一写窗内已逐项批准的真实入口、恢复、原组件与必要旧fixture扩展；审批依据见 `execution-management.md`，没有新建 GroupChatPane、catalog barrel、全局字体或权限helper。

- `deeptutor/api/routers/dashboard.py`
- `deeptutor/api/routers/partner_groups.py`
- `deeptutor/capabilities/setup/access.py`
- `deeptutor/runtime/agentic/labeled_step.py`
- `deeptutor/runtime/coordination/recovery.py`
- `deeptutor/services/llm/config.py`
- `deeptutor/services/llm/provider_core/codebuddy_http_provider.py`
- `deeptutor/services/llm/provider_core/codebuddy_provider.py`
- `deeptutor/services/llm/provider_core/github_copilot_provider.py`
- `deeptutor/services/llm/provider_core/openai_codex_provider.py`
- `tests/api/test_partner_groups_router.py`
- `tests/api/test_partners_router.py`
- `tests/runtime/coordination/test_journal_recovery.py`
- `tests/services/llm/test_openai_compat_wire_api.py`
- `tests/services/llm/test_openai_http_client.py`
- `tests/services/mcp/test_call_failures.py`
- `tests/services/mcp/test_progress_reporting.py`
- `web/components/chat/home/StarterSuggestions.tsx`
- `web/components/partners/PartnerChat.tsx`
- `web/components/partners/PartnerModelPicker.tsx`
- `web/components/partners/PartnerModelSelect.tsx`
- `web/components/partners/group/PartnerGroupChat.tsx`
- `web/components/partners/group/useGroupSession.ts`
- `web/features/knowledge/api/client.ts`
- `web/hooks/useKnowledgeBases.ts`
- `web/lib/partner-groups-api.ts`
- `web/locales/de/app.json`
- `web/locales/pl/app.json`
- `web/tests/chat/ChatWorkspace.smoke.spec.tsx`
- `web/tests/composer-draft-restore-failure.spec.tsx`
- `web/tests/consultation-sidebar.spec.tsx`
- `web/tests/kb-embedding-binding.spec.tsx`
- `web/tests/knowledge-plan-access.test.ts`
- `web/tests/lightrag-lifecycle.spec.tsx`
- `web/tests/model-settings-store.spec.tsx`
- `web/tests/model-settings-workflow.spec.tsx`
- `web/tests/partner-chat-continuity.spec.tsx`
- `web/tests/partner-group-operation.spec.tsx`
- `web/tests/partners-plan-selection.spec.tsx`
- `web/tests/provider-registry-workflow.spec.tsx`
- `web/tests/settings-service-preview.spec.tsx`
- `web/tests/sidebar-lazy-history.spec.tsx`
- `web/tests/starter-suggestions.spec.tsx`
- `web/tests/subagent-grok-settings.spec.tsx`
- `web/tests/subagent-settings-apply.spec.tsx`
- `web/tests/voice-settings.spec.tsx`

服务端receipt与原operation核对限本清单已有 `store.py`、`metrics.py`、`api/routers/plans.py`、相应既有plans/API测试及四个生成契约；不增运维UI、依赖或人工用量/余额输入。

- `deeptutor/multi_user/identity.py`：01于2026-10-15补准仅bootstrap单管理员资格与必要负例，不含身份JSON并发重构。

- `tests/multi_user/test_admin_role_contract.py`：01于2026-10-15补准仅bootstrap单管理员资格与必要负例，不含身份JSON并发重构。

## 2026-10-15 人民币增量（7.1–7.3，01重开单一窗口）

01核对design SHA `b963a16c17d9baacc4de60424b9dcce549f3edbd27b3cbd97fcfe72bcd0bd512`、tasks SHA `13d16ca9e39d083944619b39d1a9e0e7bb7874fafc0f0c302592935fa5ec2b94`后授权本轮。以下先列候选，交接只登记实际修改；不改strict meter、价格导入/转点平台、T/W/G/receipt或主数据。无需重置旧临时账，自测使用新隔离根。

- 后端：`deeptutor/services/plans/contracts.py`、`deeptutor/services/plans/store.py`、`deeptutor/api/routers/plans.py`。
- 套餐前端：`web/features/plans/types.ts`、`web/features/plans/api.ts`、`web/features/plans/PlansWorkspace.tsx`、`web/features/plans/MyPlanSection.tsx`；`web/locales/en/app.json`、`web/locales/zh/app.json`、`web/locales/de/app.json`、`web/locales/pl/app.json`。
- 诊断：`deeptutor/logging/stats/llm_stats.py`、`deeptutor/runtime/agentic/usage.py`、`deeptutor_cli/common.py`、`deeptutor/agents/research/utils/token_tracker.py`；必要公共导出限`deeptutor/logging/__init__.py`、`deeptutor/logging/stats/__init__.py`、`deeptutor/agents/research/utils/__init__.py`。
- 逐调用必要接线候选：`deeptutor/agents/base_agent.py`、`deeptutor/runtime/agentic/labeled_step.py`、`deeptutor/agents/loop/agent_loop.py`、`deeptutor/agents/question/pipeline.py`、`deeptutor/capabilities/explore_context/explorer.py`、`deeptutor/agents/_shared/capability_result.py`、`deeptutor/services/llm/metrics.py`（仅诊断，不动strict meter）。其它调用点确需写时先报01。
- 搜索：`deeptutor/services/search/providers/perplexity.py`；只在产品形状接线必需时改`deeptutor/services/search/types.py`、`deeptutor/services/search/__init__.py`、`deeptutor/tools/builtin/__init__.py`。
- 既有后端测试：`tests/services/plans/conftest.py`、`tests/services/plans/test_points.py`、`tests/api/test_plans.py`、`tests/logging/test_llm_stats.py`、`tests/cli/test_common.py`、`tests/cli/test_turn_renderer.py`、`tests/agents/research/test_token_tracker_pricing.py`、`tests/tools/test_web_search.py`、`tests/services/search/test_web_search_runtime.py`、`tests/services/search/test_search_providers.py`、`tests/services/llm/test_metrics.py`、`tests/core/test_record_streamed_usage.py`、`tests/core/test_labeled_step_finish_usage.py`、`tests/agents/chat/test_agent_loop.py`（后三项只必要金额fixture与受影响回归）。
- 既有前端测试：`web/tests/plans-workspace.spec.tsx`、`web/tests/plans-api.test.ts`、`web/tests/my-plan.spec.tsx`、`web/tests/plan-admission.spec.tsx`、`web/tests/math-animator-types.test.ts`、`web/tests/usage-footer.spec.tsx`。
- 标准生成：`web/contracts/schema/openapi.json`、`web/contracts/schema/turn-protocol.json`、`web/contracts/generated/api.ts`、`web/contracts/generated/turn-protocol.ts`，实际无diff不制造差异。
- 自身交接仅本文件、`implementation-handoff.md`及tasks的7.1–7.3；03独立验收、7.4–7.6与6.2–6.4不代写/代勾。

### 本轮实际交付及窗口释放

上述tasks写窗随后被01收回交07；02从未写入或勾选本轮tasks。完整源码清单为外置`dev-selftest/cny-6d48a12c/source-manifest.json`的214文件；相较本轮before实际增量34文件如下，其余候选未改，未新增业务源码或测试文件。34文件之外只写本文件与自身handoff；当前源码、测试及开发文档窗口交回01。

- `deeptutor/agents/research/utils/token_tracker.py`
- `deeptutor/api/routers/plans.py`
- `deeptutor/logging/__init__.py`
- `deeptutor/logging/stats/__init__.py`
- `deeptutor/logging/stats/llm_stats.py`
- `deeptutor/runtime/agentic/usage.py`
- `deeptutor/services/plans/contracts.py`
- `deeptutor/services/plans/store.py`
- `deeptutor/services/search/providers/perplexity.py`
- `deeptutor_cli/common.py`
- `tests/agents/research/test_token_tracker_pricing.py`
- `tests/api/test_plans.py`
- `tests/cli/test_common.py`
- `tests/cli/test_turn_renderer.py`
- `tests/core/test_record_streamed_usage.py`
- `tests/logging/test_llm_stats.py`
- `tests/services/plans/conftest.py`
- `tests/services/plans/test_points.py`
- `tests/services/search/test_web_search_runtime.py`
- `web/contracts/generated/api.ts`
- `web/contracts/schema/openapi.json`
- `web/features/plans/MyPlanSection.tsx`
- `web/features/plans/PlansWorkspace.tsx`
- `web/features/plans/api.ts`
- `web/features/plans/types.ts`
- `web/locales/de/app.json`
- `web/locales/en/app.json`
- `web/locales/pl/app.json`
- `web/locales/zh/app.json`
- `web/tests/math-animator-types.test.ts`
- `web/tests/my-plan.spec.tsx`
- `web/tests/plan-admission.spec.tsx`
- `web/tests/plans-api.test.ts`
- `web/tests/plans-workspace.spec.tsx`

最终离线自测、214文件/1427构建输入/4834构建输出的SHA及未验门禁见自身`implementation-handoff.md`文末。没有接入生产价格源、改strict meter或提前实现新JSON/N阶段；没有删除主data/旧账/自动审批拒绝的临时目录。

## 2026-10-15 JSON价目/N实施窗口（8.1–8.4）

01在04实时官方同步检查release后，正式授权本轮按已批design第9节实施。HEAD仍`e2857e486ac1982ccd77537bbe14d7c275607053`。先封存新基线，再写下列候选；不动strict meter、provider/factory、Key、owner helper、points数学或主数据，额外调用方/测试先报01。

- 新增：`deeptutor/services/plans/pricing.py`、`tests/services/plans/test_pricing.py`、`web/features/plans/PricingWorkspace.tsx`。
- 同库与接口：`deeptutor/services/plans/contracts.py`、`deeptutor/services/plans/store.py`、`deeptutor/api/routers/plans.py`。
- 真实绑定/成本/公共投影：`deeptutor/services/llm/metrics.py`、`deeptutor/multi_user/model_access.py`、`deeptutor/logging/stats/llm_stats.py`、`deeptutor/logging/stats/__init__.py`、`deeptutor/runtime/agentic/usage.py`、`deeptutor/runtime/agentic/labeled_step.py`、`deeptutor/runtime/agentic/loop.py`、`deeptutor/agents/base_agent.py`、`deeptutor/agents/_shared/capability_result.py`、`deeptutor_cli/common.py`。
- 前端：`web/features/plans/types.ts`、`web/features/plans/api.ts`、`web/features/plans/PlansWorkspace.tsx`、`web/features/plans/MyPlanSection.tsx`及四locale app.json；实际生成差异才写`web/contracts/schema/openapi.json`、`web/contracts/generated/api.ts`，其余契约只核验。
- 后端测试：`tests/services/plans/conftest.py`、`test_points.py`、`test_attempts.py`、`test_call_wiring.py`、`test_access.py`；`tests/api/test_plans.py`、`tests/services/llm/test_metrics.py`、`test_usage_ledger.py`、`tests/logging/test_llm_stats.py`、`tests/core/test_record_streamed_usage.py`、`test_labeled_step_finish_usage.py`、`tests/cli/test_common.py`、`test_turn_renderer.py`。
- 前端测试：`web/tests/plans-api.test.ts`、`web/tests/plans-workspace.spec.tsx`、`web/tests/my-plan.spec.tsx`。
- 自身文档：本文件、implementation-handoff及tasks仅7.1–7.3/8.1–8.4实际开发项；8.5只交开发证据不勾独立QA。规划、01/03/06/07产物及其余验收不代写。

- 01本轮补准`tests/runtime/coordination/test_journal_recovery.py`：仅recovery_ledger fixture先真存price/N再server派生模板，保留worker_lost/hold/receipt/故障断言，不改recovery业务源码或留测试旁路。

### 本轮实际范围与释放

01随后补准同一journal文件内必要的真实model/meter/source参数对齐，包含_expired_accounted_turn的旧fixture meter改为openai_text_v1；账号、原3/4/1预占、attempt ID及全部恢复/故障断言保留。没有修改recovery业务源码。

实际源码/测试/契约增量37文件，精确路径、before/after SHA和字节数在`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/p-81d6e4a9/incremental-files.json`，可审查文本在同目录incremental.patch。新增仅pricing.py、test_pricing.py和PricingWorkspace.tsx三个批准文件；其余34项均为上述授权的既有文件。stats/__init__.py、labeled_step.py、loop.py、test_usage_ledger.py、两项core测试等候选无需额外修改，已按实际受影响范围回归，不为凑文件数制造改动。

当前完整交付为source-manifest.json的220文件（190 modified、30 new），不把01同时更新的execution-management.md/qa-plan.md计为02写入。before-manifest.json封存296文件；两份turn protocol、points/provider-factory/identity及10个strict meter函数与BEFORE一致，proposal/design/specs未动。独立构建1428输入0漂移、4829输出SHA，完整后端453、Vitest735、Node1319通过，命令/限制见自身handoff最新小节。

02仅按本轮批准更新7.1–7.3/8.1–8.4开发任务状态，8.5和独立验收、真实消费/部署/Git门禁保持未勾。源码、测试及本线程开发文档窗口现交回01；没有服务、真实API/许可/付费模型、质量集、主data、06/03数据或依赖/锁文件写入。

## 2026-11-12 官方v1.7.2同步兼容窗口

本轮仅按01开放范围解决既有merge树及明确追加兼容接点；精确逐文件before/after SHA、大小和编写角色见 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/upstream-sync-20261112/dev/source-manifest.json`，编辑前登记在同目录 `scope.md` 与三个子scope。原20冲突文件均保留可审查合并决策，不整文件盲目择边。固定product/upstream/base、具体行为与全部自测见自身handoff最新节和仓外 `report.md/json`。

- 原20冲突：Dockerfile、research/token_tracker、knowledge router、core module manifest、openai_compat_provider、中文teacher persona、rag/visual_assets、builtin tools、pricing test；Web partners/new、ConnectedAgents、ChatComposer、PartnerConfigure、ChatStateAdapter、SettingsStore；generated/api.ts、schema/openapi.json；partner-chat-continuity/provider-registry-workflow/settings-unified-draft三个测试。
- 额外实际源码：`deeptutor/services/llm/provider_core/claude_code_provider.py`、`deeptutor/services/model_selection/task_agent.py`、`deeptutor/multi_user/model_access.py`；契约必需 `deeptutor/api/main.py` 与原脚本生成的 `deeptutor/api/router_index.json`；01明确追加 `deeptutor/api/routers/settings.py`、`deeptutor/services/session/turns/executor.py`、`deeptutor/services/cron/executor.py`。reasoning_recovery/loop_host在授权范围只审查和回归，本轮保留官方实现，不制造编辑。
- 原生成器同时规范 `web/contracts/generated/turn-protocol.ts` 的CRLF为LF，规范化后内容与编辑前相同、Git无语义diff；`web/contracts/schema/turn-protocol.json`未改变。契约必须由真实后端导出及既有generator生成，生成来源和SHA在总报告。
- 直接既有Python回归：persona_service、modules、frontend_contract_export、settings_router、codex_oauth_scope、cron_executor、Claude provider、Responses prompt cache、task_agent、owner_bound_models、call_wiring、visual_assets、rag_selector_contract。每个精确完整路径均在source manifest与对应子scope；owner-bound旧grant fixture迁移为真实隔离套餐fixture，不恢复legacy grants。
- Web额外直接回归：`web/tests/chat-failed-submission-recovery.spec.tsx`、`web/tests/composer-keyboard-admission.spec.tsx`、`web/tests/learning-display-settings.spec.tsx`、`web/tests/settings-theme-failed-load.spec.tsx`。
- 开发文档只追加本文件与implementation-handoff；不编辑proposal/design/specs/tasks/git-review，不写03验收材料。`execution-management.md`的同期变更由01编写，单独列作其他角色变更，不算02源码增量。

cron按“同步核查中发现的既有产品缺陷”分类；三方归因 `api-cron-integration-evidence.json`，首轮6通过/1失败及修复后8通过均保留。其余所有实际失败、修复、fixture/环境归因和未决项在 `report.md/json`，不只列最终绿色结果。

源码/构建manifest与 `reproduce.md` 提供同等隔离默认配置初始化、准确复跑命令。index二进制stat缓存刷新例外见 `index-refresh-audit.json`：4673条stage-0 blob/mode、60个unmerged stage与04原快照一致；没有stage/commit/refs变动。HEAD/MERGE_HEAD仍固定，04随后负责固定候选merge SHA，03再冻结验收。

本轮开发交接后释放源码及开发文档窗口。OpenSpec仍33/39、`quality_approved=false`；全局i18n四个非中文locale各201缺词及Windows symlink缺证明确未决，中文静态缺词0。未执行真实浏览器前后截图、真实模型/API/许可/质量集、Docker镜像构建或部署，未改主data/settings/依赖；不代03或用户签收。
