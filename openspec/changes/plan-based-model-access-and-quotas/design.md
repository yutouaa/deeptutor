## Context

沿用上一轮静态基线：Desktop `develop@e2857e486ac1982ccd77537bbe14d7c275607053`，当时`.codegraph`不存在、OpenSpec主specs为空。本轮不重新查询Git或全项目；动机和最新用户决策见proposal。只修订本change六份现有Markdown；旧默认方案仍停止。此前08只读意见保留，本次升级/周额度/加油包待01转交只读复核；浏览器/模型/扣额尚未实测。

最关键的源码依据：`deeptutor/multi_user/model_access.py:72/137/196` 目前以 grant + 个人模型提供选择；`deeptutor/services/llm/usage_ledger.py:37/58/64` 是按owner的事后SQLite记录；`deeptutor/services/llm/metrics.py:127/179` 允许字符估算并吞记录失败；`deeptutor/logging/stats/llm_stats.py:56` 未知模型回退价格。这些都不能直接充当售卖点数账。`deeptutor/app/service.py:53-78`、`deeptutor/services/session/sqlite_store.py:1179-1239` 已有提交ID/digest/事务幂等，可复用，但 failed/cancelled 再提交当前允许新执行，需要区分传输重发与明确重试。

2026-10-15用户直接确认“开发中直接完全适配人民币”，01已开放本change六份规划及校准报告单写窗。以下第8节为本次必要增量；旧25项开发自测不等于本增量完成，02已完成并release CNY基础7.1–7.3实现/开发自测交接；第9节价格导入/源绑定须01另开扩展窗。旧USD开发数据不迁移兼容，不做FX；无主data/用户目录删除授权。

## Goals / Non-Goals

**Goals:** 用同一事务账承载单一有效套餐、仅向上升级、总点数/周上限与独立加油包分摊，复用模型选择/调用测量/桌面组件，保证每个学生LLM实际attempt先联合预占再出网，实际结算与预占明确分开。

**Non-Goals:** 在线支付/退款/订单SDK、降级、并行套餐、赠送/转让、自动续费、非LLM统一计费、全量Usage重构、移动布局、新字体色板及旧Phase3恢复。不改凭据owner helper来冒充扣额账号，不提供逐用户任意加余额；升级不是按剩余天数重新买整期。

## Decisions

### 1. 单一有效期、向上升级与标准加油包

采用标准库SQLite，建议账库置于现有受保护 `SYSTEM_ROOT` 下的 `plans.sqlite3`，不在学生可写workspace内。套餐版本、开通和点数变动放同一事务库，和可失败后补的诊断 `usage.sqlite3` 分离；不复制session store或新建消费订单。多worker必须使用同一权威库，未配置同一可事务访问的库时拒绝收费准入；不宣称支持任意跨主机共享SQLite部署。

| 最小记录 | 内容/约束 |
| --- | --- |
| 套餐版本 | plan_id/version、显式正整数level、名称、模型集合、总点数T、周上限W、时长、模型费率/计量语义、发布状态；保存operation_id/digest/基础修订及结果。可选人民币线下售价，currency固定CNY，十进制字符串，未设不表示免费 |
| 开通期及升级 | period_id/account_id、原started_at/expires_at、当前冻结plan/rate与entitlement_revision、普通已发/已耗/held/expired；升级记录原/目标版本、差额D、操作者/来源/操作结果，一个账号仅一期有效 |
| 周桶 | period_id/week_index、半开起止、当前上限W、普通已耗/held；历史桶及pending保留，周额度不是点数钱包 |
| 加油包版本与发放 | 保存启用的模板ID/version、名称、固定点数G及可选线下售价；每次grant_id/period_id、冻结G/模板来源、实际来源说明/操作者、原期到期日及独立已耗/held/expired，不含模型或新期限 |
| attempt及流水 | operation/execution/attempt、parent、account/period/week/权益/模型/费率快照、U、普通hold及各包hold、fence/状态/可信usage/结果摘要；唯一发放/结算键。只存标识/数字/必要审计，不存prompt、回复、key、URL或headers |

用户已确认单一有效套餐、仅低→高升级、保留原到期日及只补总点数差额、每7天周重置、加油包可突破周上限且随本期到期、到期不结转。旧“有效期内不能升级/加点、耗尽只能等到期”已撤销。本稿推荐模板发布不可变、修改生成新版本，停售只阻止新开通/新升级/新加包，不改已生效快照；平台模型停用仍独立缩小可执行交集。

**开通**：管理员选择保存启用的套餐版本和学生，等级/模型/T/W/费率/时长只读派生，记录真实线下购买或批准开通说明。服务器事务校验无有效期重叠，从成功时间起创建一期权益、发T普通点数及审计。已有有效期不能以“再开通”叠加另一套餐，但可用独立升级/加包操作；到期后新开一期，不结转普通/包余点，旧pending仍归旧账。

**升级**：仅管理员选择保存启用、可计量的目标版本；显式target.level>current.level，不能按名称/价格推断，同级换版和降级拒绝。服务器由当前冻结版本计算 `D = target.T - current.T`，D必须非负，不能以余额/初始低档/加包余额求差。CAS校验period_id/当前entitlement_revision，在同一事务切当前权益并只发D普通点数；原started_at/expires_at、已耗/held/pending和加包不变。新周上限推荐立即生效，当前周已耗和所有普通hold照计，不另赠整周额度；本稿保守建议目标W不低于当前W，否则拒绝升级。新attempt用新模型/费率，已可能发出的旧attempt保持旧快照。两次递进升级分别补相邻版本差，不能再次从初始低档计算。

**加包**：管理员只选择保存启用的标准加油包版本，每次操作发一个固定G的包，池来源由服务器派生为模板版本并绑定当前有效period；另记录真实购买/批准说明，不能手填G、模型、到期日或余额。无有效套餐/已到期不发包；可有多个包，各自留账，全部在原expires_at失效，升级不延期也不改变已发包。使用包不增加套餐T、不发周额度、不授新模型；本稿建议按发放时间、grant_id确定同到期包的FIFO顺序。

保存/开通/升级/加包共用可信actor、operation_id、服务器digest与原子审计/结果，但摘要按类型区分：模板保存包含类型、模板ID或新建标记、基础修订或新建无旧修订及完整内容，不要求学生账号/期；首次开通包含目标账号、模板版本/实际来源，无源期/源权益修订，period在事务内生成；升级/加包包含目标账号、现有period、源权益修订、对应目标模板版本/实际来源。三类权益发点另有唯一发放键。状态校验→版本或权益/发点/审计→结果同事务；同ID/摘要优先返回原结果（即使后来升级/到期），异内容拒绝，未知查原操作不盲建ID。升级/预占串行，加包校验当前期/修订，不同操作可发多包，同一操作只发一次；未保存版本不可引用，线下记录非支付校验。

两类模板在首次保存前固定operation_id和提交快照；服务器摘要覆盖模板类型/ID、expected revision及完整内容，版本生成与操作结果同事务。同ID/同摘要优先返回原结果，不因原保存推进修订误报冲突。超时/断连/丢响应只表示未知，保留编辑/快照，显示“保存结果正在确认”并查原操作；查不到仅重送同ID/同快照。明确拒绝才显示“修改未生效”，修订冲突刷新核对；待确认禁重复保存及引用未确认版本。

最小接口同一plans router：管理员 `GET/POST /api/plans/templates`、`GET/POST /api/plans/add-on-templates` 保存两类版本；`POST /api/plans/activations`、`/api/plans/upgrades`、`/api/plans/add-ons` 按模板执行；统一 `GET /api/plans/operations/{operation_id}` 查询原管理操作。学生 `GET /api/plans/me`、`GET /api/plans/me/operations/{operation_id}` 仅自己的权益/双额度/包与结算。复用require_auth/current user及require_admin；不接受客户端指定扣额主体或查询他人。管理员核对只用已保存可信提供方证据关联原attempt，服务器按冻结usage/费率/分摊计算，不接任意charge_units/余额输入，无证据继续pending。

