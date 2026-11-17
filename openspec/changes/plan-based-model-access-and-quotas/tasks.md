> 未完成项的处置和上线顺序以 `openspec/launch-plan.md` 为准；下文提到的 execution-management.md 等过程文档已删除，可从 git 历史找回。

用户已明确批准 `执行 apply plan-based-model-access-and-quotas`，本清单进入实施阶段。已确认单一套餐/只向上升级/原到期差额/7天周窗/加包突破周限且同到期/不结转，以及本稿普通优先、多包FIFO、高档W即时且不降低、定点精度和逐attempt一次舍入。02按单一窗口实施，03在源码冻结后独立验收；真实消费、部署、日常启用、正式Git提交和推送仍分别受授权约束。每项写明交付与可观察验收，详细契约/文件范围见三个spec及design；仅有实际完成证据才勾选，协调记录见 execution-management.md。2026-10-15用户已确认开发中直接完整适配人民币、不兼容旧USD开发数据；第7节为本次新范围，旧25项自测记录保留，6.2/6.3未签，新范围不能由旧勾选推定完成。07本轮只改规划；02已release CNY基础7.1–7.3实现/开发自测窗，价格导入/源绑定由01另开扩展窗。

## 1. 确认方案和单一写入窗口

目的：把已确认产品规则和实施授权边界交给01，避免规划通过被当成开工。

- [x] 1.1 01整合本稿与08增量只读复核，仅提交普通优先/多包FIFO/高档W即时且不降低/精度舍入等设计建议及BREAKING影响；验收为明确的实施范围授权，不重开用户已确认期限/差额规则，不把OpenSpec校验当开工批准。
- [x] 1.2 02在单独源码窗口使用openspec-apply-change，按design实际路径提交必要修改/测试/生成契约清单及可恢复基线；验收不涉及旧change、主spec、无关代码、用户数据删除、package/env或未授权Git。

## 2. 套餐版本与后台开通自动产生权益

目的：所有权益/补点都有冻结模板来源，重复操作不产生额外点数。

- [x] 2.1 在既定权威SQLite库补套餐版本/单一有效期/周桶/独立包及审计记录，复用原操作/流水设计；验收拟新增 `tests/services/plans/test_points.py` 覆盖私有同库事务、各实际点数池守恒和周限不是钱包，失败不部分发额，不引入支付/订单SDK。
- [x] 2.2 实现套餐level/T/W/模型率与包固定G/无模型新期限的校验、冻结/保存ID-digest查询/修订冲突/停售；验收拟新增 `tests/api/test_plans.py` 覆盖保存不绑定学生/期、新建无旧修订、丢响应仅一个版本、同ID异内容/旧修订拒绝、等级不依价格/名字、不可靠模型拒绝，停售套餐禁新开通/升级、包禁新加包但既有不变，未设线下价格非免费。
- [x] 2.3 实现后台按版本幂等首次开通，记录actor/目标账号/模板/实际来源，无源期/源权益修订，事务内生成唯一新期/T/锚点/到期/结果；验收双击/丢响应不重发、已有期不另开、到期新期不结转普通/包余点，无手填模型/余额或线上付款成功。
- [x] 2.4 实现低→高升级资格及源权益CAS，服务器按当前冻结T算非负D，只补D并即时切新权益/W；验收递进升级不从初始低档重算、并发同源最多一个成功、同请求重复返原结果、降级/同级/负D/更低W拒绝，原开始/到期/锚点及已耗/held/pending/包保持，当前周不清零或赠整周。
- [x] 2.5 实现按保存启用标准包版本单次固定G发放，绑定原期/到期及自动池来源，留实际购买/批准说明；验收重复请求不发两包、两个不同操作形成独立包、升级不改包、停用不撤既有、无有效套餐不发包，不授模型/延期/改T或W，不接受手工余额。

## 3. 定点计额、预占与安全恢复

目的：实际消耗只扣一次，普通双限制和包余量在并发及未知结果下仍成立。

