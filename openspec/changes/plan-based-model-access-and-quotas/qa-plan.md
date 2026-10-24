# 03 独立验收计划：CNY价目、N、冻结率与基线准备

日期：2026-10-15（Asia/Tokyo）；本轮为CNY准备更新，旧轮记录在历史快照
变更：`plan-based-model-access-and-quotas`  
负责人：03 测试与验收  
历史原版BEFORE基线：`feature/plan-based-model-access-and-quotas@e2857e486ac1982ccd77537bbe14d7c275607053`  
状态：验收准备，尚未开始候选验收；`quality_approved=false`。

## 1. 本轮准备范围、当前规格与授权

沿用openspec-verify-change的完整性、正确性、设计一致性框架，指定change为plan-based-model-access-and-quotas。本阶段只做计划/覆盖准备；随后按01窄续派独立接收CNY BEFORE环境。未运行候选pytest/Node/组件/业务API、跨进程账库或业务浏览器，不将artifact complete/strict通过写成实现完成。正式verify须等02源码释放、01重新冻结和06实际可用交接。

已读取当前proposal、design第8–9节、三spec、tasks、07校准方案及本change公共协调/实施交接相关段。实际观察工作区为feature/plan-based-model-access-and-quotas@e2857e486ac1982ccd77537bbe14d7c275607053，有02合法未提交变更，不能把HEAD本身当包含这些改动的候选。04官方main包含关系来自01/04交接，本轮03未fetch或核远端；未据旧工作树名称判最新。磁盘.codegraph不存在，不创建索引；旧Phase3/旧r5不作本轮通过依据。命令经rtk。

| 维度 | 本轮实读/准备状态 | 独立签收门槛 |
| --- | --- | --- |
| 完整性 | 当前39任务，读取快照25个旧[x]、14未勾；39个ID全部列入 | 旧勾选是任务/开发交接状态，不是03通过；6.2/6.3/7.4–7.6/8.5独立部分不预勾 |
| 正确性 | 三spec共36要求、78场景；M12/P13/U11；旧S01–S53保留，新增S54–S78 | 每项有当前合同、刺激/硬结果、实验和证据类型；执行仍全未运行 |
| 设计一致性 | design9：同库price/N/template不可变版本、各自CAS、最高P×N派生R、实际绑定、显式公开DTO | 不能用raw率/全deny/全null、旧25自测或旧53场景宣称新范围完成 |
| 既有原版BEFORE | 已交付48主组合、6保留替代帧、2代码参考，仅历史原版+同步fixture | 原图/原索引/旧manifest不改，不改标为真实FastAPI或新CNY前图 |
| 新增CNY同页BEFORE | 06交runtime-ready且01续派，03先完成准备验证；运行/上下文隔离门禁尚未独立验 | 再独立核3888源/实际模块/构建/guard/私有DB/同源请求与hydration，只采B05不验候选 |
| 模型/质量/真机 | 真实API/Key/费用未授权；SF完整硬界/终帧缺证据；quality_approved=false | 价格导入不证明国内可售，最多4次校准建议亦非批准；教学质量、真机/学生单列 |

唯一写入范围：本qa-plan.md、qa-before/cny-pricing-plan-20261015/准备产物，以及01续派的C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-before-pricing/内本次新采图目录。原48图/索引不改。不写业务源码/tests/tasks/生成契约/locale/01/02/06/07文档/依赖/主数据，不做Git或服务操作；不读Key/真实学生配置。正常fixture是唯一admin的两个独立会话/进程，第二admin仅负例。生产N无需在本准备询问或预填，N=7仅非生产算术输入。

本轮输入快照：[规划与公共交接SHA/原文副本](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/planning-input-snapshot.json)，[旧qa-plan原文](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/qa-plan-before.md)。旧28/26/52、后续28/26/53是对应历史范围，不是当前完整结论。七份规划字节摘要如下（tasks由02合法维护，后续按最终冻结另读，不恢复旧文件）：

| 输入 | SHA-256 |
| --- | --- |
| proposal.md | 3722dff8278bc1c58b4517d219c88cdaa04af872197f6e268b1360cf99a2c0ff |
| design.md | 3a91de782db28281bd3304d120cee52fa3a9f07212fbd9783524c0bbbf014616 |
| tasks.md | 9e2f3fec10302b0b015d2bb385310a3fc13f90769340ab624ac269bbb5669f83 |
| specs/plan-based-model-access/spec.md | 14cce795f6a7f5dab1b8d24b328c13e56a0a79518f3dd1928bcd52214814b68d |
| specs/llm-points-accounting/spec.md | d9b55e3556a1c9f6b46d0ac2c3d29d71164a490205074656cb936ec165b3ea69 |
| specs/plan-access-desktop-ui/spec.md | 820177842b0075ddc2f2a1790a9caaa1f176b8eeb52952ffe03b7f81d9dfc34b |
| real-provider-calibration-proposal.md | 2674d7ac015bca823559d61c4c5ee2884b8243c12bf299fec6d3524c73d14920 |

03本轮没有重新验源/构建/服务或复跑02自测；旧344/712/1317等开发数不相加、不改名为03API集成或在线质量。文件/映射及PLAN算术自检属于准备证据。完成后主动回报当前01并释放本准备窗口，不等候选环境也不催任务进度。

## 2. 独立执行次序与留证

次序：本轮PLAN准备 → 另获冻结后核候选源/运行资源 → JSON/P/N/版本与绑定 → 点数硬门禁/跨进程/故障 → 原管理幂等及tasks4.1–4.7接线 → 公开DTO/CNY诊断 → UI/Chrome三桌面四主题。P0/P1 不通过不能被后续视觉通过抵消。缺可运行条件记“阻塞/未执行”，不凭 02 的报告改成通过。

本轮新增PLAN表示文档解析/独立整数算术，不代表实现UNIT。API-FIXTURE必须是真实FastAPI认证/路由/SQLite加假模型/无网络adapter，不能拿旧同步fixture HTTP server替代；真实提供方与真实模型/教学质量另外授权。

证据类型：`SRC` 固定源码/调用路径审查；`UNIT` 03 独立单测；`PROC` 真实独立 OS 进程+隔离账库+mock egress；`API-FIXTURE` 本机真实认证/业务路由但提供方为 fixture/mock；`UI-UNIT` 前端组件/契约；`CHROME` 真实桌面 Chrome；`REAL-PROVIDER` 真实上界/usage 校准（未授权）。每条结果列 task、requirement/scenario、candidate SHA/文件 hash/行号、fixture digest、命令/退出码/原始计数、截图或数据查询、局限。

测试身份使用唯一合法管理员 `qa-admin` 的两个独立会话/窗口/OS 客户端，以及不同模型套餐的 `qa-student-a/b`、未开通/已到期学生。ordinary/learner/custom/缺 policy 是 `role=user` 的历史 policy/preset 用例，不新增角色。并发管理/CAS使用同一管理员的两个会话；另核验第二管理员创建或提权被拒，不能把两个有效管理员 fixture 当正常产品前提。另包含 owner-bound OAuth 历史配置、被停用模型和授权/未授权 KB/工具。均为 06 隔离 fixture，不读取真实 key 或复制现有学生 data。跨账号和跨 workspace 独立认证，客户端伪造 account、admin 模式、sender/user_label、metadata 不能改变账务归属。

每次 API/账务实验留证至少包括：`operation_id`、服务器 digest、`execution_id`、`attempt_id`、`parent_id`、可信 `billable_account_id`、credential-owner 对照、`period_id/week_index/entitlement_revision`、模型/费率/usage 语义版本、U/C、base/每包 hold/消费/释放/expired、fence/status、原开始/到期/next_reset_at、服务器快照时刻。禁止证据文件包含 key、URL 查询秘密、headers、prompt 或学生原文；秘密哨兵仅使用无效测试字符串。

CNY专项另留：price/conversion/template各版本及revision、current_ready/currentN、base版本/两类expected_revision、preview/rate_preview/digest、operation原body摘要、私有source/binding/rate_proof摘要与现金cost_quote来源。只用无效合成来源，不在公开证据放真实P/N/Key/端点秘密；学生投影按字段白名单核，不用数值子串误判合法R。管理快照与学生安全响应分开，所有失效/失败/unknown保留原ID。

进程实验额外记录 `pid/worker_id/host_os/workspace`、共享账库绝对路径及摘要、同步屏障时刻、每个进程准入结果、账前后快照、最末 `sdk_create_count/http_send_count/mock_egress_count`、禁止外部连接计数。不能把 factory 构造次数当出网次数；全局 egress 汇总要与持久 attempts 一一对应。

## 3. 源码和已有测试映射

以下为正式 QA 的定位入口，不表示实现已完成。已通过 `git show e2857e486...:<path>` 独立读到 base retry 与 key rotation 的固定基线；其余为 design 指定路径，candidate 冻结后须逐项记录实际文件/行号和调用关系。没有 CodeGraph，使用固定源码和 `rg` 定位，不建索引。

| 组 | 必到源码/契约入口 | 已有/预计测试入口 |
| --- | --- | --- |
| C1 模板/权益/账 | 拟新增 `deeptutor/services/plans/{store,points,access,contracts}.py`、`deeptutor/api/routers/plans.py`；`api/main.py`；私有 SYSTEM_ROOT 下统一权威库 | 拟新增 `tests/services/plans/test_points.py`、`tests/api/test_plans.py`；跨进程用例必须独立进程，不以 asyncio 代替 |
| C2 模型选择/资源 | `multi_user/{model_access,grants,personal_models,learning_access}.py`、`services/model_selection/{runtime,tasks}.py`、`core/turn_request.py` | `tests/multi_user/test_account_presets.py`、`test_grants_and_settings.py`、`test_owner_bound_models.py`、`test_personal_codex_models.py` |
| C3 真实派发末端 | `services/llm/provider_core/base.py`、各 provider/native/direct SDK、`services/llm/{metrics,factory}.py`、`runtime/agentic/client.py`、`services/config/provider_runtime.py` | `tests/services/llm/test_usage_ledger.py`、`test_metrics.py`、`test_key_rotation.py`、`test_provider_core_image_fallback.py`、`test_openai_http_client.py`；候选补充准入 fixture |
| C4 durable/session/辅助 | `app/service.py`、`services/session/sqlite_store.py`、`turns/{request_preparer,executor,title_service}.py`、`context_builder.py`、`tools/{reason,brainstorm}.py`、`api/routers/co_writer.py` | `tests/app/test_turn_application_service.py`、`tests/services/session/test_sqlite_store.py`、`test_context_builder.py`、`test_turn_runtime_title.py`、`tests/api/test_co_writer.py` |
| C5 memory/cron/Partner | `api/routers/memory.py`、`services/memory/consolidator/{runs,modes/_runtime,modes/audit}.py`、`services/partners/{manager,runtime,commands}.py`、`api/routers/partners.py`、`services/cron/executor.py` | 按候选实际 changed tests 定位；包含 create_task、nested/backup、独立 job 恢复和重复派发 |
| C6 外 agent/配置防线 | `capabilities/subagent/tools.py`、`api/routers/subagents.py`、`services/subagent/{base,types}.py`；settings/system/capabilities_settings/knowledge/space_mcp/space_cli_apps/mcp_settings；`services/mcp/manager.py`；setup 的 capability/binding/tools/access/apply | `tests/capabilities/test_subagent_capability.py`、`tests/api/test_subagents_router.py`、`test_settings_router.py`、`test_system_router.py`、`test_mcp_settings_auth.py`、`test_codex_oauth_scope.py`、`test_codex_oauth_callback.py`、multi_user/setup 既有测试 |
| C7 桌面管理/Usage | 拟新增 `web/app/(admin)/admin/plans/page.tsx`、`web/features/plans/{api,types,PlansWorkspace,MyPlanSection}`；AdminShell、GrantEditor、UsageSettingsSection、SettingsPageHeader、ConfirmDialog | 候选新增 plans/usage/operation tests；复用 `web/tests/usage-statistics.spec.tsx`、`usage-footer.spec.tsx`、`generated-contracts.test.ts` |
| C8 模型/入口/状态 | `web/lib/llm-options*`、`useLLMOptions`、ModelSelector、ChatComposer、ChatWorkspace、ChatStateAdapter、CoWriterWorkspace、MemoryRunPanel、partners/new、settings-nav/pages/access/store、KB/agents/Space/SetupCredentialCard | `web/tests/llm-options-state.test.ts`、`llm-options-transport.test.ts`、`co-writer-model-selection.spec.tsx`、`chat-streaming-status.spec.tsx`、`turn-runtime-client.test.ts`、`codex-oauth-settings-contract.test.ts`、settings/setup 相关测试 |

