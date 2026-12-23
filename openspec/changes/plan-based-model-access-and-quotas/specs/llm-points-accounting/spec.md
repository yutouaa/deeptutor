## Purpose

在每次学生LLM实际请求出网前联合核对普通总点数、当周上限和同期开通的加油包，以可信usage和冻结费率结算。区分预占与实际消耗，保持跨周/升级/到期分摊、并发幂等及可信账号归属；未知usage保留待核对，不将估算或周限当额外点数。

## ADDED Requirements

### Requirement: 点数按冻结口径精确换算

系统 MUST 用整数最小点数单位和定点整数/有理数计算，按attempt准入时冻结模型费率处理可靠usage的互斥输入/输出/缓存，明确reasoning是否已含输出。完整类别加总只向上舍入一次得到实际C，再分摊普通/包，不按池再次舍入；不能用浮点、字符估算、未知模型价格或cost_summary售卖结算。

#### Scenario: 含缓存和推理的usage
- **WHEN** 适配器返回有可靠语义的缓存、输入、输出和推理 token
- **THEN** 按冻结类别与费率计算一次实际点数，缓存或推理不重复扣除，重复结算不再次舍入/扣点

#### Scenario: 缺费率或usage未知
- **WHEN** 调用前缺适用费率/可靠计量能力，或调用后缺可信实际 usage
- **THEN** 前者不发请求；后者显示待核对并保留对应预占，不把 estimated 当真实或 missing 当0

### Requirement: 所有LLM调用有可信扣额主体

系统 MUST 从已认证发起人或可信持久化作业记录获得扣额账号，并传播到主 LLM、标题、摘要、推理、工具辅助、实际重试及后台执行；不得使用凭据 owner、synthetic partner、客户端字段或缺省管理员作为学生扣额主体。任务模型 MUST 属于该账号套餐且有费率；管理员平台运维测试单独审计，不扣学生额度。

#### Scenario: DONE后的标题和后台辅助
- **WHEN** 聊天 DONE 后生成标题，或后台运行学生摘要/审计任务
- **THEN** 新调用仍检查该学生当前权益并前置预占；DONE不代表全部扣额完成，不丢失原账号

#### Scenario: 自动标题无可准入额度
- **WHEN** 已完成回答后的自动标题无法通过套餐模型或点数准入
- **THEN** 不发标题LLM请求，使用现有首消息截断标题，不撤回已完成回答或虚构标题消耗

#### Scenario: 外部CLI或未知主体
- **WHEN** 外部 agent CLI、远程 agent 或其他平台 LLM 入口无法验证 usage、费率、消费上界或扣额主体
- **THEN** 学生收费执行在进程/连接/API副作用前被拒绝或停用，不漏扣或转扣管理员

### Requirement: 调用前原子预占硬额度

系统 MUST 在每个真实attempt前原子检查有效套餐/模型、可信最大消耗U及同一期双限制与包余额。普通可准入为套餐总剩余扣普通hold与原周限剩余扣当周普通hold的较小值；按本稿普通优先建议先预占这部分，再用包补U不足，包不占周、不改套餐初始总点数。全部分摊和稳定attempt持久成功后才出网。账号跨模型/会话/workspace/worker/进程共用预算，任何池不足、事务失败、模型不合法或无上界均不调用，所有余额/周剩余非负。

#### Scenario: 最后一份额度并发争用
- **WHEN** 两个进程为同账号并发申请仅够一个请求的预占
- **THEN** 普通总点数/周限/包分别参与同一原子争用，最多一个成功并发出请求，另一被拒绝；不得抢其他attempt的hold，其他账号不受影响

#### Scenario: 持久化失败
- **WHEN** 权益读取或预占事务不能可靠完成
- **THEN** provider调用次数为0，显示额度确认失败，不继续免费执行

### Requirement: 普通与各包按自己的预占分摊实际消费

系统 MUST 按预占事务时序固定每个attempt的普通及各包hold，本稿建议多包按发放时间与稳定包ID排序。可信C不超过U时，先消费该attempt自己的普通hold，再消费自己的包hold，释放各来源未耗；普通消费同时记一次总消费及一次原周使用，包消费不占周。U只是上界，不是最终消费；周hold是同一普通hold的限额占用，不能再扣一个钱包。不得抢别人的hold、在升级后重新分摊或按每池重舍入。C超过U MUST 保留pending并停用该路径，不扣负/偷偷补扣或继续宣称硬上限。

#### Scenario: 预占含包但实际仅需普通
- **WHEN** attempt上界12、普通hold8、包hold4，可信实际C为6
- **THEN** 普通只消费6、原周只记6，释放普通2和包4，包消费为0，不以12记账或重复扣周；此为非生产fixture