替代方案：发整份高档点数/延长期限违反用户升级规则；加包混入T或W会重复发额；逐人手调、事后usage汇总和新增支付架构均不适用。已确认规则直接同步；分摊优先级、FIFO及高档W约束是本稿最小可执行建议，待01复核，不等于02实施授权。

### 2. 套餐候选与平台配置各有来源

学生候选 = 当前有效期最新生效套餐版本的模型集合 ∩ 当前admin目录启用、可共享、可靠可计量模型；加油包不能扩集合。使用现有 `allowed_llm_options` / `apply_allowed_llm_selection`、`useLLMOptions` 和 `{active,options}`，只返回安全公开名/ID及费率摘要。升级后保留仍合法的会话选择；无选择/失效明确重选，不回落global active或静默换付费模型。任务模型也须在同一套餐集合且有率，admin已配置不是豁免。

旧 `models.llm` 和个人OAuth/catalog/MCP配置保留为历史数据，不作模型权益来源，不自动转成购买记录。GrantEditor改只读套餐摘要；资源授权编辑不再提交模型字段，后台拒绝改写旧模型授权、可兼容原值重复提交，保存其他资源时保留历史字段。KB、工具、MCP/CLI及学习policy继续独立限制，套餐不能开放未授予的资源。

复用旧审查已存在的require_admin/can_write，不重做配置架构。下列矩阵只补当前缺口，已满足部分回归：

| 入口 | 管理员 | 学生 |
| --- | --- | --- |
| 套餐/包模板及后台开通、升级、加包 | 版本维护及来源审计，仅按冻结模板发总点数/差额/包 | 仅自己有效权益/双额度/包安全投影，无模型或余额编辑 |
| 模型、task/embedding/search/语音/图视频、解析/RAG服务配置 | provider/key/URL、参数、启停、草稿、测试及安装 | 拒绝配置读取/修改/删除/测试；按套餐LLM及原非LLM授权使用 |
| OAuth、MCP/CLI enabled、智能体连接 | 完整管理；公共callback验证管理员发起的owner/state、有效期与一次性 | 不运行个人overlay、不返回全目录，不允许test/OAuth/install/connect配置；授权非LLM使用保留 |
| KB及个人设置、对话setup | KB服务绑定/共享能力预算仍管理；setup已有全局写防线保留 | 上传/命名/查询等授权学习字段及主题/界面/回复语言保留；服务模型/URL/key覆盖和全局配置/credential引导拒绝 |

包括legacy system test、多RAG config GET/PUT/preflight/active-model/model-compatibility、setup inspect和工具额外kwargs；权限检查先于外部或文件副作用。内部凭据从scoped runtime读取，不能注入可展示tool kwargs/trace/错误/日志投影。auth关闭沿现有本机admin行为，学生全部preset/缺policy一致受套餐管理。

### 3. 定点换算、双限制与分账快照

建议固定 `1点 = 1_000_000` 最小单位，显示最多6位小数，管理员以十进制字符串输入，解析为整数，不经float。这是精度设计，不是生产费率或额度。费率 `R_c` 表示每百万token所需的整数最小点数单位；类别为非缓存输入、输出、缓存读取、缓存写入等适用项。

```text
charge_units = ceil(sum(N_c * R_c) / 1_000_000)
```

同一真实attempt先汇总全部适用类别再舍入一次得到C，之后才分摊普通/包，不按池再次舍入。按adapter已验证语义生成互斥usage：input对缓存口径不同，不统一盲减；reasoning已含completion时不再相加。适用隐藏推理/缓存量缺失、矛盾或仅estimated不算0，进入pending；binding/计量语义与冻结率不匹配拒绝。现有cost_summary/Token统计只作诊断，不能发点或结算。

周窗口仅为有效期内的服务器UTC时间建立：`week_index=floor((now-started_at)/(7*24h))`，范围 `[started_at+k*7*24h, min(expires_at, started_at+(k+1)*7*24h))`；恰在边界归新周，最后一周截断，不按自然周/本地午夜或客户端计时。令next_boundary为原锚点下一7天边界，仅 `next_boundary<expires_at` 返回next_reset_at，否则为null（相等也无下一周）；已到期/无有效套餐不生成未来周窗，next_reset_at同样null。新周只建W限制，不发普通点数/结转周剩余/清历史hold。升级不改锚点，提高当前W的建议保留已用/全部普通hold，历史关闭周不变。

服务器同一事务快照返回普通池、当前周、各包及合计issued/consumed/reserved/pending/expired/available、原锚点/可空next_reset_at/原到期、权益修订/版本与更新时间；学生GET/me投影沿用该空值规则，pending为held子集。普通只发初始T/升级D，包各自发G；周限不计issued或第四钱包：

```text
B_available = B_issued - B_consumed - B_reserved - B_expired
W_remaining = W_limit - W_base_consumed - W_base_reserved
G_available = sum(G_issued - G_consumed - G_reserved - G_expired)
normal_available = min(B_available, W_remaining)
admission_available = normal_available + G_available
issued = consumed + reserved + expired + available  # 仅普通池与各包的实际点数
0 <= pending <= reserved; 所有余额和周剩余均非负
```

本稿建议普通优先，即只能在同一期总点数和对应周上限同时允许时使用普通点数，不足部分用包。已耗普通点数同时记一次总消费和一次原周使用，包消费只记包，不再扣周；周held是同一普通hold的限额占用，不是再扣一个钱包。周重置不能恢复耗尽的总点数；包可在普通总量或周限制不足时使用，但始终要有效期和模型合法。

到期将普通/各包未预占余点归expired；held仍待核对，后来确认未耗释放归expired，不流入新期。UI分别显示“套餐总余额”“本周套餐额度”“加油包余额”，当前可用采用服务器admission_available，不能把三数相加或再次扣held/pending。主要点数千位分组/精确小数、tabular-nums，极小非零不显示0；不自造低余额阈值。

### 4. 每个真实attempt出网前预占，结果不确定保持冻结

在现有provider逐attempt入口及直接SDK出网边界调用单一用途点数服务，不仅在turn开始检查。原 `measurement_active` 只用于诊断去重，不能抑制内层计额；API Key轮换、native适配器和provider retry每次真实请求都有自己的持久attempt。保留直接SDK现有max_retries=0，不允许未受控内层自动重试。

预占要求可信最大消耗U，由适配器真实输入、完整输出/隐藏推理上限及缓存最大率确定，不用字符估算偷放无法证明上界的图像/CLI路径。事务检查期有效、当前权益/模型/率及admission_available>=U，然后固定 `base_hold=min(U,B_available,W_remaining)`，余下U-base_hold按FIFO预占自己各包；普通总池和原周同额占用，包不占周。预占一次原子提交，任一不足全不发出，不借别的attempt的hold。跨进程条件更新/唯一键保证最后一份普通/周/包额度至多一个成功，不靠内存锁。

真正出网授权前在账库校验领取/fence及期/周/权益修订；若仍明确未派发却跨周、升级或到期，先审计释放旧预占，再按最新快照为同执行建立新的准入attempt，不能把旧周预占留给未来新发请求。出网前持久标为可能已发送；一旦无法证明未发出，按下面旧快照处理，不改归属或盲重发。