当前CNY新增定位（来自design9/implementation-files，尚未查可变实现是否满足）：

| 组 | 必到源/出口 | 冻结后独立检查 |
| --- | --- | --- |
| C9 私有价/N/派生与公开DTO | deeptutor/services/plans/{pricing,contracts,store}.py、api/routers/plans.py、multi_user/model_access.py、services/llm/metrics.py | tests/services/plans/{test_pricing,conftest,test_points,test_attempts,test_call_wiring,test_access}.py、tests/api/test_plans.py、tests/services/llm/{test_metrics,test_usage_ledger}.py；E11–E14 |
| C10 CNY逐调用与桌面导入 | logging/stats、runtime/agentic/{usage,labeled_step,loop}.py、agents/base_agent.py、agents/_shared/capability_result.py、deeptutor_cli/common.py；web/features/plans/{types,api,PlansWorkspace,MyPlanSection,PricingWorkspace} | 现有stats/core/CLI/research/search直接消费者测试；web/tests/{plans-api.test,plans-workspace.spec,my-plan.spec}；E15/E16，生成契约按标准检查不手改 |
| C11 国内strict meter门禁 | 既有SF传输/metrics/usage_ledger及receipt；精确协议和真实调用边界 | E17；不因价库实施改provider/factory、Key或points数学，不以全deny/旧海外meter代国内正向 |

固定基线重点：`base._call_with_retry` 在图片非暂时错误后有 Stage-2 去图二次 measured_call，泛 Exception 可能转换为错误响应；`_KeyRotatingCompletions.create` 逐 key 捕获 429 并再次执行 `chat.completions.create`。candidate 必须在这些最末边界建立新 attempt；额度/权限/账务故障不得被泛异常处理变成 fallback 许可。`measurement_active` 诊断去重不抑制点数准入。

已只读核对 01 批准的 `implementation-files.md`，正式 QA 还须到达以下增补路径；清单不是完成证据：

| 已批准增补边界 | 源码和独立复验入口 |
| --- | --- |
| session 公共幂等与wire | `services/session/protocol.py`、`api/routers/unified_ws.py`、`api/contracts/turn_protocol.py`、`web/contracts/parse/turn-command.ts`；公共store契约及所有实际可用session backend，failed/cancelled传输重发均不新执行，不能只在SQLite某一实现短路 |
| OAuth actor/有效期 | `services/mcp/oauth.py`、`services/codex_auth/service.py`；`tests/services/mcp/test_oauth.py`、`tests/services/codex_auth/test_service.py`、scope/callback测试；可信admin发起actor/owner/state、过期与一次性完整校验 |
| retry/native/兼容 | `services/llm/provider_factory.py`、`provider_core/{openai_compat_provider,anthropic_provider,azure_openai_provider}.py`、`request_compat.py`、`agents/loop/agent_loop.py`；兼容修复或响应重试也要末端新attempt |
| cron/suggestions/后台 | `services/cron/{service,executor}.py`、`services/suggestions.py`、memory `modes/{update,dedup}.py`；任务owner和operation持久、重复派发与恢复，不由凭据owner推断付费人 |
| Partner group/backup | `services/subagent/{partner,partner_group}.py`、`services/partner_groups/manager.py`、`agents/loop/pipeline.py`；group/nested/backup由可信绑定继承，缺主体拒绝，重试不同attempt |
| 同步LLM搜索/GraphRAG | `services/search/providers/{perplexity,doubao}.py`、`services/search/__init__.py`、`services/rag/pipelines/graphrag/completion_adapter.py`、`api/routers/reading_extensions.py`；同步SDK/HTTP准入，拒绝必须先于调用及GraphRAG相关文件/索引/派发副作用 |
| 个人设置/初始权限 | `web/features/settings/store/SettingsStore.tsx`、SettingsToolbar/Main、`web/components/access/CapabilityAccessContext.tsx`、StandaloneComposer、`web/components/memory/useMemoryRun.ts`；学生个人保存可用、敏感服务不预载，身份loading不能初始默认admin |

本轮静态覆盖按实际输入重新建立：39 task ID、36 requirement原标题、78 scenario原标题及父要求逐一对应。旧S01–S53保留，新增S54–S78；旧manifest和48图不改。[当前需求→场景→实验/证据映射](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/coverage-map.json)与[算术期望10非11及42位R](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/arithmetic-oracles.json)均明确候选执行为false，不能代签实现。

## 4. 39 tasks 独立验收矩阵

这里覆盖读取快照的全部39任务，不更新原tasks；25个旧勾选不是独立通过，新增CNY/SF及价/N范围未沿用旧证据。每项结果尚待相应交付/候选窗口；1.1 的用户实施授权已见 `execution-management.md`，不涉及真实消费授权。

| Task | 验收内容与独立证据 | 关联要求/实验 |
| --- | --- | --- |
| 1.1 | 明确 apply 范围、BREAKING、普通优先/FIFO/W/精度；不代批消费/上线 | 本计划1；01授权记录 |
| 1.2 | 02 单一源码窗口、最终路径清单、可恢复基线；无无关写入/学生数据删除/依赖变更/未授权 Git | C1–C8；冻结前后 diff/文件hash |
| 2.1 | 私有同库事务；普通/包守恒；周限非钱包；错误原子回滚 | P03–P05；E1/E2/E4 |
| 2.2 | 两类模板校验/版本/保存ID-digest/CAS/停售；不可靠模型拒绝 | M01；S01–S04；E3 |
| 2.3 | 首次开通唯一期/T/锚点/审计；原操作幂等；不结转 | M02/M03；S05–S09；E3 |
| 2.4 | 递进 D/源权益 CAS；不清已耗/hold、不延期；W立即且不降低 | M04/P08；S10–S11/S35；E3/E5 |
| 2.5 | 标准包固定G、来源/独立包/原期同到期；重复不重发 | M05；S12–S13；E3/E4 |
| 3.1 | 互斥usage/整数/逐attempt一次舍入/大整数JSON与前端精度；estimated 不结算 | P01；S19–S20；E1 |
| 3.2 | 最后普通总量/周限/包争用、同库跨进程、fence、出网计数0/1 | P03；S24–S25；E2 |
| 3.3 | U12/base8/pack4/C6；自己的hold分摊/多包FIFO/一次周消费 | P04；S26–S27；E4 |
| 3.4 | reserved/dispatching/crash/unknown；不可变receipt独立落库、原operation核对；超U跨worker持久禁用；账异常停止 | P07/P04/P08；S32–S33/S53；E5 |
| 3.5 | 原UTC锚点7天/短末周/null含相等；跨周/升级/到期旧快照 | M03/P05/P08；S09/S28–S29/S34–S36；E5 |
| 4.1 | 当前套餐模型交集；所有学生preset/缺policy/OAuth不扩权；资源独立 | M06/M07；S14–S16；E6 |
| 4.2 | HTTP/WS/durable新消息/续聊/导入/重发/retry/regenerate；failed/cancelled传输不重执行 | P06；S30–S31；E6 |
| 4.3 | 全provider/native/direct SDK/内外meter/Stage2/Key轮换逐attempt；max_retries=0 | P01/P03/P06；S19–S20/S24–S25/S31；E7 |
| 4.4 | DONE后title、context summary、Reason/Brainstorm/CoWriter同账号；title fallback | P02；S21–S22；E7 |
| 4.5 | memory/task/audit、Partner绑定/nested/backup、cron可信持久身份/幂等；无admin fallback | P02；S21/S23；E7 |
| 4.6 | 外CLI/remote tool和直连message禁止，副作用0；local Partner闭环、实际LLM搜索计额 | P02/M09；S18/S23；E7/E8 |
| 4.7 | 配置读取/写/测试/OAuth/setup全部角色防绕过及脱敏；个人偏好/学习操作保留 | M08；S17；E8 |
| 5.1 | AdminShell 两类模板/开通字段/保存栏/加载错误/未知保存、无支付页 | U01/U08；S37/S49–S50；E9/E10 |
| 5.2 | Usage普通/周/包/Token/hold/pending分列，同快照/null/时区/精确分组 | U04；S40–S42；E1/E9/E10 |
| 5.3 | ModelSelector套餐安全候选；GrantEditor只读；学生配置/预载/credential关闭 | U05/U07；S43/S48；E6/E8/E10 |
| 5.4 | 不足/到期/无模型/准入/DONE辅助/unknown/断流，保留草稿与契约 | U06；S44–S47；E6/E9/E10 |
| 5.5 | 升级/加包完整服务器预览/返回检查、D/锚点/模型率范围，多包及四操作丢响应 | U02/U03/U08/U09；S38–S39/S49–S52；E3/E9/E10 |
| 6.1 | 02 exact commands/结果；03审查但不代独立执行；contracts/typecheck/lint/i18n/build | C1–C8；SRC及工程检查 |
| 6.2 | 03固定候选独立E1–E17、所有入口、原始证据/失败编号与回报 | 本矩阵全部M/P/U；不能由本准备完成项勾选 |
| 6.3 | 真实Chrome三桌面四主题、同条件前后图、计算字体/键盘/dialog/aria-live | U09/U11；E10/E16；准备前图仅为其中前置部分 |
| 6.4 | 01整合真实计量禁用范围/BREAKING/预算授权/上线；04独立Git窗口 | 授权/发布门禁；03仅提供结果不代批 |
| 7.1 | 两类模板固定CNY/null/显式0/售价两位定点，无USD兼容/FX/旧值重标或主data删除 | M01/M10/U10；E11/E12/E16 |
| 7.2 | 现行stats/runtime/CLI/research/search逐call CNY、互斥/未知/小额/观察面；8.3补真实保存价源正向与管理权限 | P09/P13；E14/E15 |
| 7.3 | 售价元、五类中文点数率、局部code/message/error_code与已知/未知反馈，草稿/原ID不丢 | U10；E9/E11/E16 |
| 7.4 | 独立审精确国内型号/计价、全部输入/隐藏生成官方硬界与完整终帧；缺证据保持未完成，不编U/预算 | P10；E17，文档/技术门禁未签 |
| 7.5 | SF独立strict meter正向非流/完整流/缓存/CoT及缺帧/冲突/跨attempt/unknown负例，复用receipt/账 | P10；E7/E17；离线不代真实平台 |
| 7.6 | 02新清单释放+01冻结后03另验CNY链/中文/Chrome与meter证据；真实最多4请求及人民币硬预算仍待批 | M10/P09/P10/U10；E11–E17；独立部分未执行 |
| 8.1 | JSON六位P/18位N/完整条件与五类状态、私有draft/ready/N、同库原子/各自CAS/先幂等/全0来源可存不可发 | M11/P11；E11/E12 |
| 8.2 | 新模板server来源+R/current ready/current N；拒伪率/同meter换真model；旧期不改率；每物理绑定与公共DTO | M12/P11/P12；E12/E13/E14 |
| 8.3 | 真实保存ready价→逐调用正向CNY quote，flat/可证分时/unknown、现金新价与学生旧R分开，only admin | P09/P13；E14/E15 |
| 8.4 | 同页整宽JSON差异/来源/阻塞、N独立保存、模板只读R另存，三原ID/草稿/CAS/键盘/dialog/字体 | U11/U10；E12/E16，新增BEFORE未采 |
| 8.5 | 审02新增自测交接后另冻结，03独立版本/CAS/数值10非11/绑定/学生投影/正向CNY/Chrome | 全部新增M/P/U；E11–E17，开发证据与独立部分分开，不预勾 |

## 5. 当前36 requirements与78 scenarios

M来自plan-based-model-access，P来自llm-points-accounting，U来自plan-access-desktop-ui。以下原标题、父要求及合同分别绑定本轮输入副本和行号；全部是拟执行，不是候选通过。S01–S53保留历史编号，S54–S78覆盖CNY新增。各API/进程/浏览器证据须来自未来冻结版本，PLAN自检不充当实现。