#### Scenario: 多包分摊
- **WHEN** 自己普通hold不足以覆盖可信C，预占关联两个包
- **THEN** 按固定顺序只消费各自包hold内的剩余C，各来源释放未耗，合计结算恰为一次C；其他并发hold不受影响

### Requirement: 周窗口只重置使用上限

系统 MUST 以原开通服务器UTC时间起每7×24小时半开窗核算周限，边界归新周，末周在原到期截断。仅下一锚点边界严格早于到期才有next_reset_at；相等/更晚返回null，到期/无有效套餐不创建未来周窗。周剩余不结转，重置不发总点数/清总已耗/held/包，不改原锚点。按建议高档W立即生效但当前周已用/全部普通hold照计，历史关闭周不变，包不计周。未耗总量只在确有新周时再受其限制，已耗总量不因重置恢复。

#### Scenario: 周边界与最后短周
- **WHEN** 到达原开始后第7天整或套餐到期前不足7天的最后窗口
- **THEN** 仅边界严格早于到期时由服务器建新周限制而不发点/结转；末窗下一边界>=到期则next_reset_at为null，相等也无下一周，到期后无未来周窗，不按本地午夜/客户端计时重置

#### Scenario: 总点数与周限制分别耗尽
- **WHEN** 周可用为0但普通总量尚存，或普通总量已耗尽而新周开始
- **THEN** 前者普通不能准入，可用有效包/向上升级，仅next_reset_at非空可等实际重置；后者周重置不恢复总量，包/升级仍遵循模型/原到期，null不能宣称到期后恢复

### Requirement: 提交与执行attempt分别幂等

系统 MUST 区分提交标识、执行标识及真实 provider/key attempt 标识。重复提交、回放、重连、重复消费记录和结算 MUST 不重复预占/扣点；明确 retry/regenerate 的新执行、自动 provider 重试和 API Key 轮换的实际调用 MUST 分别准入与结算，未受控的内层重试不得开放学生收费执行。相同幂等标识不同请求内容 MUST 拒绝。

#### Scenario: 传输重连与回放
- **WHEN** 学生重连查询同一次请求或重放已持久化事件
- **THEN** 返回原执行及结算状态，不创建新调用/扣额；失败状态不自动解释成重试许可

#### Scenario: 明确重试与provider重试
- **WHEN** 学生明确重试，或受控适配器准备再次调用provider
- **THEN** 使用新的稳定执行/attempt关联并重新预占，已有实际消耗不被覆盖或全额释放

### Requirement: 失败只释放已知未消耗预占

系统 MUST 在成功/部分/失败/中断/取消后按可信C及固定来源幂等结算，只释放确认未耗。明确未发出或提供方证实零消耗才可全释放；超时/断流/crash/未知结果保留普通、原周及各包hold，pending是held子集，不再重复减余额，不承诺未扣/已退款或盲重发。

#### Scenario: 取消时已产生消耗
- **WHEN** 学生取消已产生可靠usage的请求
- **THEN** 消耗正常结算，只释放余下预占，保留输入与已生成内容

#### Scenario: 崩溃恢复
- **WHEN** 服务重启时发现已持久化预占但未知外部请求结果
- **THEN** 恢复为待核对，只重放已确认状态；可信证据才能幂等结算/释放，不凭lease过期自动退点或再发请求

#### Scenario: 换了别家来回答（yu 2026-12-23 定）
- **WHEN** 同一次提问已转给路由组里的下一家，上一家那次结果未知或后来才答完
- **THEN** 上一家那次的hold当场全部释放、学生不付；之后读到的可信用量只记作运营成本，读不到记为未知，不当成0

### Requirement: 期周权益与费率不会跨结算改变

系统 MUST 固定已可能发attempt的原期/原周/权益/模型/费率及分摊，跨周/升级不重置已耗/hold/pending，旧普通C仅计原周，包不计周。可靠未耗普通hold在期仍有效时释放同一期总池并仅释放原周占用，不增加新周上限；包释放回原包。到期后各池释放归失效，不流入新期；未知不能自动退款到新周/新期。仍明确未发却跨边界的预占 MUST 先安全释放再按当前快照新准入；真实retry/key轮换/辅助新attempt均重新查双限制/包/权限。

余额查询 MUST 来自同一权威快照，分开普通总余额、当前周使用上限、各包余额及held/pending/expired。当前可准入等于受总量及周限制后的普通可用加包可用，不能将总余额、周剩余和包三者相加或再减hold。