| 状态/证据 | 处理 |
| --- | --- |
| reserved、尚未准许发出 | worker持有持久领取/fence；证明未发出才全部release |
| dispatching/running | 出网前标记可能已发，恢复时即使实际未发也不能靠猜测释放/重发 |
| 可靠最终usage | 对C<=U先消费自己的 `base_C=min(C,base_hold)`，剩余C-base_C依次消费自己的包hold，各池释放未耗；W仅记base_C，U不是最终消费，不按池重新舍入 |
| 失败/取消但有可靠消耗 | 同一分摊settle已耗，只release未耗；失败不是全退条件，不抢其他并发hold |
| timeout/usage缺失/crash/结果不明 | pending_reconciliation，普通/原周/各包hold原样保留；新独立调用仅用剩余可准入额度，账故障停止后续消费 |
| 恢复/核对 | 查原operation/attempt；凭provider可信结果或可审计零消耗证据幂等settle/release；无证据保持pending，不盲重发、lease超时不自动退点 |

**跨边界归属**：可能已发attempt固定原period/week/权益/率与分摊。跨周结算普通C仅记原周，包不计周；旧周hold不退进新周。可靠未耗普通hold在期仍有效时释放同一期总池，但仅释放原周占用，不增加新周额度；包释放回原包。跨升级不重分摊为新普通额度、不重置旧held，当前周原普通hold仍照计；跨到期或续开新期，实际消费及释放均留旧期，释放归失效，unknown不自动退到任何新周/新期。后续真实retry、key轮换和DONE后标题都是新attempt，重查当前双限制与包余额，不能沿用旧准入。

非生产验收例：U=12，普通hold=8、包hold=4，可信C=6时仅普通消费6，原周记6，释放普通2和包4。升级例：旧T=100、总已耗30/held10，当前周W=20、已用5/held10；目标T=150/W=30只发D=50，普通可用110、当周剩余15，已耗/held和原到期不变。这些只是待写fixture，不是生产额度或已执行测试。

若可靠usage意外超过U，视为adapter边界故障：不扣成负余额/不偷偷追加扣点，停用该收费路径并保留pending待核对，运维单独承担差额风险后处理；不能将此路径继续宣称硬额度保证。结算失败保留hold和待恢复记录，不能像usage日志失败只log后继续。

**服务端证据恢复闭环（01于2026-10-15确认）**：严格adapter解析最终usage成功后，先在同一权威SQLite的独立事务保存不可变receipt，再进行原attempt结算。receipt绑定原account、operation、attempt、fence、meter/wire与冻结计量证据；仅保存实际提供的request/response ID，缺失明确记空，不保存正文、凭据、header或敏感URL。这样结算事务失败后仍可重启恢复原证据，不依赖进程内SDK对象。

管理员通过 `POST /api/plans/operations/{operation_id}/reconcile` 仅核对服务端已有receipt；请求不能提交金额、usage或外来evidence，不请求提供方、不生成新attempt。重复核对按原proof幂等，记录管理员actor、receipt proof和结果；可靠零usage只释放原hold，跨周/到期仍沿原归属。receipt缺失、持久化失败、证据冲突或超U继续保留待核对及hold；全库不可用时不能宣称已保存证据。这个入口不替代另行授权的提供方证据取得或真实计量校准，也不提供人工数字补账、TTL退点或盲重发。

operation_id标识一次明确业务操作，execution_id区分新执行，attempt_id在任何出网前持久化并关联diagnostic call_id。客户端相同submission+digest只查询原执行，包括failed/cancelled；明确retry/regenerate创建新execution，不让传输重发自动再生成。自动provider/key retry是新attempt，重新预占。重复settle、回放、重连均返回既有结果且不出网/不重扣。请求body变化不得复用幂等ID。

替代方案：事后扣额可并发超支；先扣固定次数不符合实际模型消耗；unknown自动退/重发会重复消费。hold方案可能暂时锁点，但能清晰解释且可安全恢复。

### 5. 扣额账号独立于凭据owner，覆盖DONE之后与外部执行

入口固定可信 `billable_account_id`、operation/execution及source，使用内部scoped context并显式持久化到平台作业，不接受client metadata/sender_id/user_label赋值。`deeptutor/multi_user/paths.py:170-197` 的凭据owner对无请求/partner可归admin，保持该helper；新扣额身份不能据此推断。admin运维测试的显式模式只由管理员身份产生，单独计量审计，不是学生可设置的豁免字段。

| 实际调用边界 | 方案到达方式 |
| --- | --- |
| `deeptutor/services/llm/provider_core/base.py:358`、`deeptutor/services/llm/metrics.py:183/258`、`deeptutor/runtime/agentic/client.py:190` | 每provider/key实际attempt门禁；外层measurement不能漏内层轮换，不改整套client |
| `deeptutor/services/session/turns/executor.py:1209`、`deeptutor/services/session/turns/title_service.py:106/121` | title在DONE后且可换SESSION_TITLE模型；身份/parent operation保持到关联辅助结束。额度/任务模型不满足时用现有首消息截断title，不发新LLM、不撤回回答 |
| `deeptutor/services/session/context_builder.py:316`、`deeptutor/tools/reason.py:85`、`deeptutor/tools/brainstorm.py:83` | 历史摘要、推理/发散等统一底层准入；不能通过kwargs改key/model/参数绕过套餐 |
| `deeptutor/api/routers/memory.py:335`、`deeptutor/services/memory/consolidator/runs.py:193`、`deeptutor/services/memory/consolidator/modes/_runtime.py:88`、`deeptutor/services/memory/consolidator/modes/audit.py:94` | create_task前固定认证account+持久operation/job标识；现有Run并非durable，恢复不能只读匿名user_label；missing/无效选择拒绝，不继续global fallback |
| `deeptutor/services/partners/manager.py:1200`、`deeptutor/services/partners/runtime.py:271/500/528`、`deeptutor/api/routers/partners.py:450/767/1013`、`deeptutor/services/partners/commands.py:384` | web actor/绑定私聊在切synthetic scope前固定账号；nested local Partner与backup继承并校验套餐。未绑定私聊、群聊、自动活动缺可信归属时拒绝学生消费，不默认admin付款 |
| `deeptutor/services/cron/executor.py:77/123` | 学生独立后台任务使用可信持久owner和新operation逐attempt准入，缺身份/有效套餐则暂停；不声称当前已经有完整计额恢复 |
| `deeptutor/capabilities/subagent/tools.py:169`、`deeptutor/api/routers/subagents.py`、`deeptutor/services/subagent/base.py:39`、`deeptutor/services/subagent/types.py:58` | 外CLI/远程agent无统一usage/上界/账号，一期拒绝学生Codex/Claude/Grok/Hermes/OpenClaw等执行，直到可靠meter；不能归入非LLM豁免。local Partner仅在归属及底层计额已闭环时保留 |

实际LLM搜索/第三方工具亦须同一准入；无法证明是否受控计量的LLM扩展不售卖开放。纯非LLM仍原权限。任意exec/扩展网络行为不能仅靠此方案承诺全域计量，保留既有sandbox/授权，不把不受控第三方LLM入口包装为套餐能力。所有关联调用终态及pending集合由服务器返回；主回复DONE只结束回答，最终扣点必须等关联辅助完成，独立后台operation另外列账。

### 6. 原版桌面布局与状态

采用08经01转交的只读增量报告：`web/components/admin/AdminShell.tsx` 原232px侧栏套餐页内维护两类模板及开通/升级/加包，不扩营销页；学生沿 `web/features/settings/sections/UsageSettingsSection.tsx` 和SettingsPageHeader显示紧凑分账，Token统计保留。ModelSelector沿 `web/components/chat/home/ModelSelector.tsx` 的280px菜单/loading/error/helperText，GrantEditor只读。表单沿dirty/savebar，确认沿ConfirmDialog/完整dialog模式，焦点陷阱仍待03实测。