| 要求 | 当前原标题 | 场景编号 | 计划实验与证据 |
| --- | --- | --- | --- |
| M01 | 套餐版本定义模型与额度 | S01、S02、S03、S04 | E3/E11/E12/E13/E7/E9；SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT/CHROME；未执行 |
| M02 | 后台按套餐版本幂等开通 | S05、S06 | E3/E11/E12/E13/E8；SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| M03 | 一期只有单一有效开通期 | S07、S08、S09 | E3/E5；SRC/UNIT/PROC/API-FIXTURE；未执行 |
| M04 | 仅向上升级并只补总点数差额 | S10、S11 | E3/E5/E11/E12/E13；SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| M05 | 标准加油包仅补同一期点数 | S12、S13 | E3/E4/E11/E12/E13/E6；SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| M06 | 模型选项只由有效套餐派生 | S14 | E6/E8；SRC/API-FIXTURE/PROC；未执行 |
| M07 | 学生可选模型且新执行重校验 | S15、S16 | E6/E10/E7；SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| M08 | 管理配置与套餐使用分离 | S17 | E8/E10；SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| M09 | 非LLM服务保持现有权限范围 | S18 | E7/E8；SRC/API-FIXTURE/PROC；未执行 |
| M10 | 人民币金额契约与点数权益分离 | S54、S55 | E11/E15/E16；PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| M11 | 管理员导入原生人民币价格与独立换算版本 | S56、S57、S58 | E11/E12/E16；PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC/CHROME；未执行 |
| M12 | 新套餐只引用服务器派生的冻结费率来源 | S59、S60、S61、S62 | E12/E13/E14/E16；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| P01 | 点数按冻结口径精确换算 | S19、S20 | E1/E11/E12/E13/E5/E7；SRC/UNIT/PLAN/API-FIXTURE/UI-UNIT/PROC；未执行 |
| P02 | 所有LLM调用有可信扣额主体 | S21、S22、S23 | E7/E10/E8；SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| P03 | 调用前原子预占硬额度 | S24、S25 | E2/E5；SRC/UNIT/PROC/API-FIXTURE；未执行 |
| P04 | 普通与各包按自己的预占分摊实际消费 | S26、S27 | E4/E11/E12/E13；SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| P05 | 周窗口只重置使用上限 | S28、S29 | E5/E10/E9；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| P06 | 提交与执行attempt分别幂等 | S30、S31 | E6/E7；SRC/API-FIXTURE/PROC；未执行 |
| P07 | 失败只释放已知未消耗预占 | S32、S33 | E4/E5；SRC/UNIT/PROC/API-FIXTURE；未执行 |
| P08 | 期周权益与费率不会跨结算改变 | S34、S35、S36、S53 | E5/E11/E12/E13/E7；SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| P09 | 现金成本只采用可信原生人民币语义 | S63、S64 | E14/E15；SRC/API-FIXTURE/UI-UNIT/CHROME/UNIT；未执行 |
| P10 | 国内严格计量有完整计费硬界与终帧证明 | S65、S66 | E7/E17；SRC/API-FIXTURE/PROC/UNIT/REAL-PROVIDER-GATED；未执行 |
| P11 | 原生单价乘统一N精确生成冻结R | S67、S68 | E11/E13；PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC；未执行 |
| P12 | 新物理请求与价源实际绑定一致 | S69、S70 | E6/E7/E13/E14；SRC/API-FIXTURE/PROC/UNIT/UI-UNIT/CHROME；未执行 |
| P13 | CNY诊断接已保存可信价源且只向管理面披露 | S71、S72 | E14/E15；SRC/API-FIXTURE/UI-UNIT/CHROME/UNIT；未执行 |
| U01 | 管理员在原管理布局维护套餐并后台开通 | S37 | E3/E9/E10；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| U02 | 升级确认完整展示差额与保留规则 | S38 | E3/E9/E10；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| U03 | 标准加包不伪装为新套餐 | S39 | E3/E9/E10；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| U04 | 我的套餐与Token统计分开 | S40、S41、S42 | E9/E10/E5；UI-UNIT/CHROME/API-FIXTURE/SRC/UNIT/PROC；未执行 |
| U05 | 模型选择只显示安全套餐候选 | S43 | E6/E9/E10；SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| U06 | 学生状态区分准入与结算 | S44、S45、S46、S47 | E5/E9/E10/E6/E7；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| U07 | 旧授权与服务配置入口不误导学生 | S48 | E8/E9/E10；SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| U08 | 编辑失败和未保存状态沿用原交互 | S49、S50、S51 | E9/E10/E3；UI-UNIT/CHROME/API-FIXTURE/SRC/UNIT/PROC；未执行 |
| U09 | 原版桌面主题和可访问验收 | S52 | E10；UI-UNIT/CHROME/API-FIXTURE；未执行 |
| U10 | 人民币字段与套餐局部中文明确单位和未知 | S73、S74 | E9/E11/E16；UI-UNIT/CHROME/API-FIXTURE/PLAN/SRC/UNIT；未执行 |
| U11 | 原套餐页导入核对与三种保存结果分清 | S75、S76、S77、S78 | E12/E14/E16；SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |

| 场景 | 要求 / 当前原标题 | 独立刺激与硬结果 | 实验 | 证据与状态 |
| --- | --- | --- | --- | --- |
| S01 | M01 / 发布和修订套餐 | 保存/修订/停售两类模板；新版本用于新操作，既有快照和包不变 | E3/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S02 | M01 / 无法可靠计量的模型 | owner-bound/缺模型/率/上界/可靠usage；拒绝启用且无发点、无外部调用 | E3/E7/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S03 | M01 / 多窗口修订冲突 | 同一合法管理员两个独立会话以同基础修订新操作保存；仅一成功，另一保留编辑且不覆盖 | E3/E9/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME/PLAN；未执行 |
| S04 | M01 / 保存成功但响应丢失 | 提交后丢响应，查/重送原ID同内容；一个版本、返原结果，异内容拒绝 | E3/E9/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME/PLAN；未执行 |
| S05 | M02 / 重复提交开通 | 双击/断连/超时/重送；唯一一期、一次T和审计，原结果可查询 | E3/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S06 | M02 / 错误或未授权开通 | 学生、缺来源、同ID改账号/套餐；拒绝且期/发点/审计不部分成功 | E3/E8/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S07 | M03 / 已有有效套餐 | 尝试重叠开通；拒绝，不将再开通当升级 | E3 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S08 | M03 / 到期后续开 | 冻结时钟到期再开；新T/新锚点，旧普通/包余点失效、旧pending保留 | E3/E5 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S09 | M03 / 无下一次重置 | 下一边界等于、晚于到期；已到期、无套餐；next_reset_at=null且无未来桶 | E5 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S10 | M04 / 递进升级与期限 | 低→中→高按相邻冻结T求D；开始/到期/锚点/已耗/held/pending/包不变 | E3/E5/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S11 | M04 / 升级并发或不合法目标 | 同源CAS双升级最多一成功；同级/降级/负D/更低W拒绝；原ID成功重送优先 | E3/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S12 | M05 / 多包与重复开通 | 两不同操作+重复原操作；两个独立G，原到期，停售不撤已有 | E3/E4/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S13 | M05 / 到期或无模型权益 | 无有效期不能发包；有包不能调用套餐外/停用模型 | E3/E6/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S14 | M06 / 两个套餐不同的学生 | 候选/执行互相构造越权；仅各自交集；grant、个人OAuth无扩权 | E6/E8 | SRC/API-FIXTURE/PROC；未执行 |
| S15 | M07 / 套餐内切换 | 切合法模型再发；下一请求用新选择，在途和历史模型/率不变 | E6/E10 | SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| S16 | M07 / 历史选择失效 | 到期/停用/旧会话重试/导入；拒绝新调用、保留内容/附件、无global fallback | E6/E7 | SRC/API-FIXTURE/PROC；未执行 |
| S17 | M08 / 学生绕过界面配置服务 | 深链接/HTTP/工具kwargs/KB服务字段/OAuth/test；副作用前拒绝、无秘密投影 | E8/E10 | SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| S18 | M09 / 名称不同的实际LLM调用 | 搜索/工具内部实际LLM需同准入；纯非LLM原权限保留，无“无限免费”承诺 | E7/E8 | SRC/API-FIXTURE/PROC；未执行 |
| S19 | P01 / 含缓存和推理的usage | 互斥缓存/推理含输出口径；冻结率一次ceil，重复settle不重扣 | E1/E11/E12/E13 | SRC/UNIT/PLAN/API-FIXTURE/UI-UNIT/PROC；未执行 |
| S20 | P01 / 缺费率或usage未知 | 前置缺率/上界拒绝，后置missing/estimated保留hold/pending；不是0 | E1/E5/E7/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S21 | P02 / DONE后的标题和后台辅助 | DONE后换title任务模型、summary/memory/audit/cron；同学生账号+新准入 | E7 | SRC/API-FIXTURE/PROC；未执行 |
| S22 | P02 / 自动标题无可准入额度 | 额度/模型拒绝时SDK create=0，首消息截断fallback，保留回答 | E7/E10 | SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| S23 | P02 / 外部CLI或未知主体 | 外CLI/remote/无可信绑定/恢复缺主体；spawn/connect/API=0，不转扣admin | E7/E8 | SRC/API-FIXTURE/PROC；未执行 |
| S24 | P03 / 最后一份额度并发争用 | 独立进程分别争用普通/周/包；最多一持久准入并mock egress，其他账号不受影响 | E2 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S25 | P03 / 持久化失败 | 读权/锁/预占/事务故障；SDK/HTTP count=0，无免费继续 | E2/E5 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S26 | P04 / 预占含包但实际仅需普通 | U12/base8/pack4/C6；普通与原周消费6，释放2+4，包消费0 | E4/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S27 | P04 / 多包分摊 | 普通不足、两个包及竞争hold；只用自己的FIFO hold，总C恰一次 | E4/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S28 | P05 / 周边界与最后短周 | 原UTC+7天半开边界、短末周及相等到期；只建W、不发点、不按本地午夜 | E5/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S29 | P05 / 总点数与周限制分别耗尽 | W=0/B有余与B=0/新周；包可补、周不赠T，null不显示未来恢复 | E5/E9 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S30 | P06 / 传输重连与回放 | 原submission/digest在running/failed/cancelled重送/replay；旧execution，无新增egress | E6 | SRC/API-FIXTURE/PROC；未执行 |
| S31 | P06 / 明确重试与provider重试 | 明确retry/regenerate新execution；native/Stage2/429 key新attempt重查快照 | E6/E7 | SRC/API-FIXTURE/PROC；未执行 |
| S32 | P07 / 取消时已产生消耗 | partial/失败/取消有可信C正常结算，仅release未耗；保留已生成内容/草稿 | E4/E5 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S33 | P07 / 崩溃恢复 | reserved、dispatching、usage返回、settle事务故障重启；证据不足保留原hold，无超时全退/盲重发 | E5 | SRC/UNIT/PROC/API-FIXTURE；未执行 |
| S34 | P08 / 旧周unknown在新周核对 | old unknown跨周后可信C/零耗；只记旧周、回同一期B/原包，不增加新W | E5/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S35 | P08 / 在途升级 | 已可能发旧率/旧分摊，升级只D；旧包不重新分成普通，新attempt用新率 | E5/E7/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S36 | P08 / 调用跨到期或版本变更 | 已发跨到期/修订/续开；结算旧期、release归expired，不转扣新期 | E5/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S37 | U01 / 保存模板与确认开通 | AdminShell/字段/实际版本/来源；server确认才成功、重复/未知查原操作 | E3/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S38 | U02 / 确认向上升级 | 完整D/已耗/hold/W/锚点/到期/率范围，返回检查；旧结果确认后取最新权益 | E3/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S39 | U03 / 多包确认和有效期 | 包G/原期/来源/同到期独立预览；无模型、独立期限或假付款 | E3/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S40 | U04 / 未加载或加载失败 | loading/错误/重试/最近快照/—；不把未知映成0、全模型或预计费用 | E9/E10 | UI-UNIT/CHROME/API-FIXTURE；未执行 |
| S41 | U04 / 跨周和预占余额展示 | 客户端过边界但server未确认；不自己发W，held/pending保留，不重复减 | E5/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S42 | U04 / 最后窗口没有重置 | next_reset_at=null含等于到期；本期不再重置，无过期倒计时 | E5/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S43 | U05 / 套餐权益或模型可用性变化 | 安全候选、单项仍显示、升级合法选择保留；失效重选，内容附件保留 | E6/E9/E10 | SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| S44 | U06 / 周额度耗尽但总量尚存 | 总量仍显示，包可联合准入；只有非null才可等周重置 | E5/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S45 | U06 / 总量耗尽或加包不足 | 周不赠T；额度不足禁发、有包无模型仍拒绝，草稿保留/无支付 | E6/E9/E10 | SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| S46 | U06 / 套餐到期 | B/G未用失效，禁旧期调用；历史/草稿/旧pending保留 | E5/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S47 | U06 / 结算延迟与断流 | DONE辅助未结清/usage未知分别状态；不报免费/退款/最终C、不自动重发 | E5/E7/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S48 | U07 / 打开旧授权或配置页面 | Grant模型只读、原资源仍编辑；学生深链接无配置表单或预载泄漏 | E8/E9/E10 | SRC/API-FIXTURE/PROC/UI-UNIT/CHROME；未执行 |
| S49 | U08 / 未保存导航与明确保存拒绝 | 离页/切模板/取消/刷新保持原确认；继续编辑保留，明确拒绝非未知 | E9/E10 | UI-UNIT/CHROME/API-FIXTURE；未执行 |
| S50 | U08 / 模板保存结果未知 | 保留快照/ID、禁止重复保存与引用未确认版本；查不到只同ID同内容重送 | E3/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S51 | U08 / 升级或加包响应丢失 | unknown保留选择/ID、查原结果、不再发D/G；拒绝/冲突刷新预览 | E3/E9/E10 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S52 | U09 / 桌面渲染与证据分层 | 12组合实际Chrome、字体/键盘/dialog/live/完整可达；mock/真机/真实provider分开记录 | E10 | UI-UNIT/CHROME/API-FIXTURE；未执行 |
| S53 | P08 / 可信usage已返回但结算事务失败 | 严格usage先独立事务保存不可变receipt；实际SQLite结算触发器失败后重启，用admin原operation API仅重放既有服务端证据；可靠0、缺/冲突证据、权限、重复、原周/期/包归属及egress=0 | E5/E11/E12/E13 | SRC/UNIT/PROC/API-FIXTURE/PLAN/UI-UNIT；未执行 |
| S54 | M10 / 人民币售价和未设价 | 两类模板保存CNY null/0.00/有效2位价格；非法币种/非ASCII/负/数值/指数/超2位在写前拒绝，同ID精确往返，未设非免费。 | E11/E15/E16 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S55 | M10 / 上游时段价格变动 | 同一期跨模拟上游低价时段并更新价/N，核T/W/G/原R/售价/D不自动变；新的server模板版本才有新R，国内能力另门禁。 | E11/E15/E16 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S56 | M11 / 预览与保存价格版本 | 真实admin预览完整JSON差异，明确save_as draft/ready、服务器重算proof/CAS；只新增一个私有价版本及结果，无目录/模板/发点副作用。 | E11/E12/E16 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC/CHROME；未执行 |
| S57 | M11 / 价格与N保存丢响应 | 价格、N各成功后丢响应，推进head/停目录再同ID同完整body重送；先原结果、无半版本，异actor/kind/content拒，新ID旧CAS拒。 | E11/E12/E16 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC/CHROME；未执行 |
| S58 | M11 / 无比例或全零来源 | 无N可存可信价/可做管理现金估算但不派生R；全0可存来源ready但禁止收费模型发布，不默设1或补最低费。 | E11/E12/E16 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC/CHROME；未执行 |
| S59 | M12 / 手填率或旧N绕过 | raw rates/meter_id、自造pricing_ref/proof、过时price/N和旧预览不能新模板/新开通/升级；明确刷新，不悄选latest。 | E12/E13/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S60 | M12 / 深层学生投影 | 私有模板/attempt嵌套P/N/URL/绑定与未知字段后，递归查学生me/候选/operation/settlement/RESULT/cost_summary/CLI的显式白名单，保留合法Token/点数。 | E12/E13/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S61 | M12 / N更新后既有期继续调用和加包 | 价/N head变更或旧价来源不再用于新发布，绑定未变原期新attempt仍原R；addon同G/原到期不换余点/周额/模型；同时保新发布拒旧来源对照。 | E12/E13/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S62 | M12 / 新规则后重送已成功开通 | 成功开通/升级后head/CAS/目录改变，原ID同body先返回原成功、不重发；不同新ID引用旧来源才拒。 | E12/E13/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S63 | P09 / 上游报价无人民币依据 | 第三方仅USD/裸cost/币种或usage缺失，管理cost及受影响total未知非0；学生不获得现金/来源，Token/搜索保留。 | E14/E15 | SRC/API-FIXTURE/UI-UNIT/CHROME/UNIT；未执行 |
| S64 | P09 / 多模型精确人民币估算 | 真实保存可信价后，多provider/model逐call报价，小额精确保留，子集/双观察面不重加；任一unknown使total未知，非首模型套总量。 | E14/E15 | SRC/API-FIXTURE/UI-UNIT/CHROME/UNIT；未执行 |
| S65 | P10 / 思维链和缓存不重复计量 | 严格非流/终流fixture证明reasoning含completion且缓存双字段一致，互斥量一次ceil、先receipt；不是SF真实平台通过。 | E7/E17 | SRC/API-FIXTURE/PROC/UNIT/REAL-PROVIDER-GATED；未执行 |
| S66 | P10 / 缺终帧或硬界 | 前置缺硬界不发；中间usage/矛盾/缺终帧/取消断流已可能发则原hold pending，禁止首非空结算/盲重发/虚报支持。 | E7/E17 | SRC/API-FIXTURE/PROC/UNIT/REAL-PROVIDER-GATED；未执行 |
| S67 | P11 / 单次舍入与大整数 | P六位与售价两位分开；N7→R864192/70007/1400000，3/1/5只ceil总9662583为10非11；超JS及42位R全链字符串，边界拒绝不截。 | E11/E13 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC；未执行 |
| S68 | P11 / 价或N更新后原attempt结算 | 价/N更新后原attempt.rate/receipt原source/hold/期周不变，可信0/恢复幂等仍归原池；新发布要求current，与原期新attempt继续原R分开。 | E11/E13 | PLAN/SRC/UNIT/API-FIXTURE/UI-UNIT/PROC；未执行 |
| S69 | P12 / 同meter内目录更换实际模型 | 同profile/model ID同meter mini改4o，以及provider/连接/endpoint/API型号漂移；候选排除与新SDK拒绝同源，side effects/send计0。 | E6/E7/E13/E14 | SRC/API-FIXTURE/PROC/UNIT/UI-UNIT/CHROME；未执行 |
| S70 | P12 / 解析后wire变化与正常轮Key | 过门后wire model/endpoint被改仍send0、确知未发hold安全处理；仅轮Key保持价身份但每物理attempt新准入且无Key入proof。 | E6/E7/E13/E14 | SRC/API-FIXTURE/PROC/UNIT/UI-UNIT/CHROME；未执行 |
| S71 | P13 / 保存价源产生正向CNY估算 | 先经实际存储/API保存flat ready，无N也得到管理面精确CNY报价+版本，之后混合unknown total未知；学生仅Token/点数，不默设N1。 | E14/E15 | SRC/API-FIXTURE/UI-UNIT/CHROME/UNIT；未执行 |
| S72 | P13 / 分时边界或来源不能确认 | 有效时间/时段边界/跨段/实际binding不清均cost/total未知，不能估已知小计、供应商实账或用导入代硬界/终帧。 | E14/E15 | SRC/API-FIXTURE/UI-UNIT/CHROME/UNIT；未执行 |
| S73 | U10 / 价格和点数分别可读 | admin售价元/未设置/显式0区分，学生五类R中文点/百万Token，原Token区无现金、无点兑元或夜间自动折扣。 | E9/E11/E16 | UI-UNIT/CHROME/API-FIXTURE/PLAN/SRC/UNIT；未执行 |
| S74 | U10 / 套餐错误安全中文反馈 | 实际套餐API detail code/message/error_code→原客户端已知翻译；未知安全中文，无秘密，拒绝保草稿，unknown不误作拒绝。 | E9/E11/E16 | UI-UNIT/CHROME/API-FIXTURE/PLAN/SRC/UNIT；未执行 |
| S75 | U11 / 导入后仍是套餐草稿 | 有套餐草稿进入同页整宽导入保存price，只价格成功；无N显式阻派生；保存N、只读R后仍要另存模板，不开通/发点。 | E12/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S76 | U11 / 草稿与全零价格 | 未知条件/类别/映射/缺价仅draft，完整明确全0来源可存但收费发布拒绝；不静默降级ready、不补0/最低费或免费许诺。 | E12/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S77 | U11 / 分别丢响应与规则更新 | price/N/template三条原ID独立丢响应/查询/同ID重送；另窗head/N冲突保JSON/选择需显式重预览，不换latest，不丢原期权益。 | E12/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |
| S78 | U11 / 窄屏和学生公共事件 | 三桌面×四主题实操长ID/P/N/R及dialog首尾/键盘/字体/aria-live；同时真实学生深层公共投影不漏P/N/URL/配置，非只UI隐藏。 | E12/E14/E16 | SRC/UNIT/PROC/API-FIXTURE/UI-UNIT/CHROME；未执行 |

输入原文WHEN/THEN、文件行号、任务映射及证据类型见[coverage-map.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/coverage-map.json)；同表中REAL-PROVIDER-GATED只表示门禁，不表示调用已授权或已运行。

## 6. 独立实验的精确断言

### E1：定点计额、传输与显示精度

以十进制字符串和整数/有理数 oracle 检验 `C=ceil(sum(Nc*Rc)/1_000_000)`，在非缓存输入、输出、缓存读/写等全部适用互斥类别加总后仅舍入一次；reasoning 已计入 output 时不重复。使用最小非零、6位小数边界、较大整数、超过 JS `2^53-1` 的受支持数、SQLite/契约支持范围边界。核对账库→JSON→前端显示→操作回传全程保真；超支持范围应明确拒绝，不能溢出或静默 Number/float 舍入。前端显示极小非零不能变0，使用千位分组而非缩写。

缺失/冲突/estimated usage 不当C=0，缺适用费率/语义/上界在调用前拒绝；不得调用 `cost_summary`、未知价格 fallback 或字符估算作结算。原Token/诊断用量仍独立，不与点数账混算。

U 必须针对实际即将发送的最终 wire 完整请求验算，覆盖 system/history、工具 schema、兼容改写后的输入、SDK/adapter 最终输出与隐藏推理限制，以及缓存最高适用费率。分别改变这些因素的 fixture，核验 U 覆盖可信 C；未能证明上界，或最终请求不符冻结准入边界时，最末 SDK/HTTP send 必须为0。保守完整上下文上界可以接受，但须记录来源、最终参数和生产可用性限制；不能凭 prompt 字符数或模型名猜测补足缺项。

追加AFTER用例（尚未执行）：metrics U若采用保守的完整固定输入硬上限，短请求也可能在余额仍大于0时被拒绝。须核对实际拒绝原因与U/可用余额的关系、原草稿保留及明确恢复路径；不能向学生承诺“余额大于0即可发送”，也不能将保守拒绝改为放行。

### E2：独立进程的最后余额与硬 egress 门禁

在 Windows 使用两个真正独立 OS 进程（独立PID、独立连接、同步起跑屏障）共享同一私有账库，跨 workspace/模型/会话/worker竞争；支持的 Linux 环境若可用另执行同矩阵，未执行平台明确列缺口。跨 OS 是平台复验，不将共享SQLite扩张为跨host部署承诺；多host/多库不具备权威事务访问则拒绝收费。

Windows私有SYSTEM_ROOT/SQLite另查实际 `Get-Acl`/DACL：所有者、继承和每个访问主体，与同一DB的跨进程事务证据一起留存。Windows `stat` 显示0666不能独自证明DACL公开；旧POSIX 0600断言的失败须与固定原版HEAD比较。03不修改全局helper或系统ACL来消除断言，不代签未执行的Linux/生产权限；06尚未启动的candidate wrapper不能视为环境已验。