- [x] 3.1 实现整数最小单位、版本化互斥usage类别及逐attempt汇总后一次向上舍入；验收用非生产fixture覆盖缓存/推理口径、极小非零、大整数、缺适用字段与estimated不结算，不调用cost_summary/未知价格。
- [x] 3.2 实现每attempt普通总量/原周联合优先及包FIFO补足U的原子预占、稳定ID/fence与跨workspace/worker预算；验收两独立进程分别争用最后普通/周/包余额且最多一个发mock，升级/加包/准入同账串行不重用旧源修订，任何池/事务/上界失败调用数0，不靠单event loop。
- [x] 3.3 实现可信C只舍入一次再消费自己的普通/各包hold，W只记普通C，pending是held子集；验收U=12/普通8/包4/C=6时只普通消费6并释放2+4，多包固定顺序、无抢其他hold、partial/取消/重复settle守恒，U不当实际、不按池再舍入或双扣周。
- [x] 3.4 实现crash/未知受理安全恢复和证据化核对，禁止超时全退/盲重发及任意余额加减；严格usage先独立事务保存不可变服务端receipt，admin原operation核对仅重放已有证据并留actor/proof审计，不接受客户端金额/usage/evidence或出网。验收在出网前后、usage返回及结算事务处注入故障，重启恢复原attempt，可靠零usage沿原hold/周/到期处理，缺证据/冲突保持hold，超上界路径停用、账异常阻止后续消费。
- [x] 3.5 实现原started_at起7×24h半开周窗/短末周及跨界分摊；验收下一边界>=expires_at时next_reset_at=null（相等也无下一周）、已到期/无有效套餐不建未来桶；实际重置只改周限，已耗/held不清，未发跨界先安全释放再准入，可能已发固定旧快照，可靠旧普通释放回同一期总池但不增新周额度，到期释放归失效，unknown不退新周/新期。

## 4. 权益与每一次真实LLM调用接线

目的：套餐/包不能借辅助、重试或配置入口绕过可信扣额账号和模型权限。

- [x] 4.1 将model access及llm-options改为有效期当前套餐版本投影，保留升级后合法选择/历史字段/资源授权；验收所有preset/缺policy、不同套餐、未开通/到期/失效/越权/OAuth均按契约，加包不解锁模型，资源编辑不清历史字段。
- [x] 4.2 将durable提交、HTTP/WS、新消息/续聊/导入/retry/regenerate接入稳定operation/execution；验收现有 `tests/app/test_turn_application_service.py`、`tests/services/session/test_sqlite_store.py` 补传输重发包括failed/cancelled不另执行，真重试新execution重新准入，replay无外部调用。
- [x] 4.3 在provider/native/直接SDK/Key轮换出网边界接逐attempt双限制/包预占和可靠usage，保留max_retries=0；验收现有 `tests/services/llm/test_usage_ledger.py` 及metrics测试补outer不漏内层、无上界/字段/率拒绝、自动retry/key新attempt重查当前周/升级权益/包且不改旧unknown。
- [x] 4.4 固定可信billable_account并传播到context summary、Reason/Brainstorm、CoWriter和DONE后title，任务模型按套餐校验；验收TITLE换任务模型仍同账号、无准入时首消息截断fallback不调用/不撤回回答，DONE不误报最终结算，密钥/URL不进学生trace。
- [x] 4.5 在memory create_task/_runtime/audit、partner web/绑定私聊/nested/backup和cron实际派发持久关联可信account与operation；验收匿名user_label、client metadata、群聊/未绑定/恢复缺主体不计到admin，不静默global fallback，辅助重复派发幂等。
- [x] 4.6 在subagent tool/直连message等入口拒绝缺可靠usage/上界的外CLI/远程LLM，local Partner仅闭环后保留；验收 `tests/capabilities/test_subagent_capability.py`、`tests/api/test_subagents_router.py` 断言学生进程/连接副作用为0，实际LLM搜索不借非LLM名免扣，纯非LLM原权限保留。
- [x] 4.7 补管理员配置接口/测试/OAuth callback/legacy system/RAG/MCP/CLI/subagent/setup与工具kwargs边界；验收复用现有multi_user/API/setup测试覆盖全user角色、拒绝前无副作用、平台秘密哨兵不泄露，个人UI/语言/资料操作仍可用，历史配置保留但不加载。

## 5. 原版桌面套餐流程

目的：学生能区分总量/周限制/包和可准入结果，管理员检查差额与期限后再确认。