#### Scenario: 旧周unknown在新周核对
- **WHEN** 原周可能已发attempt在新周仍unknown，后来取得可靠消耗/零消耗证据
- **THEN** 保持原分摊，C计原周；未耗普通在期有效时回同一期总池但不增加新周额度，包回原包，无证据保持held

#### Scenario: 可信usage已返回但结算事务失败
- **WHEN** 严格adapter解析最终usage后已独立事务保存绑定原account/operation/attempt/fence/meter/wire的不可变服务端receipt，后续结算事务失败或进程重启
- **THEN** 管理员仅按原operation核对服务端已有receipt，以原proof幂等结算并留actor与结果审计；不接受客户端金额/usage/evidence、不出网或生成新attempt，可靠零usage仍只释放原hold并沿原周/到期归属，receipt缺失/冲突/保存失败不解除pending或hold

#### Scenario: 在途升级
- **WHEN** 原版本attempt已可能发送，管理员向上升级并发差额
- **THEN** 原attempt按旧模型/费率/分摊结算，当前周已用/hold及包保留；新attempt用新权益，不能因升级把旧包消耗重分为普通或重发整包

#### Scenario: 调用跨到期或版本变更
- **WHEN** 已发出的请求跨越旧期到期，而之后管理员修订模板或续开新期
- **THEN** 原attempt仍按旧期冻结版本/分摊结算，旧未耗普通/包释放归失效，不转扣新期；后续新调用检查当前有效权益，旧期有包也不能继续发请求

### Requirement: 现金成本只采用可信原生人民币语义

系统 MUST 将现行受信管理面现金估算及累计出口统一为cost_cny/total_cost_cny，使用Decimal与十进制字符串，不保留美元价格表、美元fallback/字段别名，不做FX或旧数据迁移兼容。仅原生CNY价格与精确供应商/模型/计价版本、互斥可信用量齐备时可估算，并与供应商实账区分。缺价格/币种/适用用量为null；多模型须逐调用计价，任一金额未知则合计未知，不能用首个模型套总Token、按0吞掉未知或用已知小计冒充total。缓存是prompt子集、reasoning是completion子集时不另加；两个诊断观察面不得相加。极小已知非零不得显示为0。现金估算不得成为点数结算依据。

范围 MUST 覆盖运行时/统计/CLI及既有研究诊断成本输出、调用方/fixture和第三方产品成本出口；第三方仅USD或币种不明的原始usage.cost不当CNY汇总，保留Token/搜索功能，不扩非LLM点数或新Usage页。T/W/G与冻结点数费率不变，不设点兑元。

#### Scenario: 上游报价无人民币依据
- **WHEN** 模型或第三方仅有美元价格、币种不明cost、缺失成本字段或不完整计费用量
- **THEN** 产品现金金额及受影响合计为未知，不按0、美元旧数或汇率补值；Token继续显示，点数准入/结算仍按原严格契约

#### Scenario: 多模型精确人民币估算
- **WHEN** 多次调用各有精确供应商/型号/计价版本的原生CNY价及完整互斥用量
- **THEN** 逐调用定点计算后汇总并标人民币估算，不以首模型价套总Token、不混同名供应商或重复累加观察面；任一调用未知则total未知，极小非零不显示0元

### Requirement: 国内严格计量有完整计费硬界与终帧证明

系统 MUST 为SiliconFlow复用既有传输与账本/receipt并建立独立严格meter，绑定精确国内型号、计价版本、全部计费输入和全部生成（含隐藏推理）的官方硬界及非流/流最终usage契约。V4的max_tokens不含CoT、thinking_budget非强制、enable_thinking=false未保证、1M/384K等缩写均不得充当完整精确上界；用户批准或有限测试不能替代技术证明。证据不足时数值U/真实费用上限不得编造，国内能力仍未完成，不靠全deny验收。

系统 MUST 验证prompt/命中/未命中一致、reasoning与completion包含关系及缓存双字段一致；若reasoning已含completion则不另加。流式首个非空usage不能自动视为完整，未记载include_usage不能假定支持。缺终帧、矛盾、取消/断流未知或超U保留原hold/pending；每物理重试独立准入，取消不默认零费。正向非流/流/缓存/推理及异常证据全部通过后，仍须另获真实校准/费用授权。

#### Scenario: 思维链和缓存不重复计量
- **WHEN** 型号绑定的可信最终usage证明completion含reasoning，prompt总量及两套缓存字段一致
- **THEN** 严格meter产生互斥输入/缓存/输出，reasoning只作其中明细不二次收费，以冻结率只舍入一次并先保存receipt

