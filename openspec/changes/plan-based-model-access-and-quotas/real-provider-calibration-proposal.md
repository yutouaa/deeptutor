# 人民币全适配与国内提供方校准方案

日期：2026-10-15（Asia/Tokyo）。07产品交接稿，供01核对和安排后续窗口。用户已直接确认“现有数据可以不用管他，因为还在开发中，直接完全适配人民币”；01据此开放本change六份规划及本报告单写窗。真实API/模型/Key、费用、部署、日常启用及Git仍未获授权，01已转交02完成并release CNY基础7.1–7.3实现/开发自测，价格导入/绑定扩展仍待01另开；07未复跑实现测试，不代03签核。

## 1. 本轮结论与范围

- **A可离线实施**：现行货币契约/售价、运行时与CLI及既有诊断成本链统一CNY；局部套餐中文。旧USD数据/操作body不迁移兼容，不做FX、不把旧数字改标人民币；无主data/用户目录删除授权。
- **B仍待完成**：复用既有SiliconFlow传输、账本、幂等及不可变receipt，补独立严格meter和国内正向证据。精确型号/计价绑定、全部计费输出硬界和完整流终帧契约尚缺，不以全deny、关思考或旧海外meter宣称国内支持。
- **C已批准纳入本阶段**：用户经01明确选择JSON原生CNY导入→不可变价版本→正整数N点/元→最高完整适用价生成下一套餐固定率。已正式写入六份planning，契约/最小源测试见design第9节，新增任务8.1–8.5仍未完成；本轮只改规划，02基础窗已release，新价格/源绑定须01另开源码窗。

旧报告SHA256为91abefa26f0b6690210b301b423fd8c092a9e1e0a3902206f06e992c33881645；其三个海外snapshot、mini先行及最多20请求方案已作废，未授权、未执行、未消费。旧外币价格/预算表全部撤下，不沿用为人民币预算；保留此摘要作为失效证据，不另建文件。

## 2. 国内公开价格及证据边界

| 国内官网模型deepseek-ai/DeepSeek-V4-Flash | 缓存命中 | 非缓存输入 | 输出 |
| --- | ---: | ---: | ---: |
| 北京时间02:00–08:00 | 0.15 | 1.50 | 4.50 |
| 其他时段 | 0.30 | 3.00 | 9.00 |