| 非生产争用 fixture | 初始条件 | 硬断言 |
| --- | --- | --- |
| 最后普通总点数 | B仅够一个U，W够两个，无包 | 最多一准入/出网；B/W同额held、非负 |
| 最后原周限 | B够两个，W仅够一个U，无包 | 最多一准入/出网；不能借B越W |
| 最后包余额 | 普通可用0，包G仅够一个U | 最多一准入/出网；包不占W |
| 普通+包联合最后份 | U12、B/W可用8、G4 | 分摊原子，只有一组8+4 hold，不部分拿池后再失败 |
| 另一个账号 | 相同时间独立预算 | 不被前账号消费/hold/CAS污染 |

独立进程不是两个协程或 mock store。检查唯一attempt、条件更新、事务串行与持久fence领取；同attempt跨worker仅一次mock egress，stale fence拒绝。锁/存储失败、权益/模型拒绝、上界不可证明时最末SDK/HTTP调用为0。升级/加包/准入同时竞争须在同库串行，旧源修订不能借并发重用。

### E3：四类管理幂等、丢响应和 CAS

这是原四类权益管理操作；新增价格/N两种写操作的独立版本和原ID见E12。所有可调用模板fixture先真保存price/N、rates-preview、服务器生成R，不再直接注入raw率或meter_id绕过；只有纯charge_units数学单测可直接给整数率。新来源head约束与旧成功原ID先返结果同时验，不能移掉原幂等短路。

四类为模板保存（套餐/包两条分支）、首次开通、升级、加包。每类覆盖双击、成功后丢响应、查原操作、重送同ID同内容、同ID异内容、新ID旧修订、同一合法管理员两个独立会话并发、明确拒绝/事务失败、未知结果保留。**原ID/摘要成功结果优先于已推进的CAS**，包括其后已有升级/到期时；不得错误重发或误报冲突。

| 类型 | digest/请求必须区分的字段 | 原子与不允许项 |
| --- | --- | --- |
| 模板保存 | 类型、模板ID或新建、expected基础修订或新建无旧修订、完整内容 | 只生成一个版本及审计/结果；不要求学生账号/period；未确认/未保存版本不能引用 |
| 首次开通 | 可信actor、目标学生、冻结套餐版本、实际来源 | 无源period/源权益修订；事务生成一期/T/开始/锚点/到期/结果；已有期拒绝 |
| 升级 | 目标学生、period、源权益修订、目标版本、实际来源 | target.level严格更高，D=target.T-current冻结T>=0，target.W>=current.W；只发D、原期不变 |
| 加包 | 目标学生、有效period/源权益修订、包版本、实际来源 | 固定G/池来源/原到期；两个不同操作可两包，重复只一包；无手调余额/模型/延期 |

升级例仅作fixture：当前T100、B已耗30/held10、W20已用5/held10；目标T150/W30，D50、B可用110、当前W剩余15。再升更高只补相邻差，不能从初始T重算。确认原操作只证明本次审计，之后另取最新权益修订，迟到旧结果不能覆盖后续升级。停售禁新引用，既有权益与包不撤；平台模型停用另缩交集。缺售价不是免费，来源说明不是支付凭证。

### E4：自己的 hold、FIFO 与守恒

必测 U12/base8/pack4/C6：普通消费6、原周消费6、释放普通2+包4，包消费0；U不作C、W不是第四钱包。再测普通不足C、两包同到期按 `(发放时间,grant_id)` FIFO、并发其他attempt hold、重复/逆序settle、可信partial失败/取消。分池之后不得重新ceil或抢他人hold。

普通池/每包均满足 `issued=consumed+reserved+expired+available`，`0<=pending<=reserved`；周只满足非负限制约束，不计入issued。同一权威快照 `admission_available=min(B_available,W_remaining)+sum(G_available)`，B/W/G不得三数相加，也不得把held或pending再扣一次。

### E5：故障、unknown 和跨周/升级/到期

S53专项（未来候选冻结后独立执行）：严格adapter最终usage先在独立事务保存不可变server receipt，绑定原actor/account、operation/attempt/fence、meter/wire及冻结计量证据。使用实际SQLite settle触发器故障，证明receipt已提交而settle回滚，再重启同DB，通过真实admin-only `POST /api/plans/operations/{operation_id}/reconcile` 仅重放既有服务端receipt。不提交客户端金额/usage/evidence，不请求提供方、不建新attempt，最末egress为0。覆盖可信0usage、receipt缺失/保存失败、冲突、学生/unknown拒绝、重复幂等及actor/proof审计；原周/期/每包分摊不挪，跨到期释放归expired，无证据继续pending/held，禁止TTL退点或盲重发。全库不可用时不能声称receipt已保存。当前只是oracle，未运行。

故障点至少为预占提交前/后、reserved取得领取后但派发授权前、dispatching标记后/最末mock发送前、外部mock可能受理后、usage返回后/settle前、settle事务提交前/后丢响应。重启必须使用相同账库和attempt，检查checkpoint、fence和结果；删除/回滚fixture不得删pending或覆盖消费记录。

reserved 仅凭可审计明确未发证据才能全release；dispatching即使实际还未发也不能靠lease超时猜测释放。timeout/断流/crash/缺usage变pending_reconciliation，普通/原周/每包hold保持，查询/恢复不能盲重发。第一次unknown占住最后额度后，第二次新请求最末SDK `create=0`。额度/权限异常穿过base泛异常/Stage2/外层fallback仍是拒绝，不能变免费许可。

C>U时不负余额、不偷偷补扣：保持pending并**在权威库持久停用该计量路径**，重启/另一worker同路径也必须拒绝；不能仅内存flag。账务异常/结算失败阻止后续消费，并保留原hold，不能像诊断log失败一样继续。

用受控服务器时钟检查原UTC开始+7×24h半开窗：边界前/边界整点/后、非午夜、夏令时/本地显示不改变UTC锚点、最后不足7天窗口。`next_boundary<expires_at` 才有next_reset_at；相等/超过、无有效期/已到期返回null且不建未来桶。周切换只建W，绝不发T、结转W或清已耗/hold/包。

明确未派发而跨周/升级/到期：证明未发后安全release旧hold，再按当前快照新准入；已可能发则旧period/week/model/rate/分摊冻结。旧周可信C只记旧周；未耗普通在期有效时回同一期B但不增新W，包回原包；到期后release归expired，续开新期也不把旧unknown/余点转入。升级不改原期/锚点/已耗/held/pending/包，高W即时保留当前已用和普通hold，历史闭周不变。key retry/辅助新attempt重查当前值，旧unknown不变。

### E6：安全模型选择与 durable 重发

逐 `role=user` 的 ordinary/learner/custom/缺policy 历史用例、未开通/到期/模型停用/不同套餐/旧grant/个人OAuth核对安全候选与执行。候选交集不泄露全catalog/私有别名/凭据；包不扩模型；KB/工具/学习policy原限制独立。保留升级后合法选择，非法/未选明确重选，禁止global active或静默换付费模型。

HTTP/WS 新消息、续聊、导入、failed/cancelled传输重发、重连/replay、明确retry/regenerate分别验证 operation/execution/attempt关联。相同submission/digest返回原执行（failed/cancelled也不再次执行），变化body拒绝；明确重试才新execution、新准入。回放egress=0。取消/断流保留内容/附件/草稿，附件不能恢复时如实提示；旧选择不影响在途或历史。

### E7：provider 到辅助/后台的逐出口接线

候选 registry/工厂的**每一种**实际可到达 provider/native/direct SDK 必须列出独立行、最末 send/create 节点、上界/usage语义和fixture结果；不以只测一个OpenAI adapter代签全部。至少包括 chat_completions/responses、Azure/native、各内置provider、stream/nonstream、诊断measurement外层/内层、兼容fallback、图片去除Stage2、429 key轮换、受控provider retry、直接SDK `max_retries=0`。没有被证实完整计量的路径应对学生关闭，离线fixture仅验证计数/接线；真实校准另列未执行。

逐 adapter 留存最终 wire 参数摘要和 E1 的 U oracle。每次 fallback、Stage2、key 轮换或重试均针对自己的最终请求重新验证完整输入、工具 schema、输出/隐藏推理限制、最高缓存费率与冻结边界；不能仅凭 gate 存在签收。最终 SDK/HTTP 节点参数与准入不一致或上界无证据，send=0。

| 调用/主体 | 独立核验的硬结果 |
| --- | --- |
| 主聊天/新执行/provider-native/key retry/Stage2 | 每次最末请求独立持久attempt和当前准入；先前未知hold不全退；余额不足下一create=0 |
| DONE后title（含换SESSION_TITLE任务模型） | 原认证学生账；标题套餐/余额不满足不发SDK，首消息截断fallback、不撤回答案；主DONE非最终扣点 |
| context summary/Reason/Brainstorm/CoWriter | 同operation父子归属/新attempt，任务模型也属套餐；工具kwargs不能改平台key/model或admin豁免 |
| memory create_task、_runtime、audit | create_task前固定可信account和持久job/operation；恢复缺主体拒绝，不按user_label或global默认执行 |
| cron | 独立后台operation可信持久owner；重复派发幂等、缺身份/套餐暂停，非学生账不静默转admin |
| Partner web/绑定私聊/nested local/backup | 切synthetic scope前固定可信account，全部子调用继承/重校验；未绑定、群聊、匿名、恢复缺主体拒绝学生消费 |
| LLM搜索/工具内LLM | 名称不能豁免模型/上界/usage/账；纯非LLM沿原权限 |
| admin平台运维测试 | 仅真实admin身份生成内部模式，单独审计，不扣学生、不接受客户端开关 |

credential-owner与billable-account独立核对，保持既有owner helper；客户端account/sender/user_label/metadata均无法覆盖。响应/trace/账记录不含key、敏感URL、headers或原文。关联辅助全部终态和pending集合由服务器汇总，只有全结清才能报最终扣点；独立后台作业单列账。

同步调用不能借async边界遗漏：Perplexity/Doubao等同步LLM搜索、GraphRAG completion及后台suggestions也核对末端计数/可信主体。准备被拒绝的任务时检查文件写入、索引/队列创建、subprocess和网络计数均为0；不得先做GraphRAG副作用再遇LLM拒绝。支持但未能证明可靠计量的入口关闭学生执行，不缩减验收范围。

### E8：外CLI/remote禁止与全配置权限/脱敏

外CLI（Codex/Claude/Grok/Hermes/OpenClaw等）和remote agent覆盖subagent tool、直连message、连接/执行入口。计量/归属/上界不闭环时学生执行必须在spawn、SDK、HTTP/WebSocket connect、写配置/安装等副作用前拒绝，分别计数为0；不能改名非LLM规避。local Partner仅在E7闭环时保留；纯非LLM原资源授权继续生效。

| 配置族 | 方法/入口覆盖 | 学生与管理员断言 |
| --- | --- | --- |
| 模型/provider/key/URL/default/task/embedding/search/语音/图视频 | GET完整/草稿/状态、POST/PUT/PATCH/DELETE、启停、test/probe/安装 | 所有role=user历史policy/preset拒绝读取/管理/测试；唯一admin的两个会话保留原管理能力；第二admin创建/提权拒绝；安全状态只必要字段 |
| 解析/RAG/KB | 多RAG config GET/PUT、preflight、active-model、model-compatibility、KB创建/更新服务覆盖字段 | 学生上传/名称/授权查询可用；服务key/URL/model覆盖在外调用/文件写前拒绝 |
| OAuth | start/status/complete/cancel/logout、公开callback owner/state/过期/一次性/重放 | 学生个人overlay不加载；admin发起state才能callback，错owner/学生state/过期/重复无连接副作用或秘密 |
| MCP/CLI/智能体 | enabled、catalog/list、安装/连接/测试/服务参数、直连/工具路由 | 不泄全目录/私有别名或个人配置；学生管理副作用0，授权非LLM使用保留 |
| legacy/system/capability/task | legacy system test/health诊断、settings/capabilities、任务模型绑定 | 只禁管理缺口，复测已存在require_admin/can_write；不靠UI disabled |
| setup与工具kwargs | inspect/config/write/apply/credential引导、service override及client admin flags | 学生不可获取/改服务配置，拒绝前无外调用/文件修改；额外参数不能绕过内部scoped runtime |
| 个人偏好/学习资源/旧grant | theme/界面及回复语言/profile、原资源授权；历史模型字段重复/改写 | 个人操作保留；旧配置保留但不加载；资源编辑不清历史字段，改模型授权拒绝、原值兼容不扩权 |