- [x] 5.1 在原AdminShell页维护两类模板及首次开通，level/T/W/G/模型率/期限按各类型显示，沿原dirty/savebar/dialog；验收字段/加载失败、可选线下价格、未保存保护、冲突、未知保存/开通查原操作，不引用未确认/未保存版本、不盲建重复版本或支付页。
- [x] 5.2 原Usage页分列总余额/本周已用-上限-剩余-下次重置/包余额-到期/来源held-pending，Token独立；验收可准入取同一快照不能三数相加、周限非钱包/pending非再扣、未知—/快照时间/明确时区/精确分组，跨周仅服务器确认；next_reset_at=null显示本期不再重置，已到期无未来等待时间，无新阈值。
- [x] 5.3 保留原ModelSelector套餐候选与会话选择，在chat/CoWriter/memory/partner均重校验；GrantEditor模型区改派生只读摘要，学生配置深链接/预载/credential引导关闭；验收不见全catalog/私有别名，不静默换模型，管理员原服务配置与非模型授权保留。
- [x] 5.4 完成总量不足/周限不足/包不足/到期/无模型、准入/DONE后辅助/unknown/断流状态，沿原契约生成；验收周耗尽保留总量、总耗尽周重置不发点、有包可联合准入但不绕模型/到期，失败保留草稿/非免费、重连不另发，结清才报最终扣点，contracts:check/前端状态测试通过。
- [x] 5.5 复用ConfirmDialog完成升级/加包服务器预览→返回检查/确认及多包明细；验收完整D/保留已耗-held-锚点-到期/新W/模型率范围、包无模型-周限-新期限，未知查原ID不误报失败/重复发额，拒绝保留选择、旧结果不盖新修订；沿官方Geist/Lora+CJK/原区域字体与公式代码渲染，无套餐额外字体改造。

## 6. 自测、独立QA和窗口交接

目的：分离方案、实现自测、独立QA和真实证据，费用与启用仍由用户授权。

- [x] 6.1 02执行对应pytest、前端node/unit、contracts:check/typecheck/lint/i18n:check/build，提交确切命令/结果/限制；验收区分API mock、跨进程账务和自测，不以fixture替代真实模型可靠计量，完成或实质阻塞主动回报01并释放窗口。
- [ ] 6.2 03在源码冻结窗口使用openspec-verify-change独立验收，仅写产物；覆盖模板/开通/升级/加包/attempt幂等及丢响应、双限制/包最后余额跨进程、递进D/7天/短末周/跨界unknown不重置、分摊无抢hold或双舍入、key/aux归属、配置脱敏，不以02自测代签；回报01释放后再派02修复。
- [ ] 6.3 03用Chrome三桌面×四主题同条件真检查/截图，覆盖窄屏长分账/小数、矮屏完整确认/按钮、原宽屏密度及既有字体计算样式（不额外改字体）、跨周held/next_reset_at空值、本期到期前不再重置、升级不清零/不延期、D/多包幂等、四操作丢响应、到期/无模型/未知非0/失败非免费及键盘/Esc/dialog/aria-live；08不代浏览器签，真机/学生未验另列。
- [x] 6.4 01汇总推荐取舍、BREAKING、可靠计量模型/禁用路径及全部证据，另提交真实测试请求数/费用硬边界、部署/日常启用授权包；04仅在授权版本窗口整理OpenSpec/必要截图/既有CodeGraph状态，提交/推送按授权。验收不自动倒扣历史、伪造生产值或用旧版本绕过套餐消费，所有角色主动回报01并释放窗口。

## 7. 完整人民币与国内严格计量增量（开发与未决门禁分列）

目的：交付CNY现行金额链并保留真正可用的国内计量目标，将可离线改造与尚缺协议证明的工作分开；不重开原点数/升级/周限规则。

- [x] 7.1 两类模板/接口/types/fixture改固定CNY、可空非负十进制字符串售价（最多2位小数），不经float；覆盖未设/显式零/非法币种或金额/同ID重送，无旧USD数据或operation兼容/FX/重标。02先列确需重置的隔离临时账准确路径，无主data/用户目录删除。
- [x] 7.2 将现行llm_stats、runtime usage、CLI、既有research TokenTracker及直接消费者改cost_cny/total_cost_cny定点语义，移除美元表/fallback/累计/导出；逐调用按供应商/模型计价，多模型任一未知则合计未知，不重加缓存/推理子集或双观察面。Perplexity产品成本出口缺可信原生CNY价/币种为未知而非0。补现有stats/CLI/research/search及直接cost_summary消费者fixture测试，保留Token/搜索功能，不接研究工具到主链、不扩非LLM点数或Usage页。
- [x] 7.3 PlansWorkspace固定售价（元）、无币种选择；MyPlanSection五类费率中文及点数单位，套餐router局部error_code与现有code/message、已知/未知中文反馈连通；更新现有翻译/生成契约及plans-api/workspace测试、i18n/typecheck，保留原布局/主题/未保存与未知操作流程，无点兑元或上游分时自动改学生费率。
- [ ] 7.4 补齐硅基国内精确型号/0731绑定及原生CNY计价版本、全部计费输入/生成（含CoT）官方精确硬界、缓存/推理互斥语义及完整流终帧契约，列02/08边界/跨时段与取消/重试未知；当前明确缺证据，不以max_tokens、thinking_budget、关思考、1M/384K猜值、用户审批或有限调用替代证明。
- [ ] 7.5 在既有SF传输及ledger/receipt上完成独立strict meter和正向非流/完整流/缓存/推理互斥验证，补首个usage非最终、矛盾双字段、缺终帧、重复/跨attempt、超过U及unknown保hold的现有metrics/ledger测试；仅需参数才改reasoning_params/provider，不放宽旧meter，不以全deny代国内支持。须依赖7.4证据，离线fixture不代表真实平台验证。
- [ ] 7.6 02提交新增源/调用方/测试/fixture及离线结果清单后释放，01冻结后由03独立验证CNY链、局部中文/原三视口四主题和新meter证据；保留未签6.2/6.3边界。真实校准仍为待授权：精确硬界后再算人民币U/总预算、最多4个最小场景、单并发、1天测试套餐/30分钟执行窗及停止/清理证据；未批真实API/Key/模型/费用、部署、日常启用或Git，不因CNY完成自动启用。