套餐模板字段为level、T、每7天W、模型/率/时长及可选线下售价；包模板只含名称、固定G、可选人民币售价（元）、版本/启停，无模型/周上限/独立期限。有效学生行只列可向上升级的保存启用版本；服务器确认预览新旧等级/版本/T/D、总已耗/held、当前周已用/held/新W/剩余、原锚点/到期及模型/率新旧attempt范围，明示只补差、不延期、不清零。加包预览学生/period、模板派生G/来源及原到期，多个包在原明细列表展开。两个确认都有返回检查，不能手填余额或生成支付结果。

学生分列“套餐总余额”“本周套餐额度（已用/上限/剩余/下次重置）”“加油包余额/到期”，可展开普通/各包hold及pending，周占用不当钱包再扣；当前可准入用同一服务器快照。仅next_reset_at非空显示实际等待时间，null显示“本期到期前不再重置”，已到期说明“套餐已到期”并无未来重置。周切换由服务器确认，不靠倒计时发额；最近快照时间保留，未知—。原管理操作结果用于确认该次审计，余额/权益再取最新修订，不用旧结果覆盖后续升级。

| 状态 | 具体交互 |
| --- | --- |
| 未开通/到期 | 禁新收费发送，查看套餐/联系管理员；到期普通/包未预占余点失效，旧held仍核对，保留历史/草稿；无未来周窗，不因有包继续调用 |
| 周额度不足但总量尚存 | 总余额保留，可用包或向上升级；仅next_reset_at非空才提示等实际重置，否则“本期到期前不再重置”。held占用明示正在预占/核对，不说已消费完 |
| 总点数耗尽/包不足 | 周重置不会发总点数，可按模板加包；联合额度不足不能准入，查看点数/联系管理员，无在线购买/假付款 |
| 有包但无模型权限 | 包不解锁模型，明确刷新候选/联系管理员；升级后仍合法选择保留，失效明确重选 |
| 加载未知/失败 | —/“正在加载套餐信息…”/安全重试，不显示0或全模型 |
| 无选择/模型停用 | 明确选择套餐内候选；无其他项联系管理员处理，不静默换模型 |
| 准入/主DONE后辅助/unknown | “正在确认套餐点数…”；“回复已完成，关联调用结算中…”；“本次额度正在确认”。服务器确认hold才显示，不按流式token计算最终扣点 |
| 断流/重连/真重试 | 保留已生成内容与输入，恢复原请求不另发；明确重试另校验，附件不可恢复如实提示 |
| 模板保存明确拒绝/多窗口冲突 | 保留编辑及字段错误；明确拒绝显示“修改未生效”，明确修订冲突提示刷新核对，不覆盖其他窗口版本 |
| 模板保存超时/响应丢失 | “保存结果正在确认”，保留编辑及原提交快照，按原operation_id查询；待确认禁重复保存/使用未确认版本开通，不盲建重复版本，仅server成功显示保存结果 |
| 升级/加包结果未知 | “升级结果正在确认”/“加包结果正在确认”，保留选择、快照及原operation_id，查询原结果，不误报未生效/盲重发；服务端确认才显示“套餐已升级”/“加油包已开通” |
| 变更明确拒绝/未保存导航 | 保留原因/选择/草稿，刷新已冲突预览后再确认；离页沿原未保存保护，继续编辑默认焦点，确认放弃才清草稿；不丢失未决操作ID |

三桌面1024×768/1280×720/1440×900：窄屏长余额分账上下排列，矮屏完整确认/按钮可达，宽屏沿原max-w密度；light/dark/glass/snow及既有tokens/Button/Tooltip，不加营销卡片。本套餐变更严格复用官方Geist/Lora+CJK回退和各区域既有字体策略，公式/代码沿既有渲染，不新增字体、统一改字体或单独改Markdown字体。03真实Chrome检查计算样式/键盘/Esc/焦点/dialog/aria-live、精确小数、跨周held/无下一次重置、升级不重置、差额/加包幂等、四类操作丢响应、到期/无模型。中文界面与独立回复语言保留；UTC转用户本地并明示时区（本次Asia/Tokyo），不依host时区；08不代签浏览器。

### 7. 预计文件范围（实际路径，已有防线只回归）

以下是02最终窗口审阅依据，不是本轮写源码许可。新增路径标明拟新增；业务接线只改必要点，具体新增边界不能留到泛泛调查。

| 目的 | 路径 |
| --- | --- |
| 最小事务/计量服务（拟新增） | `deeptutor/services/plans/__init__.py`、`deeptutor/services/plans/store.py`、`deeptutor/services/plans/points.py`、`deeptutor/services/plans/access.py`、`deeptutor/services/plans/contracts.py`、`deeptutor/api/routers/plans.py`；标准库SQLite，不增SDK/依赖 |
| 权益与服务入口 | `deeptutor/api/main.py`、`deeptutor/api/routers/auth.py`、`deeptutor/api/routers/multi_user.py`、`deeptutor/multi_user/grants.py`、`deeptutor/multi_user/model_access.py`、`deeptutor/multi_user/personal_models.py`、`deeptutor/multi_user/learning_access.py`、`deeptutor/api/routers/settings.py`、`deeptutor/api/routers/system.py`、`deeptutor/api/routers/capabilities_settings.py`、`deeptutor/api/routers/knowledge.py`、`deeptutor/api/routers/space_mcp.py`、`deeptutor/api/routers/space_cli_apps.py`、`deeptutor/services/mcp/manager.py` |
| 真实LLM准入与服务参数 | `deeptutor/services/llm/metrics.py`、`deeptutor/services/llm/provider_core/base.py`、`deeptutor/services/llm/factory.py`、`deeptutor/runtime/agentic/client.py`、`deeptutor/services/config/provider_runtime.py`、`deeptutor/services/model_selection/runtime.py`、`deeptutor/services/model_selection/tasks.py`、`deeptutor/core/turn_request.py`、`deeptutor/tools/builtin/__init__.py`、`deeptutor/agents/_shared/tool_composition.py` |
| 提交/学习实际派发 | `deeptutor/app/service.py`、`deeptutor/services/session/sqlite_store.py`、`deeptutor/services/session/turns/request_preparer.py`、`deeptutor/services/session/turns/executor.py`、`deeptutor/services/session/turns/title_service.py`、`deeptutor/services/session/context_builder.py`、`deeptutor/api/routers/co_writer.py`；辅助/后台/外agent具体路径见上表，均属于必要核对/回归范围 |
| setup及既有admin回归 | `deeptutor/capabilities/setup/capability.py`、`deeptutor/capabilities/setup/binding.py`、`deeptutor/capabilities/setup/tools.py`、`deeptutor/capabilities/setup/access.py`、`deeptutor/capabilities/setup/apply.py`、`deeptutor/api/routers/mcp_settings.py`；不重做已有全局写/作业防线 |
| 套餐前端（拟新增）与复用 | `web/app/(admin)/admin/plans/page.tsx`、`web/features/plans/api.ts`、`web/features/plans/types.ts`、`web/features/plans/PlansWorkspace.tsx`、`web/features/plans/MyPlanSection.tsx`；复用 `web/components/admin/AdminShell.tsx`、`web/app/(admin)/admin/access/page.tsx`、`web/features/multi-user/components/GrantEditor.tsx`、`web/features/multi-user/types.ts`、`web/features/settings/sections/UsageSettingsSection.tsx` |
| 选择与状态的现有前端 | `web/lib/llm-options.ts`、`web/lib/llm-options-state.ts`、`web/hooks/useLLMOptions.ts`、`web/components/chat/home/ModelSelector.tsx`、`web/components/chat/home/ChatComposer.tsx`、`web/features/chat/components/ChatWorkspace.tsx`、`web/features/chat/ChatStateAdapter.tsx`、`web/features/co-writer/components/CoWriterWorkspace.tsx`、`web/components/memory/MemoryRunPanel.tsx`、`web/app/(workspace)/partners/new/page.tsx` |
| 学生配置入口/类型回归 | `web/features/settings/navigation/settings-nav.ts`、`web/features/settings/navigation/settings-pages.ts`、`web/features/settings/navigation/settings-access.ts`、`web/features/settings/store/SettingsStore.tsx`、`web/components/settings/SettingsPageContent.tsx`、`web/components/knowledge/CreateKbModal.tsx`、`web/components/knowledge/KbIndexVersionsSection.tsx`、`web/features/knowledge/components/engines/EngineDetail.tsx`、`web/components/agents/ConnectedAgents.tsx`、`web/components/space/SpaceDashboard.tsx`、`web/components/space/McpStoreSection.tsx`、`web/components/chat/home/SetupCredentialCard.tsx`；对应现有i18n模块和通过 `web/scripts/generate-contracts.mjs` 同步生成契约，路径由02定位现有key后列入最终窗口 |