从路由表、OpenAPI及工具注册枚举实际入口/method，生成本轮只读核对清单并留未覆盖名单，不声称“所有API”而未查询。使用无效秘密哨兵检验JSON响应、WS事件、trace、错误、可见日志、HTML/预载JSON/学生配置store；既不读真实key也不把秘密塞到可展示tool kwargs。auth关闭本机admin行为与真实学生认证单独记录，不以关闭认证冒充隔离通过。

单管理员新增负例（01转交05只读发现，未执行）：完整配置bootstrap admin，但磁盘 `users.json` 只存普通学生。用合法bootstrap身份走实际admin角色API提升学生，应拒绝且文件字节/学生角色/有效单admin集合不变，无学生权限副作用；bootstrap overlay不能被写回JSON。另覆盖无bootstrap、不完整bootstrap配置的原行为。源码入口 `deeptutor/multi_user/identity.py`，测试 `tests/multi_user/test_admin_role_contract.py`。跨进程身份RMW和shared runner尚无独立证据，不能以点数库跨进程事务通过替代身份隔离或sandbox验收；超本期设计作为01发布风险处理。

初次加载与hydrate/预载期间同样验证：`CapabilityAccessContext` 无身份/未知角色必须安全等待，不先默认admin渲染/加载服务配置；SettingsStore区分个人偏好保存与平台服务保存，学生不能因平台写被禁而丢失语言/外观/资料保存能力。同一合法管理员的两个独立会话保留原授权能力与同一可信审计actor；另覆盖管理员/学生边界及第二管理员创建或提权被拒。

### E9：契约与UI状态，不把unknown写成失败或0

独立运行相关API/前端unit与`contracts:check`、typecheck、lint、i18n、build；生成契约仅由02窗口完成，03当前准备不生成。记录测试框架实际收集项数；Node测试使用其真实node入口，不把未收集的`.test.ts`当Vitest通过；依赖/Windows TEMP/权限失败与产品断言分开保留原错误。此前任何轮次通过不能移用到新candidate。

状态包括未开通/到期、周不足B有余、B耗尽新周、有效包可补联合U、包不足、有包无模型、单模型/无选择/停用、加载/查询错误/—、held/pending、准入中、DONE后辅助结算、unknown、断流/恢复/明确新重试、跨周server尚未确认、短末周null。同一快照余额公式、不再双扣held/pending、Token独立、最新快照时间/显式Asia/Tokyo；无新低余额阈值/未知费用或“免费/退款”。

两模板加载失败禁保存，dirty/savebar和字段错误保留；未知保存/开通/升级/加包保留原ID/提交快照、禁盲重送新ID、查原操作、未确认版本禁引用。明确失败才“修改未生效”；CAS失败刷新预览、保留选择。旧成功结果仅确认原审计，随后取最新权益；迟到响应不能盖后续升级。离页/切模板/取消/刷新的未保存保护保留草稿与未决ID，继续编辑是可达默认选择。

01转交08审阅的增量AFTER oracle，仍须02释放/01冻结后才实际执行。本轮只补计划，不将以下交互记成通过：

| 交互检查 | 未来独立动作与硬结果 |
| --- | --- |
| 管理结果unknown后关闭预览/Esc | 故障fixture让原经济操作已提交但响应丢失；关闭或Esc后仍可从真实页面查询原ID，提交/开通/升级/加包保持禁止，原ID与提交快照跨重开/刷新保留；不得关闭弹框即解锁或换ID重送。 |
| held占满可用余额 | 注入已预占但未消费的同一服务器快照；显示预占/核对及held/pending来源，不能写已消费耗尽、免费或退款；解除/结算后仅采用新确认快照。 |
| 升级预览 | 真实打开预览，旧冻结T、目标新T和服务器D同时可见；D来自服务器、与当前权益版本匹配，不用客户端重算/累计差额；CAS后刷新预览且不丢选择。 |
| 当前grant模型摘要 | 先建立历史grant与当前有效套餐不同的fixture，再从真实管理员授权页查看；只读摘要来源为有效套餐交集，历史grant不得继续显示为当前模型授权或扩权。 |
| auth查询网络失败与恢复 | 拦截真实认证状态请求使其失败，checking必须结束且收费禁行；从实际重试控件或重载再真实发起auth查询，恢复后才按可信身份判断。不能仅在组件外套宽auth mock宣称恢复完成。 |
| 手动建议“换一组” | 通过真实入口丢失首次响应后查询原ID结果，同一动作重送不再出网；只有用户明确新动作产生新ID/新准入，保留可信学生账及最末调用计数。 |
| Partner群四条收费动作 | 从冻结候选路由/界面明确枚举四条实际动作及URL/方法，逐条真实触发、丢响应、原ID查询/重送和明确新动作新ID；不能拿某一个群组件内的宽auth mock或单一路由代签四条。核对可信持久主体、父子operation、每attempt及最末egress。 |
| 原经济操作丢响应后重送遇401/403/429 | 先令管理员保存/开通/升级/加包已提交但响应丢失，再让同ID重送遇认证失效/禁止/限流；这些重送响应不能清原ID/提交快照或宣告原操作未生效，禁止改新ID经济操作，恢复后仍可查询原结果，仅原权威结果解锁。 |
| unknown恢复遇sessionStorage写失败 | 在同一丢响应流程中令真实页面的sessionStorage写抛错；保留可恢复的原ID/提交快照，显示阻塞并保持查询路径，不可因持久化失败清pending或生成新ID；重开/恢复采用原权威结果，记录实际storage失败与请求次数。 |

这些动作各留浏览器事件/实际请求次数、服务器operation查询、最末SDK/HTTP计数及账前后快照；不能将仅组件渲染或fixture HTTP server的响应当成真实业务路由闭环。

### E10：Chrome同条件前后图和可访问操作

仅桌面：1024×768、1280×720、1440×900 × light/dark/glass/snow = 12组合。每个组合对同页面/同角色fixture/同内容/滚动位置/菜单或dialog状态/主题/字体加载条件采 BEFORE 与 AFTER，记录浏览器UA、DPR、zoom、实际innerWidth/innerHeight、语言、Asia/Tokyo、fixture digest、账号测试ID、URL、BUILD_ID、源hash及客户端资源hash。Chrome viewport覆盖操作和JPEG截图已查实际能力文档；不能拿IAB/自绘HTML/mock仿页面冒充固定HEAD产品图。mock业务数据的真实产品Chrome与真实provider仍分层。

| 基线页面/状态 | BEFORE内容 | 对应AFTER核对 |
| --- | --- | --- |
| B01 admin原侧栏/授权页（AdminShell、access/GrantEditor） | 原管理布局、现有模型授权/资源字段，只读打开，不保存 | 相同上下文只读套餐摘要/新增套餐入口；新套餐页另标“无同页前图” |
| B02 学生现有Usage页 | 原Token/用量/状态，使用固定fixture | 同Token上下文新增普通/周/包及快照；不捏造基线不存在的余额 |
| B03 学生聊天ModelSelector打开 | 固定会话/候选/选择/菜单，同内容 | 套餐候选说明/仍合法选择/失效反馈，菜单和按钮完整可达 |
| B04 学生现有配置入口/深链接 | 真实基线侧栏/入口/授权状态，不调用test/OAuth | 安全无权限状态/我的套餐返回，配置表单及预载不泄漏 |

准确路由由固定基线UI/源码和06交接确认，不批量猜URL。baseline尚无套餐页时，完整记录admin旧侧栏/授权及学生Usage/模型/配置；新的模板/升级/包弹框属于新增状态，AFTER独立说明“没有可比BEFORE”，不能制造假前图。字体/Markdown/KaTeX/代码的原版参考与任务BEFORE不同，不能将不同内容/版本的原版图写成同条件前图。

实查普通UI、Markdown/标题、数字、代码、公式中拉丁/CJK的 computed font-family/size/weight/line-height/FontFaceSet和可见字形，Geist/Lora及CJK fallback的加载资源/失败另记。computed font-family或`document.fonts.check`只证明声明/加载条件，不单独证明具体中文glyph实际采用哪个字体；若Chrome实际rendered-font取证能力不足，按局限列出，不能签精确glyph。套餐不新增字体或悄改Markdown字体，比较当前各区域策略。

每个组合实际操作：Tab/Shift+Tab焦点顺序与可见性、菜单键盘选择/Esc返回焦点、dialog可访问名称/role/aria-modal、初始焦点/陷阱/返回检查、背景不可交互、关闭后原触发器焦点；状态对应aria-live/重复公告边界。检查1024长余额/多包/小数、1280矮屏完整预览和底部按钮可达、1440原密度；不仅检查scrollWidth/HTTP200。检查console/network资产/API错误、消息/确认首尾可达、输入与拒绝/断线后保留；未实际查询的network或无法验证的屏幕阅读器播报单列未验。无移动端；真机和学生试用不得由Chrome替代。