#### Scenario: 缺终帧或硬界
- **WHEN** 仅收到中间usage、终帧/字段冲突，或调用前无法证明完整计费硬界
- **THEN** 已可能发请求保留原预占待核对，调用前缺硬界则不发；不得以首个usage、answer max_tokens或关思考伪装正向支持

### Requirement: 原生单价乘统一N精确生成冻结R

系统 MUST 对完整可表达条件逐类别取最高适用价P，用parse_decimal_6(P)得到整数micro-CNY再乘正整数N生成现有每百万Token的最小点数单位R，不经float、不先舍入到分/逐rate、不扩大6位点精度。P/N首版最多18位整数部分、P最多6位小数，超界显式拒绝；R按现有任意精度整数及接口字符串保存，超过JavaScript安全整数不得转Number。实际attempt仅sum(token×R)后一次ceil，普通/包分摊不再舍入。

类别 MUST 明示priced/included/not_applicable/unknown；已含推理只在output计费，合同证明不适用方可规范化为非独立收费，否则未知不得填0。price_version/conversion_version、来源行/最大价依据、绑定proof及R冻结到私有模板/attempt.rate和receipt rate_proof；公开attempt.snapshot仍仅period/week/entitlement。settle沿原attempt率，不重查当前价格/N。

#### Scenario: 单次舍入与大整数
- **WHEN** fixture单价input/cache/output为0.123456/0.010001/0.200000，N为7，互斥Token为3/1/5
- **THEN** R精确为864192/70007/1400000，合计9662583除1e6只ceil为10单位，不逐类别得到11；大R字符串往返不损精度，测试N不成为生产默认

#### Scenario: 价或N更新后原attempt结算
- **WHEN** 新价/N版本保存，旧attempt已可能发出且保留原来源/hold/receipt
- **THEN** 仍按原率/分摊幂等核对，不改公开snapshot、不重发/重置已用或pending；仅新套餐/开通/升级要求当前来源，既有有效期新attempt只查冻结实际绑定而不查当前price/N head，继续原R

### Requirement: 新物理请求与价源实际绑定一致

系统 MUST 在现有SDK出网边界为每个新attempt重新解析并比对冻结的无秘密provider连接/profile/model/实际API型号与wire/endpoint proof，候选redacted_model_access复用同一一致性检查；同meter不代表同价源。Key/header不进proof，正常轮Key不使价失效，但每个物理attempt仍独立准入。无来源旧开发模板不得补猜测绑定，缺证据新请求拒绝；已发attempt仍按旧快照核对，不增加同级换版或余额重置机制。

#### Scenario: 同meter内目录更换实际模型
- **WHEN** catalog的同profile/model ID由mini改到4o且两者同属openai_text_v1，或实际provider/endpoint/型号改变
- **THEN** 候选不再可选，新请求在出网前拒绝并提示建正确新版本，不能按旧价计新模型；已可能发请求保持原proof/receipt

#### Scenario: 解析后wire变化与正常轮Key
- **WHEN** 过门后实际wire的model/endpoint与冻结proof不同，或仅受控轮换同绑定API Key
- **THEN** 前者不允许发送；后者不改价身份但仍新attempt查额度，Key不进入price/attempt/projection，不能借轮换改实际型号

### Requirement: CNY诊断接已保存可信价源且只向管理面披露

系统 MUST 将7.2的现行CNY金额链正向接入已保存ready价格版本，按每次真实provider/model/计费时点和互斥usage计算并冻结cost_quote来源；不把全未知当接入完成。现金cost_price_version可随新调用采用当时有效新价，学生rate_price_version/R仍按既有期冻结；更新不回算旧调用。flat正向可验，分时归属不明/无可信价/版本或usage为null，不能当供应商实账、0或已知小计。

供应商CNY金额/来源/N MUST 仅管理员或可信本地管理诊断可见；学生RESULT/cost_summary及自身operation/快照/候选继续Token/点数白名单，不因前端未展示而保留原价。N缺失不妨碍可信P的现金估算，但不可生成学生率；不得默设1、美元fallback或新增非LLM点数。

#### Scenario: 保存价源产生正向CNY估算
- **WHEN** 已保存有效flat原生CNY价格，可信逐调用绑定/用量齐全
- **THEN** 管理诊断得到精确CNY估算及版本，混合任一未知则total未知；学生事件只含Token/点数，N缺失也不能被默认为1

#### Scenario: 分时边界或来源不能确认
- **WHEN** 计费时点/跨段规则不明、未知条件无法覆盖或实际绑定与价源不符
- **THEN** 对应现金金额/total未知且不伪称实账或0，价格导入/管理确认不替代strict meter全计费硬界/终帧证明