## 8. 已批准JSON价目导入与统一换点（开发与独立QA分列）

2026-10-15用户通过01明确确认：仅JSON原生CNY价、不可变价格/N版本、管理员正整数N、最高完整适用价生成下一套餐固定率；同页桌面，无自动同步。原7.1–7.6未勾状态与旧25条已验证记录原文保留；02CNY基础窗已release，01按design第9节精确清单另开。基础7.1–7.3已有02实现/开发自测交接（01转交，07未复跑），原未勾状态保留；7.2的生产价源正向接入/admin-only由8.3补足，不以全null宣称完成。

- [x] 8.1 在同一plans SQLite实现JSON规范化/6位供应商价/五类状态/可表达完整时段校验、私有draft/ready价格版本及独立正整数N版本、管理预览/差异/保存/查询API；复用BEGIN IMMEDIATE、_repeat/_result与各自CAS，先幂等再查新目录，版本和结果原子。无N可存价、未知不0、全0价可存但发布收费模型拒绝，P不套售价2位，N与R字符串精确，非法/超精度/异ID内容/并发/丢响应有测试，无生产默认/依赖/API调用。
- [x] 8.2 新模板由服务器依显式当前price/conversion/expected revisions生成最高适用R与私有provenance，拒raw rates/同meter改实际model，原candidate与每新attempt共用无秘密冻结绑定检查；price/N更新不改既有期/已发attempt，旧N不用于新模板/开通/升级。PublicPlan/学生operation/settlement/候选/RESULT显式白名单，不漏P/N/配置，attempt.snapshot保持原三字段、receipt rate_proof覆盖私有来源；plans conftest/test_call_wiring/test_access/API等fixture先真存价/N再生成，无内部测试旁路。
- [x] 8.3 将7.2当前CNY诊断接已保存可信价源与逐调用provider/model/时点，区分现金cost_quote来源和冻结学生R，flat正向/分时确定正向及未知、混合多模型、子集互斥/双观察面通过；更新不回算旧调用，成本只admin/受控本地管理可见，学生cost_summary/CLI/自身查询仍Token/点数，无价格/N不默认为0/1，不以全未知宣称接入完成。
- [x] 8.4 原/admin/plans增加导入按钮与同页整宽PricingWorkspace，JSON差异/来源/草稿阻塞→官方Dialog、N单独保存、套餐率只读及另存模板；各自成功/unknown原ID/快照/冲突/未保存保护、原套餐草稿/长ID换行、三桌面四主题原字体/键盘保留。补现有plans-api/workspace及locale/生成契约检查，无CSV/同步/移动/支付/新面板。
- [ ] 8.5 02按design第9节最小源/测试清单补本增量自测并主动release，01冻结后03独立验证版本/CAS/原ID、N大整数/一次舍入（fixture总10非逐类11）、全0/未知、改真model与所有学生深层投影、正向CNY价源及原三桌面四主题。仍不勾6.2/6.3/7.4–7.6或声明真实模型通过；SF硬界/终帧缺口、真实4请求/数值人民币硬预算、部署/启用/Git继续另批。


## 9. 2026-11-17 官方 v1.7.3 兼容同步

- [x] 9.1 逐块融合本轮 22 个冲突及必要调用方测试，保留当前 HEAD 的 CNY、逐物理请求计量、relay_chat_v1、同模型路由、学生显式选择、操作幂等与图片来源边界；真实源码重生成路由索引及前端契约。
- [x] 9.2 完成本轮定向离线回归、契约一致性、前端类型和源码检查，仓外保存结果、首次失败与源码 manifest，向01交接并释放开发窗口；既有 StarterSuggestions/empty-kb 失败如实保留，未执行浏览器、模型/API、构建或部署，不代签原未完成项。