截图目录严格在仓外 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/`，命名建议 `B01-admin-access-1024x768-light-before.jpg`，其余按B编号/视口/主题；中文索引逐图说明角色、状态、SHA/BUILD_ID、fixture和限制。viewport图保留屏幕上下文，长页/弹框补关键滚动图，不裁去错误或禁用状态。AFTER目录待候选窗口另授权。截图和清单不入Git，不覆盖06环境产物或旧证据。

### E11：JSON、两种金额精度、N与整体一次舍入

仅用06合成输入；先独立核对数学期望，再在冻结版本独立执行parser/API/浏览器，不能以本轮算术代替实现测试。售价price与供应商P分开：售价null/0.00/合法2位精确字符串分别保存，P允许0.123456等6位，超过6位或18位整数拒绝而不截断；非CNY/负数/JSON数值/指数/非有限/非ASCII拒绝。不兼容旧USD请求、FX或旧值重标；不清主data/旧pending。

N为1–18位ASCII正整数字符串；拒0、负数、符号、小数、指数、布尔和Unicode数字，无N不默建0/1。N=9007199254740993与42位R经JSON/契约/前端输入、保存、查询、显示不经Number；P×N用完整整数，不受Decimal默认精度截断。按arithmetic-oracles.json：R=864192/70007/1400000，互斥Token3/1/5，总分子9662583只ceil为10；逐类11为错，分普通/包不再舍入。现金0.000001380369元是另一个精确量，不能先按售价精度或乘当前N结算旧attempt。

JSON检查UTF-8、schema_version=1/CNY/1M_tokens、1MiB/1000行边界、重复JSON键（含嵌套）/重复真实绑定行/秘密字段；不能用JSON.parse后最后值获胜掩盖重复。无效schema/秘密/超限拒绝；未知计费阶梯、模态、类别、价或映射逐行/字段路径列阻塞，只能明确draft，整版本不得部分ready/静默丢字段或补0。原未知条件摘要保留私有，日志不打印整份JSON，source_url不被自动访问。

flat与daily_bands都验；时区只按UTC/Asia/Shanghai，RFC3339必须有时区，生效结束晚于开始。检查00:00/24:00、全天覆盖/缺口/重叠、02:00和08:00前后及UTC转换，半开区间不替供应商证明计费归属。五类priced/included/not_applicable/unknown齐全；包含链有证据、不循环/重复计费，CoT含output不二加，未知cache_write不猜0。完整条件才取每类最大价；未知billing_time_basis只有最大价完全不依赖它时可生成保守参考R，现金仍未知。全0有证据价可存ready，当前收费模型发布/R/U>0仍拒绝，不补最低费。

### E12：价格、N、模板三个不可变版本与各自事务

经实际认证的唯一admin两个独立会话及OS进程，共享06单一plans SQLite；完整JSON和基础修订经preview后确认。分别验证price_version、conversion_version、template_version的稳定operation_id、actor/kind/规范化内容/基础revision/proof摘要、CAS、审计及结果原子性。价格/N/模板保存各只写自己的版本；不改目录、账户权益/T/W/G、不发点。纯数学可直接给整数率，所有创建可调用模板的conftest/API/接线fixture都先真保存价/N、rates-preview再server派生，拒raw rates/meter_id和内部测试旁路。

先保存ready A，再保存draft B：版本都不可变，draft不替换current_ready；后续新模板显式选当前ready与当前N/两类服务器revision，不能悄取latest或拿draft当ready。save_as=ready遇阻塞应明确拒绝，不静默降draft；修正另存新版本，不就地激活历史。无N可存价格，N版本无价格/套餐副作用。未知类别使整价版本draft，不将已知行先发布。

价格/N/模板分别覆盖双击、提交前失败、提交已成功但丢响应、查询原ID、同ID同内容重送、同ID异内容/类型/actor、新ID旧CAS。故意在成功后推进head、停用目录，再原body/原proof重送，必须先_repeat返原结果，不能先查新目录或CAS。合法数值的格式/键序/空白规范化同摘要；改变绑定或proof则不能复用ID。两OS进程同基础修订竞争各个head，最多一新操作成功；不同price/N head独立CAS；模板生成/开通同时与价/N更新竞争须同库串行，要么按显式来源完整成功，要么冲突刷新，不混合两次预览。

在版本分配、版本写、审计/结果之间注入失败并重启同DB，记录各表前后行/单调revision/current_ready/currentN/操作查询；无半版本或多发点。只检查预览的逻辑表无写、网络/配置/发点计数0，不以WAL文件字节不变替逻辑事务。未知操作还需E9的401/403/429/sessionStorage失败组合，保留各自原ID/快照及查询，不借关闭工作区/弹框清pending。

### E13：新发布来源与旧期冻结、逐物理绑定漂移

建立price A/N A/server模板A并实际开通；保存新价/N B、draft C，分别查询current_ready/currentN及原期/attempt.rate/receipt rate_proof。新模板/新开通/升级必须明确引用当前ready、当前N和两类expected revision/rate_preview_digest；伪raw rates、meter_id、旧来源、换proof、新head后继续旧预览均拒绝，不能保存时取latest。原成功保存/开通/升级同ID同body重送优先返原结果，即使head/目录已变，不再发额。旧无来源开发模板不补假provenance，不能新发布；已有账/hold不改写或清除。

价/N变动、旧价不再供新发布或来源有效期变化，实际绑定未变的既有有效期新attempt必须继续原来源/N/R，不能一查新head就拒绝。现金cost_price_version可取调用时有效新ready，与原rate_price_version区分。递进升级按当前冻结T差额D，目标当前来源只影响新权益/新attempt；原开始/到期/锚点、已耗/held/pending与包不变，已可能发attempt仍原率/分摊。更新N后标准addon仍只补G/同到期、不换余点、不改R/模型/周额；过期仍拒绝。

在同profile/model ID与同meter下，将实际API model从mini改4o；另改单独provider、连接引用、endpoint或无证明别名，候选与实际SDK门禁必须复用同一冻结绑定核对。准入前可见漂移应不预占/不派发；解析后最终wire.model/endpoint变化也send=0，已持久未发hold按确知未发证据安全处理，不能计新型号旧价。正常轮Key不改价身份，但新物理attempt仍单独准入；Key/header/凭据URL不入proof。正向保持绑定不变的旧期调用要能通过离线adapter，不能以全deny冒充此组合通过；已可能发/unknown重启仍仅沿原proof/receipt核对。

时间刺激分开执行：新模板/开通/升级拒绝尚未生效及已过期来源；effective_from起点允许、effective_to终点按半开拒绝。另用同一实际绑定对照既有有效期的后续attempt和标准addon：即使来源后来过期或更新N，仍应沿原冻结R继续，不能把新发布校验施加于原期消费。

### E14：学生各层显式白名单与管理面权限

用真实admin/user认证、未知身份和既有各学生policy/preset，覆盖pricing GET/preview/versions/conversions/rates-preview、原templates/operations每个实际方法。学生在DB/文件/目录/网络副作用前被拒，无私有版本读取或创建；既有个人主题/语言/学习入口保持。admin可见完整无秘密P/N/来源，不能把正确admin权限也全拒绝。来源URL不触发请求，错误、审计和日志不能回显Key/header/完整价目。

PublicPlan字段仅template_id/version/name/level/total_units/weekly_units/duration_days/models；PublicModelRate仅公开profile_id/model_id/label/rates_units。嵌入带唯一无效秘密哨兵的私有price/conversion/N/来源URL/真实连接/endpoint proof/未知嵌套字段，核对/plans/me、所有学生operation/settlement、候选、RESULT/cost_summary、错误/trace/前端预载及学生CLI输出/导出。逐层显式DTO白名单，不用public_units或前端隐藏代替；admin操作ID不能被学生自身查询路径读出。公开attempt.snapshot仍原period/week/entitlement三字段，私有rate与receipt proof可追溯不外泄。不能仅用关键词/金额子串扫描判定：合法公开R可能恰好与N数字相同，应按字段及语义白名单证明，同时保留有效Token/点数。

供应商现金金额/quote仅admin或可信本地管理诊断可读；学生cost_summary/CLI只Token/点数，不信客户端admin参数。测试无套餐admin也可用已保存可信P估算，学生接口不能借真实配置或错误回显旁路。旧身份bootstrap单admin、学生资源、unknown授权查询恢复与E8原边界继续。

### E15：保存价源驱动正向CNY诊断及未知传播

从实际已保存ready版本取P，不向测试mock直接塞一个报价对象就声称存储接通。先保存合法flat价、无N，真实管理业务链生成精确非零cost_cny及版本；无N仍不生成学生R、不默设1。再设N生成模板并开通，价更新后现金cost_quote冻结新调用当时有效价，学生仍旧R；旧调用报价不回算，draft/未生效/过期或绑定不符不能被latest无条件选中。

独立运行现行LLMStats、UsageTracker、labeled_step/loop、BaseAgent/能力结果、CLI、既有research TokenTracker和搜索直接金额出口的聚焦检查。每次call的provider/model/version/UTC时点与互斥usage完整才定点算；同名不同供应商、混合多模型任一unknown则total未知，不用首模型套总Token、已知小计或0吞未知。缓存为prompt子集/推理为completion子集不重复，两个观察面不相加；有可靠零与缺证据null可区分，极小非零不能格式化0元。保留Token/调用次数/搜索功能，不添非LLM点数或Usage现金页。

daily_bands以可证明request_start/request_end/provider_billed时点和来源有效范围计算，测试边界/跨段；无法归属或unknown则对应cost/total=null，不擅认供应商实账。第三方仅USD/裸usage.cost/币种不明也未知，无美元表/fallback/alias/FX或旧值重标；不得全仓替换LaTeX美元符号。正向flat/可证分时与负向未知都必须有执行证据，全部null不叫7.2/8.3完成；所有管理估算明示人民币估算、非供应商账单，学生出口按E14白名单。

补充双时间约束：把price_version创建/保存时间设在call之后，即使effective_from追填到call之前，也不得用后来保存价给早先调用新估价；同时核对旧已冻结cost_quote不回算。不能只测有效区间而漏掉版本当时尚不存在。

### E16：同页整宽导入、三种保存和新增前图门禁

先完成本轮39/36/78计划与准备验证，再按01本次续派只采固定CNY导入前B05，不做候选QA。先前06 paused/guard预载失败记录保留；现06已正式交runtime-ready，01已明确授权03在验证计划后直接续采。该报告SHA37949583fda6849f0fa698cf36f236d0af4f6de3c4d9b0c33b8721a936933232已按文件复核，仅说明收到交接，不是03已独立验运行。收到源3888项/清单90f156271ff40c3f02197574beed9e82c2ee1352ff59e5cf03688f272ceec29d、1427构建输入/3390 standalone/448服务资源、BUILD_ID sy6Jm7MQwA-aVrI1-LEo4、Web18484/API18483及PID27836/61216/launcher30992；均待03接收门禁独立核。只读真实Auth/Catalog/PlanStore页面，末端provider仅MockTransport；旧海外snapshot只支撑此合成检查点，不是国内支持。未实现JSON/N及旧手填率是BEFORE预期，不能记新候选缺陷。

必须使用可证明的专用新浏览器profile/context与新合成会话，不能复用主账号cookie或以清掉其他上下文cookie代隔离；sessionName/新标签页本身不足以证明隔离。Cookie不按端口隔离，18482原基线也不能被污染。按实际Chrome能力文档确认隔离；工具无法提供独立上下文即实质阻塞并留证，不能私自放宽。先独立核源/实际模块/启动命令/构建SHA、隔离SYSTEM_ROOT/DEEPTUTOR_HOME与DB/seed/DACL、URL/PID创建时间/health、adapter/guard及加载JS/CSS/font；实际核请求经18484同源代理至18483，build旧8001元数据本身不判错或正确。不得先采图再补源。

正式候选更须02 release与01冻结。未来从原/admin/plans“模型与计量”旁进入同页整宽PricingWorkspace：JSON文件/文本校验→逐行阻塞/新增变价缺失映射差异→官方Dialog保存价格或明确草稿；N独立保存；返回原套餐保留草稿、选择已保存当前价/N、server只读R，最终另存模板。导入/N/rates-preview不能开通/发额；三种成功各显示自身版本，不能把价格保存说成套餐已保存/已开通。无N/全0/draft/unknown/冲突分别清楚；旧N禁止新发布但原期不被误禁。丢响应/401/403/429/存储失败/离页/切页/刷新保持各自原ID/提交快照，查询原结果，冲突只刷新预览不丢JSON和原草稿；未确认来源不引用、无N不预填1。

1024×768、1280×720、1440×900×light/dark/glass/snow：实际用长ID/6位P/18位N/42位R/多行差异与dialog首尾操作，字段、错误、按钮可达，不只HTTP200/scrollWidth；Tab/Shift+Tab、Esc/回触发器、初始焦点/焦点陷阱/背景禁交互、保存状态aria-live、JSON粘贴/输入保留与console/network均实际记证。布局与官方主题/Geist/Lora/CJK/Markdown/KaTeX/代码策略复用，实际字体与资源加载分列；若无Rendered Fonts/完整HAR或读屏能力仍列缺口，不以computed声明代签字形/播报。三种保存的未决ID与draft跨工作区切换独立，新增工作区/dialog没有旧同态图就明确标注，B05只配对同页已有状态，不造假前图。原48与新B05各有来源/fixture/BUILD_ID/实际主题/视口/滚动/中文索引。

### E17：SiliconFlow严格meter与真实校准独立门禁

7.4/7.5/7.6保持未签。07/05交付的公开资料不等于03本窗重新核实的实时合同，更不是已跑平台。未来先审精确国内API型号/别名/0731与计价版本、全计费输入/全部生成含CoT的官方精确整数硬界、prompt/缓存双字段与推理包含关系、非流/完整流终帧约定。max_tokens不含CoT、非强制thinking_budget、关思考、1M/384K宣传缩写、超时/用户批准/有限样本均不能补硬界；Qwen3也不能替代V4目标证据。

离线严格meter必须有正向非流、完整流、缓存/推理互斥与重复/跨attempt/双字段矛盾/首个非空usage非最终/缺终帧/取消/断流/超U负例，逐物理retry/key计新attempt、先receipt后settle，无证据保原hold/pending。只放宽host或全deny不算国内支持；价格导入、CNY正向诊断与模型可售三者分开。缺精确硬界或终帧的路径只记录阻塞/未完成，不编数值U或预算。

真实校准仍当前批准请求0、费用授权0元，区别于真实成本未知；未来最多4个最小场景、并发1、1天测试套餐/30分钟执行窗只是待批方案。先补合同、冻结candidate和来源/N、给出每attempt及在途总风险人民币硬上限/停止核对责任，再由用户另批；本窗不建测试账号套餐/不读Key/不调用模型或metadata API。真实校准只验计量，不代教师数学审核、教学质量、真机D-01–D-03和学生D-04。

## 7. 历史原版BEFORE与本轮新增前图门禁

固定HEAD e2857e486ac1982ccd77537bbe14d7c275607053；副本 C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/runtime-baseline/source；构建web/.next-baseline，BUILD_ID YNkClvoap-LY8V8wUAmuq。v4 fixture SHA df63848379ba732575481427c27edf809f9c838b6fc6648c2f6662332a6c1d33；唯一admin qa-admin-a、学生qa-student-a。Web/API为18482/18481，未使用Desktop可变candidate。

跨日原服务终止后06按原build/source/guard恢复。03重新实际git archive逐字节比较3861源文件、447 HTTP资源SHA，差异0；独立查询Web PID35648/API PID26080、命令行和127.0.0.1监听。health为baseline-fixture-only、external_calls_enabled=false、quality_approved=false。自有接收证据qa-before/source-loaded-recheck-v4-20261015.json、processes-03-recheck-20261015.json，不是仅读取06 PID报告。

这是原前端生产构建+同步fixture HTTP server，不是业务FastAPI/真实认证或账务API。仅六字段UI偏好与严格原样catalog的UI应用流程例外可写，业务/模型/provider/消费入口仍拒绝。03只作合成认证/退出、导航、主题、聚焦/键盘和截图，未发消息或模型测试、未改授权/模型配置。

48个主组合留证完成：B01管理员授权、B02学生2026空Usage、B03空聊天展开假模型菜单、B04学生旧模型设置详情；各覆盖1024×768/1280×720/1440×900×light奶油/dark深色/glass琉璃/snow默认。54组B图选48组、6组旧过渡/首帧保留并以stable-r2替代；2组原版代码参考分列，本轮B/R共56组JPG/JSON像素尺寸另验。中文索引qa-before/中文索引-v4.md，SHA矩阵before-matrix-v4.json。历史PREP图不计此数。

这只是BEFORE准备，不是48项视觉通过，不签tasks6.2/6.3。主图为视口图，未证明全部下方控件/消息首尾可达。B03问候语按每图实际词句索引；AFTER须对齐内容/账号/菜单/视口/主题/滚动/tooltip/焦点，不能不同内容却称像素比较通过。套餐页/预览原版不存在，明确无旧同页BEFORE；AFTER未采。

48份metadata记录实际计算字体/字号/字重/行高、activeElement/focus样式、滚动和资源。普通UI保留Geist+CJK sans，标题等保留Lora+CJK衬线，代码参考保持monospace；3个观测font资源摘要匹配。但Rendered Fonts不可用，font-family/loaded不证明中文或拉丁每字形实际face，实际glyph未验；空会话无Markdown/KaTeX内容，未造消息或模型调用补样。部分原帧焦点环/tooltip有视觉过渡，计算focus与图片分开审查，完整焦点可见/aria-live/dialog未验。

ORIG-B01/P2：原版学生展开ModelSelector，从当前焦点原生Escape，后续独立读取仍展开；固定ModelSelector/useOutsideClick无Esc处理，候选修复等冻结后再验。OBS-B02为1024管理员授权名省略/窄列换行观察，未完整验hover/末尾可达，不只凭省略定严重度。学生旧模型设置1024“持续裁切”初步判断已撤回：稳定图正常上下布局，过渡图保留。

历史v1多admin已撤销；v2 PREP-B02缺17 GET/JSONL拼行，v3 PREP-B03主题apply403保留原证据；v4补齐重核后才采本轮。旧索引及初次preparation-result的0/48只是当时状态。首次尺寸检查缺PIL在写前退出，随后标准库JPEG断言56组；首次覆盖解析误设斜线，在写完成产物前被断言阻止，修正旧行空格后53/53及父要求一致。

同步fixture JSONL逐行解析，成功非GET仅合成认证/退出及受限UI应用，无成功消费/模型测试路径。但全日志含06自检，不能当03全部工程测试或完整机器egress审计。旧Chrome会话2条扩展来源fetchError原文在metadata，Oct15续采控制台为空；完整network/HAR未取得。06历史契约预探曾公开GitHub版本GET200，后补async/IOCP禁网并重跑，不能称整个环境历史零外联。

未验候选源码/真实认证与业务API、跨进程/重启账务、WebKit/其他浏览器、手机/平板/横屏/真机、触控/IME、消息首尾/草稿、真实模型/数学审核/学生试用；D-01–D-04未验。本轮CNY规划已更新但候选仍未冻结；06先前暂停记录保留；后续已交runtime-ready且01明确续派B05，03完成本轮准备验证后还须独立核运行与上下文隔离再采。原48图和原版fixture绝不改标为此真实FastAPI基线；细门禁见E16，等06新可用交接+01续派才采。quality_approved=false，不代批费用/模型/教学质量/正式启用。

完成准备产物后主动回报当前01并释放本准备窗口。只写qa-plan和03自有qa-before，未写业务源码/tests/contracts/tasks/06文件/主数据或Git。

## 8. 候选执行命令与报告门禁

本轮仅准备，02仍单一源码writer；收到release不自动开跑，须01另行冻结/派工。候选释放并获01冻结后在指定独立环境使用实际Python/Node路径，无新依赖安装；从C1–C11清单选择本任务必需测试并补齐E1–E17缺证据。命令形态为 `rtk proxy <隔离python> -m pytest -q -p no:cacheprovider --basetemp <新QA仓外目录> <实际存在的聚焦测试>`；独立OS进程场景必须报告真实PID与最末egress计数。只有获得未来窗口才创建QA harness/故障fixture，不在本准备写测试或操纵学生账。

以下是拟用命令，运行前须按冻结package.json/解释器与产物位置复核；本窗未运行这些工程检查。前端沿冻结仓库实际脚本执行 `rtk npm run test:node`/针对编译后Node测试、`rtk npm run test:unit -- <本change组件测试>`，以及 `rtk npm run contracts:check`、`typecheck`、`lint`、`i18n:check`、`build`。构建由02/06环境窗口产生，03只独立运行授权检查、核对加载资源与结果。依赖不足须报告原始错误和未执行项，不以检查脚本存在代替运行。

正式报告逐scenario列实际通过/失败/阻塞/未执行，附源码和03自己的执行证据；不能仅读取02报告、总计测试数、HTTP200或page宽度。缺陷编号 `PQ-QA-001...`，记录P0/P1/P2、SHA/文件hash、精确fixture与命令/步骤、预期/实际、影响、最末egress/账快照/图片索引及局限。只签已满足规格的QA任务，不修改业务源码，不自行派02修复；回报当前01 `01a0f3a7-9a45-7140-bd45-577b10021795` 后释放QA窗口。

实质发布门禁包括：全部可收费实际入口已前置受控计量；账/权限/unknown/超U/fence关闭失败；私有统一账和守恒；四操作幂等/CAS/原结果优先；36要求/78场景和39任务的对应证据；真实Chrome12组合或明确未完成；真实provider U/usage校准、教学质量、真机/学生试用、消费预算/正式启用/部署/Git授权分别保留。离线fixture不会自动产生真实provider“可靠计量”结论。

本轮准备更新独立部分不预勾6.2/6.3/7.4–7.6/8.5，不签模型/教学质量或真机。当前39任务读取快照、36/78映射、独立整数算术和旧133根层QA文件保全的校验记录存本轮隔离准备目录；完成或实质阻塞主动报01并释放，不在等待期间访问暂停环境、循环催任务或修改其他角色文档。

设计明确的pricing/原templates/operations/reconcile方法与权限/副作用证据分别列于 [api-evidence-map.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/api-evidence-map.json)；这不是已查询可变候选OpenAPI的穷尽路由清单。新增同页BEFORE门禁、历史证据与本轮准备状态见 [本轮中文索引](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-pricing-plan-20261015/README.md)。

01本次B05续派限定：固定中文、sole admin、QA合成基础套餐同一已存版本，12主帧要清楚显示“模型与计量”及现有手填率，三视口×四主题；可另三视口light顶部辅助。只允许合成登录/退出及中文/主题偏好，不保存/开通/升级/加包/改余额/测试模型。新图/JSON/中文索引在qa-before/cny-before-pricing新目录；完成或实质阻塞连同本计划报01释放。服务由06按本次process报告重核创建时间/命令后停止，03不按旧PID操作。

## 9. 本准备窗完成与B05接收处置（2026-10-15）

39任务/36要求/78场景/E1–E17映射、10份输入副本、独立整数期望及133个旧qa-before根文件保全校验通过；OpenSpec strict有效，仅证明准备文档。按01续派在E13/E15补明保存时间晚于call不可追价、来源有效起点/半开终点以及既有原期消费/标准addon对照。

CNY冻结接收由03独立核3888源、1427构建输入、3390bundle、13环境脚本、实际HTTP448资源（含72字体）哈希；两监听进程身份/UTC创建时间/命令与5路径私有ACL吻合。仅匿名CLI health/页面/未认证入口请求；没有认证后真实业务API、浏览器成功代理或hydration证据，不将其称为API集成通过。

ENV-B05-ISOLATION-01：可控Chrome仅用户1且只有viewport能力，about:blank快捷键后无可验证独立context/profile；未登录18484、未清cookie或改保护。B05主帧0/12，中文/主题/版本/滚动/字体调用与字形均未验。01已指示完成可执行接收后释放，不等06唯一*.localhost隔离诊断，待06证据与01续派再采。此为环境门禁，不列产品缺陷。

详见 [CNY BEFORE接收中文索引](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-before/cny-before-pricing/20261015T090740Z-03-b05/中文索引.md) 与 before-matrix.json。quality_approved=false；候选实现、真实模型/费用、教学质量、真机/学生试用及任务6.2/6.3/7.4–7.6/8.5独立部分均未签收。03仅向当前01回报并释放准备窗，服务启停仍归06，未修改业务/tests/tasks/其他角色文档/主data或Git。


## 10. v1.6.15候选独立验收结果（2026-10-24）

日期：2026-10-24（Asia/Tokyo）

候选身份：feature/plan-based-model-access-and-quotas@e8226b49；完整 SHA e8226b497eb3cbe4c48da6d79fca9b5dc86bd133；源文件 4024 个，源清单 SHA c6ebf1962575fc9ec3755f373c1136834c7fd461d6280f36311a7663527ae99e；standalone bundle 3390 个，BUILD_ID 8HjipLKyoz3i8mr6opPvQ；quality_approved=false。

## 独立执行结果

- 独立运行候选源树聚焦测试共 272 passed / 0 failed：Plans/attempts/access/points 130；API plans 52；call-wiring+journal recovery 90。证据类别是 UNIT/PROC fixture，使用临时 SQLite/fixture；不等于候选 HTTP 集成、真实 provider 或真实模型通过。
- 自有 SQLite ledger 探针只完成一小段幂等结算：同 attempt 重复返回相同结果，异上界重用同 attempt 返回 attempt_conflict，settled 重复结果相同，hold 归零。其余 unknown/周界、未发送跨周、双进程争用未完成；第二次探针因前序消费后请求上界不足返回 admission_insufficient，这是探针流程限制，不能判候选缺陷。第一次模板输入错误已保留在 direct-ledger-probe-failure-1.json。
- 真实 HTTP/Auth/PlanStore 复核未形成 03 结果：HTTP 探针首个匿名请求即 WinError 10061，因为 06 已按精确 process report 停止候选，随后 18483/18484 无监听。见 live-http-failure.json。06 的 smoke 只作为交接摘要，不作为 03 API 通过。
- 06 交接 provider 请求数为 0；本轮 03 未调用真实模型、真实 provider、真实价格/metadata API，也未提交成功业务变更。启动/停止、当前 PID、监听和 guard 日志仅作环境边界证据。

## 6.3 浏览器门禁

Chrome 只有用户1 profile，CUA 无新 context/profile 能力；06 的 hostname 报告仍标 browser_profile_isolated=false。因此没有登录、没有清理 cookie、没有认领旧 baseline，会话截图 0/12，主题/视口/模型与计量/字体/键盘/ARIA/滚动均未执行。状态：ENV-B05-ISOLATION-01，环境阻塞，不是产品缺陷。

## 任务与规格结论

逐任务、要求、场景矩阵见 scenario-result-matrix.json。

- 39 tasks：32 个是开发交接勾选，03 不代签；6.2 只有部分 fixture/幂等证据，6.3 环境阻塞；6.4、7.4、7.5、7.6、8.5 未完成。
- 36 requirements、78 scenarios：没有把 fixture、06 smoke、HTTP 拒绝或旧截图写成候选通过。旧场景最多标为 fixture/源码测试部分覆盖，新增 CNY/JSON/N/真实价格和浏览器场景保持未签。
- quality_approved=false；真实 SiliconFlow 硬界、完整流终帧、真实校准、真机 D-01—D-03、学生试用 D-04 均未验。

## 释放与限制

03 未修改业务源码、tests、契约、locale、tasks、02/06/07 文档、主数据或 Git；仅写本候选 QA 目录和本 change qa-plan.md。候选服务由 06 负责停止，03 未按端口误杀。

明确未检查：真实 HTTP、跨 worker 真实账务争用、Chrome 12 帧、WebKit/其他浏览器、真实 provider/模型、真机/学生试用；这些缺口阻止 6.2/6.3/7.4–7.6 和最终质量签收。