无需改 `deeptutor/multi_user/paths.py` owner规则；统计价格表及其当前成本调用方按第8节改为CNY语义，不能继续使用美元fallback。不通过UI disabled代替后端门禁。必要业务/测试文件在01批准后才写，额外文件须说明必要性并调整窗口。

### 8. 人民币全适配与国内严格计量增量（2026-10-15）

**三种量独立**：上游原生CNY成本、管理员冻结的每模型点数费率、套餐/包线下售价（元）。点数仍为整数最小单位，1点=1_000_000单位仅表示精度，不是点兑元。上游北京时间分时价不驱动学生自动变价；点数率调整产生新套餐版本，旧attempt按原快照。售价不参与等级、D或T/W/G计算。

**A．可离线实施的CNY范围**：
- 两类模板currency固定CNY；可选price为null或非负十进制字符串，售价最多2位小数，存取不经过float；显式0.00与未设价区分。拒绝非CNY、负值、非字符串、指数/非有限值和超精度，不修正成另一个金额。无需旧USD请求/操作body兼容、历史换算或旧金额重标；现行CNY同ID/同摘要幂等继续成立。
- 受信管理面的当前运行时、LLM统计、CLI及既有research TokenTracker金额语义统一cost_cny/total_cost_cny，使用Decimal及十进制字符串；只有精确供应商/型号/计价版本及完整互斥用量有原生CNY价时可估算，明确“人民币估算，非供应商账单”。移除美元表、fallback/别名/累计，不按同名模型跨供应商混价。多模型须逐调用计价，不能用UsageTracker首模型价套总Token；任一未知则total未知，不能按0吞掉或用已知小计冒充。缓存/推理已含prompt/completion时不重复计价；LLMStats与UsageTracker是两个观察面，不能相加。
- 无可信CNY价/币种/用量为null/“未知”；已知极小非零保留精度或显示小于阈值，不显示0元。Token/耗时/搜索保留。旧research诊断仅改现有format/save/导出与测试，不接主链、不加Usage页。Perplexity usage.cost裸数即使叫total_cost也不证明CNY；缺失/仅美元/币种不明时产品成本未知，不默认0、不FX；原始协议内部字段与产品金额分离，不扩非LLM点数。
- PlansWorkspace沿原字段固定“售价（元）”，无币种选择；未设显示“未设置线下售价”，非免费/已付款。MyPlanSection原位置将input/output/cache_read/cache_write/reasoning映射为中文，仍标点/百万Token。套餐router局部detail保留code/message并提供当前客户端读取的error_code；已知码经现有t、未知用安全通用中文，不改全局client或泄露原始供应商错误。
- 不迁移兼容旧USD开发数据、不重算历史。若确需重置隔离临时账，02先列绝对路径/影响交01核对；不借此删除主data、用户目录、知识库、会话或未决证据。