单位均为元/百万Token。[国内价表](https://www.siliconflow.cn/pricing)与[2026-08-25公告](https://docs.siliconflow.cn/docs/release-notes/overview)交叉支持原生CNY及北京时间，公告生效日2026-09-01，最终价格以供应商实时展示为准。公告未明确02/08点端点、在途跨时段按开始/结束/逐Token归属，不能自行补规则；保守预算不依赖低谷。

| 待证明事项 | 已有资料与限制 | 对校准的影响 |
| --- | --- | --- |
| 精确国内0731绑定 | Chat API请求示例已确认wire ID为deepseek-ai/DeepSeek-V4-Flash；国内价表是无后缀ID，国内官网新闻提及0731，国际官方型号页给deepseek-ai/DeepSeek-V4-Flash-0731，但不能证明国内别名/计价版本绑定 | 不能把截图后缀、国际价格或内部快照号当国内合同 |
| 全部计费生成硬界 | Chat的max_tokens明确排除CoT；当前Chat API页列thinking_budget为多数reasoning模型的思维链输出上限，范围128–32768，并列reasoning_effort=high/max适用于V4-Flash，但未证明V4具体thinking_budget强制停止、完整CoT边界或enable_thinking=false有效 | 禁用256+32768预算法，不能用字段范围、超时或关思考代替硬界 |
| 精确整数与范围 | 用户截图经01转述为1M/384K；国际官方页为1049K/393K，均无本轮所需完整精确范围证据 | 不猜十进制/二进制展开；I_bound/G_bound仍未知 |
| usage互斥 | Chat示例P=15、C=1540、R=1190、total=1555，并列completion_tokens_details.reasoning_tokens、prompt_tokens_details.cached_tokens、prompt_cache_hit_tokens、prompt_cache_miss_tokens，支持R为C子集；cache细分及命中/未命中双字段需一致 | 只是字段/数值示例，不证明0731全情形；不能C+R或重复扣缓存 |
| 流最终usage | Chat文档仅说明SSE以data: [DONE]终止，未给该型号include_usage/stream_options及完整终帧累计usage契约 | 首个非空usage不能当complete；断流/缺帧保持hold |
| 取消/重试/价格有效性 | 未证明取消零费用、重试免费或预览价锁定为供应商实账价 | 每个物理attempt占名额/预算；未知不自动释放/退款 |

来源：[Chat接口](https://docs.siliconflow.cn/docs/api/chat-completions-post)、[思维链输入限制](https://docs.siliconflow.cn/docs/userguide/capabilities/reasoning#311-input-parameters)、[国内新闻](https://www.siliconflow.cn/news)、[国际官方型号页，仅用于ID/缩写边界](https://www.siliconflow.com/models/deepseek-v4-flash-0731)。未登录用户提供的cloud控制台，未调用模型列表、计数、Usage/Cost或任何Key/API。

## 3. CNY现行契约和最小产品取舍

上游现金成本、学生冻结点数率、套餐线下售价为三个独立量。T/W/G、单一有效期、原到期升级差额、7×24h周窗、普通优先与包FIFO保持；1点=1_000_000最小单位仅是精度，不是1点=1元。学生费率不随供应商夜间优惠自动变化。

- 两类模板currency固定CNY；price可空或非负十进制字符串，建议售价最多2位小数。null表示未设置，显式0.00须区分；不经float，拒绝指数/非有限/负数/超精度/非CNY。不为旧USD操作增加重放分支，现行CNY幂等不变。
- 受信管理面现行金额字段改cost_cny/total_cost_cny及元单位，Decimal精确计算；只有精确供应商/型号/计价版本与互斥用量有可信原生CNY价才估算，并标“人民币估算，非供应商账单”。移除美元静态表/fallback/累计/输出别名；无可信价为未知，不把旧数改标或换算。
- 多模型逐调用计价；UsageTracker不能以首模型乘总Token，同名模型不能跨供应商混价。任一调用未知则total未知，不能以已知小计冒充；缓存/推理为子集时不另加，LLMStats与UsageTracker两个观察面不相加。极小非零不显示0元。
- 包括旧research TokenTracker的现有format/save与测试，但不接回主链。Perplexity的usage.cost裸数/缺字段默认0须在现有产品出口修正：仅美元/币种不明/缺可信CNY价则未知；保留原搜索与Token，不扩非LLM点数。Token-only Usage/ledger/前端页脚不加现金栏。
- 复用AdminShell内PlansWorkspace原表单，固定“售价（元）”、无币种选择；未设价明确显示。MyPlanSection五类费率名用现有中文翻译、仍标点/百万Token。套餐router局部detail提供error_code并保留code/message，已知码现有t、未知安全通用中文；不改全局client、新面板、字体或营销页。
- 02如需重置开发隔离临时账，先列准确绝对路径和影响交01核对；不递归删主data/用户目录、会话/知识库或未决证据。开发旧金额无需迁移兼容，不等于允许任意删数据。

## 4. 严格meter与金额/点数计算边界

复用现有provider/factory/OpenAI兼容实际通路及可信BillingIdentity、逐物理attempt预占和receipt恢复；新SF独立分支不可只增加host/放开reasoning拒绝。01/02只读确认当前metrics的output<=max_tokens及首个usage即complete均需针对SF纠正，不能放宽旧meter掩盖问题。

在目标合同证明P总输入、H命中、M=P-H以及D为包含全部计费推理的生成量后，才可使用互斥成本式：

    上游CNY估算 = (M×p_miss + H×p_hit + D×p_output) / 1_000_000
    点数C_units = ceil(sum(N_category×R_category) / 1_000_000)

reasoning为D子集时不再加价；缓存写入若不适用须明确不适用，不能借用其他供应商类别或把未知当0。适用字段缺失/矛盾、流无可信终帧、receipt持久失败均保留原hold待核对，不接客户端手填usage/金额，不出网重放。

费用硬界须先有官方精确I_bound和G_bound（含全部可能计费隐藏生成）、精确计价绑定与其他适用收费/舍入规则。之后才按最高适用CNY费率算每attempt U_cash及总预算；学生U_points独立用冻结点数率计算。**当前两个数值U及真实总预算均不能填写**，不能用缩写猜值、短prompt估计、余额或超时充当证明。未来同样禁止未受控SDK重试/Key轮换/辅助自动请求。

仅报告现金算术fixture：假定P=1000、H=200、M=800、D=300（含推理100），上表高价估算0.005160元、低价0.002580元。本次统一N已替换此前独立手填率示例，点数换算只按第7节/设计9.3的已保存价×N生成冻结R，再以usage结算；不能先将运行时cost_cny舍入或乘当前N改旧期扣点。fixture不证明真实平台、模型上界、价格绑定或生产费率。

## 5. 最小真实校准包草案（未放行）

当前放行请求为0次、批准消费额度为0元；这是授权状态，不是预估成本为0。未来最多4个实际生成请求、并发1的建议如下，只有B证据闭环、02冻结、03独立离线QA后，01才能带数值人民币硬预算提交用户批准。失败/超时/预热均占名额；不额外探活、刷缓存、重试或请求metadata API。

| 场景 | 前置/动作 | 可验收证据与失败退路 |
| --- | --- | --- |
| SF1 非流基线 | 精确绑定、完整硬界和冻结点数率后，测试账号发一个短文本非流请求 | 原始可信usage/ID→互斥计量→receipt→一次结算；缺字段/矛盾即停并保hold |
| SF2 完整流 | 同一合同的一次流请求，检查中间与终帧边界 | 只可信完整终帧结算；缺终帧/断流不自动重发或退款 |
| SF3 缓存预热/包路径 | 另一次明确标记预热的请求，合法测试包补周限制不足 | 仍计请求/实际费用，普通/周/包分摊守恒；不得把预热当免费 |
| SF4 缓存复用 | 同冻结前缀的一次复用，核对双缓存字段 | 命中且用量可信才确认缓存校准；无命中正常结算、记缓存未校准，不追加请求 |

本包只校准计量链，不评价数学教学质量；teacher独立审核、图题/答案冻结与严重泄题判定不得由AI自评代签。真机和学生试用仍未验。取消/真实重试异常先以协议与离线故障用例覆盖，不在4次之外暗增真实请求；自然发生异常即停止并留证。

测试套餐duration_days=1（最小正整数），执行窗口30分钟，单请求60秒/空闲20秒仅为操作停止控制，**均不是提供方计费token硬界**。T/W/G、U_points及H_CNY须在证据齐备后算入审批包，本轮不建模板/账号/包或付款。窗口结束/触发停止即停新调用，保留receipt及pending供核对，不等1天过期，不清账、撤hold、补发或自动退款。

## 6. 六份规划的精确增量与源/测试边界

| 文件 | 本轮修改 |
| --- | --- |
| proposal.md | 新增用户CNY确认来源、三种量独立、国内目标/证据缺口；现行金额链BREAKING，旧USD不兼容/无删除授权，纠正旧任务全未勾的过时描述 |
| design.md | 第8–9节CNY/SF边界及已批准的价格导入、N版本/派生率/绑定和投影；定点/逐调用/未知传播/局部中文与最小源测试表，迁移/Review按最新确认衔接，不改既有ledger/receipt规则 |
| specs/plan-based-model-access/spec.md | 固定CNY售价/权益独立，JSON价/N版本与幂等、服务器派生率/拒手填、学生白名单及国内能力门禁 |
| specs/llm-points-accounting/spec.md | 原生CNY及多模型逐调用语义、未知非0；SF硬界/终帧及精确P×N、逐attempt真实绑定、私有来源/receipt、已保存价源正向CNY诊断/学生成本隔离 |
| specs/plan-access-desktop-ui/spec.md | 原PlansWorkspace元字段、MyPlanSection中文点数率、套餐局部错误反馈/未知状态，整宽导入核对/N独立保存/只读率与三种保存结果分清，无新页面/字体 |
| tasks.md | 保留旧25条原文和原7.1–7.6未勾状态，新增8.1–8.5全部未勾：JSON价/N/API、派生率/绑定/投影、CNY价源接通、桌面核对与独立验收 |

源/测试最小表见design第8–9节。金额链主要llm_stats、runtime/agentic/usage、CLI common、旧research token_tracker及其现有stats/CLI/research测试；补web/tests/math-animator-types.test.ts旧字段fixture。逐调用来源复用BaseAgent/agentic labeled_step/loop及现有Book/visual/math调用点，02先列实际必要文件；缺来源返回未知；本期新增单一用途价格导入/转换模块，不新建通用价格平台。Perplexity归一化是主要修复点；types.to_dict→search返回/JSON导出→builtin ToolResult.metadata只按必要性修改，现有web_search/search_providers测试覆盖出口。plans contracts/store/router、现有plans types/API/UI/翻译与tests及生成契约同步。SF主要metrics及现有metrics/usage_ledger测试，参数确需才改reasoning_params/provider。Token-only页不扩，LaTeX美元符号等不全仓替换。

02 implementation清单/handoff、03 qa-plan/签名、01管理记录、主spec、业务源码和Git本轮均不改。旧02与03 BEFORE准备证据保留，6.2/6.3未签，旧证据不代表新CNY或真实SF通过。

## 7. 已批准：JSON原生CNY价格导入与统一转点

用户已通过01转交的选择明确批准本节进入本阶段；N具体值后台设置，不是待再确认本币方向。已将具体契约正式纳入proposal/design/三个spec/tasks。首版仅JSON/桌面，无CSV、自动同步、支付、利润系统或非LLM计量；官方GET/models无price字段，[公开schema](https://docs.siliconflow.cn/docs/api/models-get)不能当价格API。

| 处理环节 | 本期确切方案 |
| --- | --- |
| 数据/身份 | 同一plans SQLite私有price_versions/conversion_versions，复用catalog/provider_links/LLMConfig，冻结provider连接/profile/catalog model/实际API model与无秘密endpoint proof；不存Key/header/凭据URL、不改目录 |
| JSON/来源 | schema_version=1、CNY、1M_tokens；来源URL/checked_at/effective范围；flat或完整daily_bands及UTC/Asia-Shanghai。首版1MiB/1000模型行，重复键/映射/秘密字段拒绝，缺价/未知阶梯模态留明确immutable draft，不能扁平激活/补0 |
| 价格类别 | input/output/cache_read/cache_write/reasoning逐类priced/included/not_applicable/unknown；只有合同证明包含/不适用才能不独立收费，CoT已含output不再收费，cache_write未定义不猜0 |
| 精度与N | P为ASCII十进制字符串、最多6位小数/18位整数部分，独立于售价2位校验；N为1–18位ASCII正整数字符串、管理面设独立版本。无N可存价格/做可信现金估算，不生成R，不默认0/1或Number |
| 唯一换算 | 全部适用条件完整才取p_max；R=parse_decimal_6(p_max)×int(N)，整数精确乘法，不先舍入到分/rate。R沿现有任意精度整数/接口字符串；实际attempt仅总和一次ceil。全0价允许存来源，但当前收费模型发布/U>0门禁拒绝，不补最低费 |
| 来源冻结 | 新模板/新开通/升级显式当前ready price/N及expected revisions，server生成率，拒raw rates/meter输入和旧N旁路；head变动重预览，不偷偷取latest。已开通期的新attempt只核真实绑定并维持原来源/N/R/T/W/G，不能因新head拒绝；在途/receipt保留，标准加包仍只补G/同到期 |
| 新API | 同一plans router新增GET pricing、POST pricing/preview、pricing/versions、pricing/conversions、pricing/rates-preview，原templates改身份+pricing_ref写入；原operations查结果。管理员限定，价格/N/模板各自原ID与快照，BEGIN IMMEDIATE内_repeat先于新目录/CAS，版本/审计/结果原子 |
| 漂移/隐私 | redacted_model_access与每新attempt共用真实绑定检查，同meter的mini→4o亦拒绝；Key轮换不改价格身份。PublicPlan/PublicModelRate及operation/settlement/RESULT/cost_summary显式白名单，学生仅Token/点数；供应商价格/N只admin/可信本地管理，不能只靠UI隐藏 |
| CNY诊断正向 | 调用时从已保存可信ready价格/实际绑定/有效时点获取cost_quote并冻结；现金price_version与学生原冻结rate来源分开，不回算历史。flat正向与未知都验，分时归属不明cost=null而非实账/0，不能用全未知宣称7.2接入完成 |
| 桌面复用 | /admin/plans“模型与计量”旁导入按钮→同页整宽核对/差异换行→官方Dialog，N独立保存，模板只读派生率另存。保留原草稿/各自unknown查询/冲突/未保存保护，明确价格/N/套餐三种成功，不导入即开通；原三桌面四主题/字体不变 |

精确字段/API、draft/ready及最大价适用条件、当前N/头修订约束、旧无来源开发模板处置、私有来源与学生DTO、最小源/测试见design第9节。正式派给02须01核对本规划并另开扩展路径，本报告不直接指挥实现。

验收基础：先真保存价/N再生成套餐fixture，覆盖JSON/语义/精度、全0/缺N、同ID丢响应/CAS、当前N拒旧N、raw率伪造、同meter改实际API model、学生深层投影、旧hold/receipt不变。示例P=0.123456/0.010001/0.200000、测试N=7、互斥Token=3/1/5，现金0.000001380369元、点数仅一次ceil为10单位，逐类别ceil成11为错；这不是生产N或官方实时价格。03独立API/Chrome与真实模型证据继续分开，不凭规划/算术签QA。

## 8. 交接、未决项与证据分层

01核对本价格导入规划后另开02扩展源码/测试窗口；02已release基础7.1–7.3交接（07未复跑），7.2正向原生价源/admin-only仍待本期8.3，B由01组织补官方精确型号/计价、全计费硬界、缓存CoT和完整终帧证据。02严格meter与实际新manifest冻结后，03独立验证；报告或有限真实样本不能替代这些证明。真实4请求、H_CNY、单attempt硬界/在途总风险、停止条件与核对责任仍待具体审批，不在本轮自行启用。

本轮07检查限于文档一致性、OpenSpec严格校验和上述Decimal算术自检；不运行实现测试，不读Key/余额/配置，不登录控制台、不调用模型/metadata API。旧外币FX研究已停止，未作汇率计算。静态/fixture/mock、真实浏览器、真实API/模型、真机/学生/教师独立审核分别记证，不以计划代验收。

上一轮CNY基础规划检查记录：rtk proxy openspec validate plan-based-model-access-and-quotas --strict通过；七文件UTF-8/尾空白检查通过；Decimal算术高价0.005160元、低价0.002580元、9300最小点数单位断言通过。旧25条已勾任务原文保留，新增7.1–7.6六条全部未勾；这些是规划/算术检查，不是实现或平台测试。

本轮价格导入规划检查：OpenSpec严格validate通过；七文件UTF-8/尾空白检查通过；P×N/一次舍入算术得到9662583分子、10最小单位（逐类11为错），现金0.000001380369元，42位R字符串往返精确。旧25条已勾原文与原7.1–7.6区段逐字核对未变；新增8.1–8.5五条全未勾。未运行实现测试、未改业务源码/QA签名、未真实出网校准。

## 9. 官方 Chat API 复核与 7.4–7.6 规划增量（2026-10-24）

本次使用用户提供的[官方入口](https://api-docs.siliconflow.cn/docs/userguide/introduction)并核对当前[Chat Completions API](https://docs.siliconflow.cn/docs/api/chat-completions-post)，只读网页公开内容；未登录控制台、未读取Key/metadata、未发起HTTP/API/模型请求。

### 已证实的 wire/字段线索

- 请求示例的`model`为`deepseek-ai/DeepSeek-V4-Flash`，因此该字符串可记录为当前官方文档示例的wire ID；它不等于国内0731计价别名或可售版本绑定。
- Chat页明确`max_tokens`不包含chain-of-thought；`reasoning_effort`声明适用于DeepSeek-V4-Flash，取值为`high`或`max`。`thinking_budget`被列为多数reasoning模型的思维链输出上限，文档范围为128–32768；页面没有证明该范围对V4-Flash构成强制停止或完整计费生成硬界。
- 非流响应示例包含`usage`、`completion_tokens_details.reasoning_tokens`、`prompt_tokens_details.cached_tokens`、`prompt_cache_hit_tokens`和`prompt_cache_miss_tokens`，示例数值仍只证明字段/数值形状；不得据此假定0731所有场景的互斥计费语义。
- 流式说明只写SSE以`data: [DONE]`终止；当前页面没有给出该型号`include_usage`/`stream_options`或最终帧必带完整累计usage的保证。首个非空usage仍不是可结算终态。

### 对未勾任务的最小增量

- **7.4（协议证据）**：状态由“无字段线索”收窄为“wire ID、参数枚举/范围和usage字段已见，但证据仍不完整”。继续要求0731的国内计价绑定、V4具体全部输入/缓存/输出/CoT整数硬界、缓存/推理互斥规则和完整流终帧usage合同；在这些条件齐备前不填写`U`、人民币硬预算或ready计价绑定，不放宽meter，不启用模型。
- **7.5（严格meter）**：后续离线fixture应保留`reasoning_effort=high/max`、`thinking_budget`边界128/32768、上述usage子字段及`data: [DONE]`终止形状，验证字段缺失/矛盾、reasoning与completion包含关系、缓存双字段一致、首个usage与终帧区分、重复/跨attempt和unknown保hold；这些fixture只验证适配器形状，不能把`thinking_budget`当V4总帽或替代真实平台证明。仍依赖7.4，不改旧strict meter。
- **7.6（独立验收/校准门禁）**：把本节公开文档证据与真实provider/model证据分栏；07只交规划和来源，02须先提交新增源/调用方/fixture清单及离线结果，01冻结后由03独立验证。7.4/7.5/7.6保持未签，真实校准仍为0请求/0元，不能因文档字段已出现而开放Key、出网或生产启用。

本节是公开文档复核和规划增量，不是V4-Flash的型号/计价合同、可靠usage证明或真实平台校准；不能替代原7.4–7.6任务的技术与独立验收条件。