**B．国内正向meter，协议证据尚未完成**：
- 当前Chat API请求示例确认wire ID为`deepseek-ai/DeepSeek-V4-Flash`；国内价表仍为该型号，公告写2026-09-01起按北京时间02:00–08:00缓存命中/非缓存输入/输出分别0.15/1.50/4.50元/百万Token，其他时段0.30/3.00/9.00。只作原生CNY参考；0731精确计价绑定、精确计价版本、02/08点边界和跨时段计费归属仍待证明。按经绑定的最高适用价格做费用上界，不借低谷折扣压低硬预算。
- Chat `max_tokens`不含CoT；当前Chat API页把`thinking_budget`列为多数reasoning模型的思维链输出上限，范围为128–32768，并声明`reasoning_effort`适用于DeepSeek-V4-Flash且取值为`high`/`max`。这些是公开字段/参数范围，不证明V4-Flash的`thinking_budget`强制停止、全部计费生成硬界或`enable_thinking=false`对该型号有效。1M/384K及1049K/393K未证明完整计费范围/精确整数，不能自行展开。先取得官方书面全部计费输入/全部生成（含隐藏推理）硬界及价格绑定，再算数值U/人民币硬预算；用户批准和有限测试不能替代普遍上界证明。
- 官方响应示例包含`usage`、`completion_tokens_details.reasoning_tokens`、`prompt_tokens_details.cached_tokens`、`prompt_cache_hit_tokens`和`prompt_cache_miss_tokens`；这只证明字段示例，不证明0731全情形或计费互斥语义。为SF增独立严格meter，复用现有provider/factory/OpenAI兼容传输、BillingIdentity、逐物理attempt预占/幂等与不可变receipt，不重造provider或放宽旧meter。验证prompt总量/命中/未命中一致、两套缓存字段一致、completion/reasoning包含关系，后者为子集则不C+R。当前output<=max_tokens及首个非空usage即complete不可直接沿用，移除reasoning拒绝/改host不等于计量支持。
- 流式文档只明确SSE以`data: [DONE]`终止，未给V4-Flash的`include_usage`/`stream_options`或最终完整累计usage保证；中间usage不是最终。缺帧、矛盾、断流、超U保持原hold/pending；取消不默认零费、超时不是token帽、每次重试另准入。需正向非流/完整流/缓存/推理及负向缺帧/重复/跨attempt/矛盾用例；无真实授权不出网。临时门禁不能作为国内支持完成验收。
- 公开来源：[用户提供的官方入口](https://api-docs.siliconflow.cn/docs/userguide/introduction)、[Chat接口](https://docs.siliconflow.cn/docs/api/chat-completions-post)、[国内价格](https://www.siliconflow.cn/pricing)、[生效公告](https://docs.siliconflow.cn/docs/release-notes/overview)、[思维链限制](https://docs.siliconflow.cn/docs/userguide/capabilities/reasoning#311-input-parameters)。文档核验不是平台真实计量或可售证明。

**最小源/测试范围**（01/02只读依据，07未改源码；02先提交最终必要文件清单再获单写窗）：

| 范围 | 源与验证 |
| --- | --- |
| CNY模板/接口 | deeptutor/services/plans/contracts.py、store.py、deeptutor/api/routers/plans.py；tests/api/test_plans.py及现有plans账务测试，定点/未设/零/非法币种/同ID，不加历史USD兼容 |
| 套餐UI/中文 | web/features/plans/{types.ts,api.ts,PlansWorkspace.tsx,MyPlanSection.tsx}及现有中英翻译key/生成契约；web/tests/{plans-api.test.ts,plans-workspace.spec.tsx}及i18n/typecheck，不加面板/字体/全局错误机制 |
| CNY诊断 | deeptutor/logging/stats/llm_stats.py、__init__.py、deeptutor/runtime/agentic/usage.py、deeptutor_cli/common.py、deeptutor/agents/research/utils/token_tracker.py；tests/logging/test_llm_stats.py、tests/cli/test_common.py、tests/agents/research/test_token_tracker_pricing.py、web/tests/math-animator-types.test.ts旧字段fixture |
| 逐调用来源 | 复用现有BaseAgent._track_tokens、runtime/agentic/{labeled_step.py,loop.py}及agents/{base_agent.py,math_animator/capability.py,visualize/capability.py,_shared/capability_result.py}观察/输出；Book及其余现有直接消费者由02逐一列实际必要点，不做全仓替换或新价格平台；缺来源则未知，不拿聚合首模型估价 |
| 搜索金额出口 | deeptutor/services/search/providers/perplexity.py归一化为主；已确认流向services/search/types.py to_dict、services/search/__init__.py返回/_save_results、tools/builtin/__init__.py ToolResult.metadata，只按必要性改直接消费者；tests/tools/test_web_search.py、tests/services/search/{test_web_search_runtime.py,test_search_providers.py}验证metadata/导出不泄漏假CNY或0 |
| SF严格meter | deeptutor/services/llm/metrics.py与tests/services/llm/{test_metrics.py,test_usage_ledger.py}；仅协议确需才动现有reasoning_params/provider传参及其测试，保留ledger/receipt/权限回归，不以全deny测试代正向支持 |

接口/类型/fixture及实际cost_summary消费者须同步，避免旧美元字段和默认0残留；token-only Usage/ledger/前端页脚不改金额。不全仓替换美元符号（数学LaTeX等无关），本次A不增依赖、FX或价格平台；价格导入/统一转点已获用户通过01明确批准进入本阶段，具体契约与新增任务见第9节及tasks第8节；本次新增单一用途模块，不扩通用价格平台。旧25项证据不覆盖任务7，03的6.2/6.3及新范围均待验收。

### 9. 已确认的JSON原生CNY价格导入与统一换点（2026-10-15）

用户已通过01转交的明确选择批准本节进入本阶段：JSON原生CNY价→校验/差异预览→不可变price_version→管理员正整数N点/元的conversion_version→最高适用价生成下一套餐固定模型率。N的生产值在后台明确设置，不预填1或任何生产价格；保存价格不保存/开通套餐，不发点、不改变已开通权益或在途attempt。仅桌面，无CSV、自动同步、支付、利润系统、非LLM计量、移动端或依赖扩张。02CNY基础窗口已release，本节须01核对后另给扩展源码清单。

#### 9.1 唯一存储与身份

复用同一权威plans SQLite及PlanStore事务/operations，增加私有price_versions和conversion_versions，分别保存不可变内容、单调revision、actor、来源/规范化digest和结果引用，不另建配置文件/价格平台或读取供应商Key。价格内容不塞入学生可直接读取的template模型JSON；套餐私有来源引用与显式学生DTO分开。

复用现有model_catalog、provider_links及LLMConfig身份；导入行同时标明provider_name、profile_id、catalog model_id、supplier_model（实际API型号），服务器解析真实绑定并核对，不能按显示名/同名模型/同meter猜对应。私有binding_proof冻结连接引用、profile/model引用、provider身份、实际API model、wire/meter语义及服务器计算的无秘密endpoint指纹；不保存Key、header或带凭据URL。导入不能写catalog、换连接或启用模型。

#### 9.2 首版JSON与精度

文档顶层为schema_version=1、currency=CNY、unit=1M_tokens、entries；首版限制UTF-8 JSON不超过1MiB、最多1000条模型行，拒绝重复JSON键/重复绑定行与秘密字段，不自动读取source_url或出网验证。缺项/不认识的计费条件显示字段路径、行与原因，不静默删除或补0。

| 字段 | 确切口径 |
| --- | --- |
| 身份 | provider_name/profile_id/model_id/supplier_model必须完整；服务端以当前目录重新解析，无法映射留草稿，不能把裸别名当已绑定精确snapshot |
| 来源/有效期 | source_url、checked_at、effective_from必填；时间为带时区RFC3339，服务端归UTC；effective_until可空，有值须晚于开始。source是核对证据，不是供应商保证/价格API，内部版本号不冒充供应商版本 |
| 可表达价格 | flat，或daily_bands；后者timezone首版支持UTC/Asia/Shanghai、时段以HH:mm及结束24:00表达，按声明的半开区间验证无重叠且覆盖全天。未知阶梯/上下文分档/模态/批量条件保留草稿，不压平为可用费率 |
| 时点依据 | billing_time_basis明确request_start/request_end/provider_billed/unknown及来源；半开区间是规范化表示，不替供应商认定02/08点或在途拆分。unknown时诊断cost_cny未知；仅当全部适用条件/价均完整且取最大不依赖该归属时，才允许生成保守固定参考R，仍非真实费用硬界证明 |
| 五类互斥状态 | input（非缓存输入）、output、cache_read、cache_write、reasoning逐类声明priced/included/not_applicable/unknown；priced须price_cny，included须included_in及可信合同依据，禁止循环/重复收费；不适用须绑定合同支持。未定义不是不适用，SF cache_write不能猜0 |
| 单价P | 原生元/百万Token的ASCII十进制字符串，最多6位小数、最多18位整数部分；不复用售价2位校验器。拒绝float数值、指数、负值、非有限值、超精度/超长输入，不截断或先舍入到分。显式有证据0可保存，不等于未知/无限免费 |
| 就绪状态 | 保存可产生immutable draft或ready版本；未知价/类别/映射/不可表达条件使整版本draft，不能生成可引用模板率。修正另存新版本，不就地激活/改历史；未设置N不阻止保存价格，但不能生成R |

单价规范化为固定6位整数标度的micro-CNY/百万Token；相同数值/键顺序/空白经规范化后同摘要，原始未知条件摘要/阻塞原因保留在私有版本，日志不打印整份价目。ready只说明可表达/已核对的价格来源，不证明严格meter或平台实账。全0单价来源允许保存ready，但由9.3拒绝生成当前收费模型，不能靠最低点费修补。

#### 9.3 N、最高价与唯一舍入

conversion_version只保存管理员明确设置的正整数N（点/元），独立于price_version/套餐售价/T/W/G。points_per_cny以1–18位ASCII正整数字符串传输/存储，拒绝0、符号、小数、指数、布尔值或Number冒充；无N不生成默认版本/默认1。18位输入边界只限制首版导入请求，不改现有账本任意精度整数或6位点精度。

对每个绑定和真正单独计费类别，先验证全部适用时段/条件覆盖，再取p_max；不能拿未知阶梯/模态的最高已知一行冒充完整最大。精确计算：

    R_c = parse_decimal_6(p_max_c) × int(N)
    C_units = ceil(sum(token_c × R_c) / 1_000_000)

parse_decimal_6产生整数micro-CNY，乘N后才得到每百万Token的点数最小单位R，单位必须明确；整数乘法不经float/Decimal默认精度截断，不先舍入现金或每类rate。超6位/超长/解析或存储表示失败显式拒绝，不扩账本精度。R允许超过JavaScript安全整数，接口沿public_units十进制字符串，不转Number。实际attempt仅总和一次ceil，普通/包分摊不另舍入。

included/not_applicable只有合同证明后才规范化为不独立收费类别：已包含推理计在output，不额外C+R；不适用类别须meter保证相应收费向量为0，出现相反usage仍按原严格规则待核对。unknown绝不规范化为0。N>0且每模型至少一个R>0，保留ModelRate/PlanStore及U>0要求；全0模型不能保存为可收费套餐候选，不加最低费、不开放免费执行。这里的每元换点是价源换算规则，不是点数兑现金或套餐售价。

#### 9.4 既有router扩展与幂等

全部新接口仅require_admin；学生读/写在文件、目录/版本、数据库及外部副作用前拒绝。只在现有plans router扩展：

| 接口 | 请求/结果和副作用 |
| --- | --- |
| GET /api/plans/pricing | 管理员读取两类版本、各自当前revision/来源/状态，无Key；不调用供应商。按显式版本取完整私有内容 |
| POST /api/plans/pricing/preview | base_price_version/expected_revision+document；未设N明确null、不自动带入1，只返回规范化内容、preview_digest、绑定proof、字段阻塞及相对该基础版本的新增/变价/缺失/映射变化，无写入 |
| POST /api/plans/pricing/versions | operation_id+base_price_version/expected_revision+document+preview_digest；服务器重解析/重算摘要并核对绑定，请求save_as明确draft/ready，服务器不把失败ready静默降级为draft；事务写一个immutable版本及原操作结果。缺失行明列，不删旧版本/模板或补0 |
| POST /api/plans/pricing/conversions | operation_id+base_conversion_version/expected_revision+points_per_cny；独立CAS保存一个不可变N版本及结果，无价格/套餐/发点副作用 |
| POST /api/plans/pricing/rates-preview | 已保存price_version+conversion_version+expected_price_revision/expected_conversion_revision+models身份列表；服务器生成R、basis/proof及逐模型阻塞，不接客户端rates，不改套餐 |
| POST /api/plans/templates（既有） | plan输入models仅profile_id/model_id身份、pricing_ref为price_version/conversion_version/两类expected_revision/rate_preview_digest；禁止raw rates/meter_id作为可写输入，server重新派生、验证真实meter后冻结。addon不接受价源/模型率，原G/售价规则不变 |
| GET /api/plans/operations/{operation_id}（既有） | 仅管理员核对上述管理操作原结果，不出网/不新生成版本；学生原执行查询不返回这些私有管理结果 |

价格保存、N保存、套餐保存是三个独立管理操作/原ID及提交快照；digest覆盖kind/actor、规范化内容、基础revision及请求带的proof。复用BEGIN IMMEDIATE，先同ID同摘要查原结果，再对新操作做CAS/当前绑定检查；同ID异内容/异类型/异actor拒绝，不因原保存推进head误报冲突。校验→版本分配/写入→审计/结果同一事务，失败无半版本。预览后目录/基础修订变化必须刷新，不能只靠客户端“已预览”。

unknown/超时只查各自原ID，保留对应草稿和原快照；查不到仅同ID同内容重送，不新建ID盲存。未确认的价格/N版本不可被模板引用；旧版本只供既有有效期/在途追溯，不给新模板绕过当前统一N；新保存/新开通/升级须显式引用当前ready价和当前N，任一head/CAS变动即要求重新预览，不能保存时悄取latest。既有有效期的新attempt仍用原R，单纯新价/N、旧价不再供新发布或来源有效期变化不使原期费率失效；其新attempt仅重核实际绑定/原权益额度，不查询新发布head。该期标准加包不因N更新被禁，仍只发固定G/同到期，不换算余点、重发周额或改变R。未决操作ID跨工作区切换保留，离页/刷新沿既有未保存保护，不宣称未生效/已保存。

#### 9.5 冻结、绑定漂移和学生白名单

新模板及新开通/升级必须核对显式当前ready价格版本/当前N及两类expected revision，过时只供已生效期/在途追溯；draft价格保存不替换current_ready，不能保存时偷偷取latest。2026-12-15（yu 决定放宽）：版本号已钉住内容，之后保存的draft不改任何费率，所以不让它使早先保存的模板过期：expected_price_revision只需落在当前ready版本的修订号与最新修订号之间（那一版或其后的draft），早于或超前的值、非整数仍拒绝；expected_conversion_revision与price_version/conversion_version仍须等于当前值，保存新的ready价格或新N照旧使旧模板需要重新预览。新模板私有冻结price_version/conversion_version、来源行/最大价依据、N、生成R、计量语义与binding_proof；账号开通/升级只拷贝指定模板来源，attempt及receipt的rate_proof继续覆盖冻结来源。上游导入/N改变只生成新版本/下一模板，不改已开通T/W/G/率、原期或已可能发attempt，也不自动开通学生。

每个新物理attempt在SDK出网边界重新解析实际provider连接/profile/model及真实wire/body.model，与冻结proof比较；不仅比较meter_id。目录保持同一model_id却由mini改为4o（同meter仍合法）、改供应商/端点/实际型号或无证明别名绑定，必须在新预占/出网前拒绝并提示管理员建立正确新版本；模型候选redacted_model_access复用同一冻结绑定检查，漂移后不再给可选项；尚未发出的hold按既有安全释放/重准入。解析后实际wire再变亦拒绝，不能以旧配置过门后切新model。API Key轮换本身不是价格身份变化，但每个物理attempt仍重新准入；Key不入proof。已可能发attempt用原proof/receipt核对，不因后续目录/价/N变更改账或再发。

旧无来源开发模板不补假provenance、不作为新开通/升级候选；已有发额/hold不重算。缺冻结绑定无法证明的新attempt明确阻止，按既有向上升级/到期新期或经01核对的隔离开发账处理，不增同级换版/余额重置后门。

当前_snapshot直接返回period.plan、PlanSnapshot.plan为dict[Any]，public_units只转数值，不能承载新私有字段。新增显式PublicPlan/PublicModelRate白名单，字段限定template_id/version/name/level/total_units/weekly_units/duration_days/models，models仅公开profile_id/model_id/label/rates_units；余额/期周状态沿原顶层DTO；不得返回P/N、price/conversion内容/来源URL、真实连接/绑定指纹、Key或配置。覆盖/plans/me、学生operations/settlement、候选、错误/事件及cost_summary：学生只获Token/点数安全投影，管理员现有诊断才读上游CNY估算；不以UI不显示替代服务端投影。admin查询可看完整无秘密来源；既有settlement白名单保持，不能加整份rate/template。

#### 9.6 CNY诊断与本轮7.2的正向接通

7.2不是“全部金额未知”即可完成：pricing.py提供基于已保存ready原生CNY价版本的逐调用查询/估算，复用真实provider/model绑定与调用UTC时点。点数来源rate_price_version与现金估算cost_price_version区分：新调用可按调用时已保存且有效的最新ready价估算上游成本，学生仍用原冻结R；每调用冻结其cost_quote版本/互斥用量依据，不回算历史或从首模型估价。

flat价且有效绑定/用量齐全时可正向精确估算；daily_bands只有供应商计费时点/包含规则明确且事件时间落在该已保存版本的范围时可估算，归属/跨段不明为null，不装实账。未知价/N不得默认0/1；N缺失不妨碍有可信P的现金估算，但禁止生成R。多模型逐调用相加、任一未知则total未知，不把同名不同供应商或LLMStats/UsageTracker两观察面合并。

管理员调用无学生套餐时也可由服务器按当时已保存ready价查可信binding，缺依据就未知；不另开供应商API或使用美元fallback。CNY诊断正向/未知fixture都必须通过，真实SF缺硬界/终帧仍独立未完成，不以价格导入成功绕strict meter。

#### 9.7 已复核的桌面流程与最小文件

沿08经01转交的Hallmark复核：/admin/plans“模型与计量”旁加“导入人民币成本价目”，进入同页整宽核对工作区；长ID/多行小数按现有列表换行，非强制横滚。JSON文件/文本输入→校验/逐行阻塞→新增/变价/缺失/映射差异→官方Dialog确认“保存价格版本”或“保存草稿版本”。独立N输入/保存规则版本；套餐返回后选择已保存price/N版本，模型率只读显示，最终沿原模板保存栏保存下一套餐版本。价格/N保存成功分别写“价格版本已保存”/“换算规则版本已保存”，不能写“套餐已保存/已开通”；无N、全0、draft、unknown/冲突/失败各自清楚，不撤原套餐草稿。三桌面/四主题与原字体策略不变，无新移动布局或面板体系。

| 允许规划的最小源路径 | 必要作用；非本轮源码授权 |
| --- | --- |
| 拟新增deeptutor/services/plans/pricing.py | 单一用途JSON/6位整数解析、类别/时段校验、绑定proof、最大价×N与CNY quote；复用points.py的scale/一次舍入，不改其数学 |
| deeptutor/services/plans/contracts.py、deeptutor/services/plans/store.py、deeptutor/api/routers/plans.py | DTO/两类私有版本/同库事务和operations、五个新pricing接口、TemplateSave身份+来源、原模板/账本接线及学生白名单；不新建router/ORM/价库服务 |
| deeptutor/services/llm/metrics.py | 复用_catalog_binding及实际SDK边界，freeze/逐attempt比对真实绑定、price provenance进rate/receipt；不放宽strict meter或替代7.4/7.5 |
| deeptutor/logging/stats/{llm_stats.py,__init__.py}、deeptutor/runtime/agentic/{usage.py,labeled_step.py,loop.py}、deeptutor/agents/base_agent.py | 将已保存可信价源与实际逐调用绑定/时刻接入现有CNY估算，缺依据未知；只改需要的观察入参/现有调用点，不新建聚合平台 |
| deeptutor/agents/_shared/capability_result.py、deeptutor_cli/common.py、deeptutor/multi_user/model_access.py | 既有公共cost_summary/CLI角色与模型候选白名单回归；只在实际出口必要点修投影，不向学生输出供应商P/N或配置 |
| web/features/plans/{types.ts,api.ts,PlansWorkspace.tsx,MyPlanSection.tsx}，拟新增同目录PricingWorkspace.tsx | 新导入/核对工作区、N独立操作与只读派生率，原页面/草稿/Dialog/unknown查询；沿web/locales/{zh,en,de,pl}/app.json既有key及生成契约，不另开路由或设置平台 |

model_catalog.py/provider_links.py只复用/只读，不把价格塞进catalog或settings_profile，不改provider/factory、Key、owner helper或新依赖。其余7.2已列研究/搜索成本出口继续原窗口范围，不因本节机械全改；02若证实新增直接调用点，先报01调整精确清单。

测试最小范围：拟新增tests/services/plans/test_pricing.py（parser/时段/类别/N/整数转换/DB版本与quote）；现有tests/services/plans/{conftest.py,test_points.py,test_attempts.py,test_call_wiring.py,test_access.py}、tests/api/test_plans.py及tests/services/llm/{test_metrics.py,test_usage_ledger.py}（模板来源、防伪/漂移/公共投影/原attempt）；既有tests/logging/test_llm_stats.py、tests/core/{test_record_streamed_usage.py,test_labeled_step_finish_usage.py}和tests/cli/test_common.py补CNY正向及角色；web/tests/{plans-api.test.ts,plans-workspace.spec.tsx}补JSON整宽流程及未知/冲突；同步web/features/plans/types.ts；按现有web/scripts/generate-contracts.mjs核对web/contracts/generated/api.ts（生成器覆盖变更才更新，不手改生成物，turn-protocol.ts无协议变更不动），依次contracts/i18n/typecheck及适用检查，不添加测试依赖或真实API。

验收例均为离线fixture：P_input=0.123456/P_cache=0.010001/P_output=0.200000、N=7，则R=864192/70007/1400000；非缓存3、命中1、输出5（推理为输出子集）成本0.000001380369元、点数总和9662583除1e6仅ceil一次为10单位，逐类ceil得11必须拒绝。N为测试输入，不是生产默认。另须覆盖超JS整数字符串、超6位/18位、全0、无N、unknown类别、时段缺口/重叠/未知阶梯、同ID丢响应/异内容/CAS、客户端raw rates、同meter改实际model、学生深层字段泄漏和价/N更新后旧hold/receipt不变。上述创建模板的conftest/API/账务/接线fixture须先真实保存price/N版本再由服务器生成，不留direct raw rates模板绕过；纯charge_units数学单测仍可直接给整数率；全0来源可存但发布失败，当前N更新后新模板拒旧N，旧开通/attempt继续原率。真实模型/真机/学生试用及03独立QA仍未签。

## Risks / Trade-offs

- [真实硬上界/usage不可靠] → 阻止该收费模型或外agent入口，离线adapter fixture不冒充真实模型计量校准；图像/隐藏推理未知同样处理。
- [unknown预占长时间锁点] → 明示held/pending及核对状态，证据化恢复、不自动全退；不提供任意用户余额加减后门。
- [周限被当赠点/升级或包重复发额] → 周只是上限，升级仅按当前冻结T补D，包独立模板发放，原锚点/到期和已耗/hold不重置。
- [旧hold跨周/升级被重新分摊] → 固定已可能发attempt的原桶和分摊，只结算自己的hold；释放不增加新周限或新期钱包。
- [模型/任务或API Key内重试漏管] → 底层每次出网先预占，外meter抑制内层诊断不影响点数门禁；未覆盖路径禁学生执行。
- [多库/多host不共享预算] → 收费入口使用统一权威事务库，无法满足则拒绝；独立QA需真实跨进程共享库测试，不以同event loop代替。
- [旧授权误迁为购买、旧数据被删] → 无自动购买映射/历史扣点，保留原文件/令牌/会话/索引和资源权限。

## Migration Plan

原套餐/周桶/升级/分摊实施及25项自测记录保留，本轮仅修规划。完整CNY方向和不兼容旧USD开发数据已有用户确认；01核对后另开02源码窗使用openspec-apply-change，先完成A的离线契约/金额链/局部中文，B待协议补证并完成正向meter，不另建钱包/支付/Usage架构。无旧USD迁移/FX/重标；需重置隔离临时账先列路径，禁止自行清理主data或未决证据。部署仍另获授权。

02自测与03独立verify+Chrome在业务源码冻结窗口进行；03只写验收产物，回报01释放后才再派02修复。04仅在授权版本窗口整理OpenSpec/必要截图/既有CodeGraph状态，提交/推送另按授权。真实模型/消费/部署/日常启用需后续明确授权，不凭套餐模板数值自动启用。

回滚保留全部已发点/结算/hold审计，不回滚余额快照覆盖消费；旧版本会绕过套餐准入，不能在收费账号仍可消费时直接恢复旧权限。需先停收费执行、核对未结算请求，再按审阅版本恢复；不删除unknown或重新出网重发。

## Review Items

已确认单一套餐/只向上/原到期差额/7天锚点/包突破周限且同到期/不结转及原LLM范围，不再重开。已确认执行的最小规则：高档W不低于当前且立即生效但保留已用/held；普通优先、包FIFO、已可能发attempt固定原分摊；版本冻结/停售不撤既有、6位精度及逐attempt只舍入一次。这些原规则已进入实施并有25项开发自测记录，不重新开选项。第8节完整CNY方向已有用户确认；生产level/T/W/G/售价/时长/点数率仍由管理员配置，原生CNY计价证据及SF完整硬界/流终帧仍待补证，本稿不批准真实消费。

字体来源边界：用户给07职责时明确了普通文本沿现有UI sans、Markdown不另切独立衬线的产品目标，该目标不因01/08代理意见撤销。本轮套餐任务只复用当前官方组件/渲染、不增加字体改造；如实际区域策略与用户目标有差异，由01另行整理范围，不在本期悄悄统一sans或反向要求切衬线。既有字体计算样式仍未实测。

验收分列02自测、03独立QA、HTTP/API mock、跨进程账务、真实Chrome、真实模型/API、真机/学生试用；本轮07只有规划与公开资料/只读证据；旧02自测不覆盖CNY增量或国内真实模型。新增重点：7天/最后短周、普通/包hold与实际分摊、跨周/升级/到期unknown、递进升级D不重发、包FIFO与多包、管理操作丢响应/CAS、双限制最后余额争用；原DONE后标题/key轮换/可信归属、脱敏和三视口四主题继续。
