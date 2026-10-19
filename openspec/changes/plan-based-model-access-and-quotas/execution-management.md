# 套餐模型权限与点数实施协调

## 当前执行状态（2026-10-15）

- 已批准：完整CNY适配；JSON原生人民币价目导入、版本预览保存、管理员配置正整数N点/元、最高适用价派生下一套餐固定模型率。套餐售价、T/W/G、升级与加包独立，已开通/在途不自动改价；不保留旧USD开发数据兼容，不做FX。
- 当前写窗：04官方同步检查完成并release：实时fetch后的upstream/main与本地main同为v1.6.14，且已是当前feature的祖先，无新提交需合并；234项源码/文档原字节未变。01恢复协调窗口，现按已批准design第9节向02开放价格导入8.1–8.4最小源/测试及自身交接；03只更新验收计划，不开始候选验收；06可恢复原3888文件冻结CNY基线的隔离环境准备。07七份规划已release且无上游路径变化，不重写。
- 当前证据：人民币基础完整变更清单214文件（187 modified+27 new），01逐SHA核对无漂移；1427构建输入对当前源码/独立副本均无漂移。01读取344项Python回归原日志、前端门禁与最终build exit0；712 Vitest/1317 Node等属于开发自测。03原版BEFORE的48组合准备已release，新增同页价格导入BEFORE待环境交接；候选6.2/6.3未验，quality_approved=false，08的Hallmark建议不代视觉签收。
- 暂不启动：03候选正式验收。04本轮fetch/同步授权已执行完并释放，无代码差异因而未造新合并或重复跑构建。官方dev另领先main 63提交，最新e60fb158，当前授权沿既定upstream/main，未擅自切换到开发版。不得将未验收产品改动打包正式提交，不得reset/clean/强推/推送/推进production/部署。硅基V4完整计费硬界/精确绑定/最终usage仍待补，导入价成功不代表模型可售。真实Key/API/模型费用和正式启用仍未授权。
- 最新规划：07价源/N/固定率契约七份文件已释放，01已逐SHA及设计第9节复核并严格校验；39任务中25项旧完成、14项未完成。8.1–8.5尚未实施；6.2/6.3及真实提供方、教学质量未签收。06已捕获3888文件的合并前CNY源码，官方更新后须重新判定基线和构建，旧截图不冒充合并后前图。

## 用户决策与授权

- 2026-10-13：用户明确要求 `执行 apply plan-based-model-access-and-quotas`，批准当前 proposal/design/三个 specs/tasks 的完整实施范围，包括普通优先、多个加油包 FIFO、升级后周上限立即提高且不降低、整数点数及逐 attempt 一次舍入。已确认的期限、升级差额、7 天周窗和加油包规则不再重开。
- 学生只能有一个有效套餐；按套餐选择模型和计额，不退回逐人手工模型授权。升级保留原开始/到期/周锚点、已耗与预占，只补当前冻结总点数差额。加油包独立发放、可突破周限、随原套餐到期失效。
- 允许业务实现、对应测试/契约/i18n、隔离本地运行和离线/模拟/真实桌面浏览器验收。2026-10-15用户另行授权官方fetch/merge及必要普通合并提交；未授权将当前未验收产品改动打包正式提交、真实提供方模型消费、正式模型启用、线上支付、生产部署、推送或推进production。
- 不将旧grant转成购买、不恢复旧Phase3。用户后续明确开发旧USD数据无需迁移兼容；没有据此删除主data、用户目录或未决证据，CNY新操作仍保幂等与账务守恒。
- 2026-10-15新增用户决策：『统统按照人民币来计算，不要计算usd』。套餐售价、成本核算和测试预算统一CNY/元，点数仍非现金钱包；早期汇率折算提议已被后续“原生CNY、开发旧数据无需兼容”的明确决定取代，本期不做FX或旧数字改标。先前未经消费批准的美元校准提案已作废、未执行；当前依旧没有真实消费、正式启用或部署授权。
- 用户随后确认主要上游为国内硅基流动SiliconFlow，入口`https://cloud.siliconflow.cn/me/models`，截图为DeepSeek-V4-Flash的人民币分时价。此目标应直接采用上游原生CNY报价，不能继续以海外模型/美元换算为本期校准核心。截图是约略价，精确model/版本、时区、推理/缓存/流式口径和硬上界仍按公开官方文档核对，当前不登录控制台或读取账号/Key。

## 当前基线与交接入口

- 仓库：`C:/Users/yuqingxiang/Desktop/deeptutor`。
- 实施分支：`feature/plan-based-model-access-and-quotas`，从当前 `develop` 新建。
- 可恢复代码基线：`e2857e486ac1982ccd77537bbe14d7c275607053`。
- 04 创建分支前后核对了两份未跟踪规划目录内 14 个文件的路径与 SHA，内容不变、索引空；01 独立复核分支及 HEAD。没有提交、推送、上游同步或重置。
- 根目录 `PROJECT_CONTEXT.md`、`CURRENT_STATUS.md` 未找到；`openspec/changes/phase3-guided-study/` 是空目录，没有可用的规划/交接/验收。以本 change 六份当前规划文件为依据，不推断旧阶段完成。
- `.codegraph/` 不存在，不创建索引，不以旧 CodeGraph 记录代替当前源码证据。
- 本协调文件由 01 独占写入。02 仅更新自己的实施任务和实施交接；03 仅写独立验收产物。

## 负责人、窗口及回报入口

所有角色 hostId 均为 `local`，回报当前 01：`01a0f3a7-9a45-7140-bd45-577b10021795`。

| 角色 | threadId | 责任与当前窗口 |
| --- | --- | --- |
| 02 开发 | `01a0f3a8-8429-7272-b0de-8c36cde43e32` | CNY基础已release；现独占design第9节价源/N/固定率最小源、测试、契约、locale与本人交接，正式候选尚未冻结 |
| 03 测试与验收 | `01a0f3a9-2922-7683-8bf2-6a2c61f7d2e2` | 原48组合BEFORE已完成；当前仅qa-plan.md及自己产物的39任务新映射准备，未开候选QA/新增采图；不修源码 |
| 04 Git 与版本管理 | `01a0f3aa-2c73-7bd2-b781-d667dcd8ec32` | 实时fetch/官方main祖先核验/234项保全完成并release，无需新合并；未合官方dev，未提交产品或推送 |
| 05 按需专项 Debug | `01a0f3aa-63b2-7761-b710-a216eaa01011` | 硅基V4及原生Qwen3精确硬界公开契约诊断完成并release，缺证据未解除，无真实调用 |
| 06 镜像与运行环境 | `01a0f3aa-c02b-7e63-8ce2-9c38e6e7db2c` | 独占runtime-before-pricing及专属reports，基于已冻结3888源码/成功CNY build准备导入前真实隔离FastAPI；不写主仓/不处理Git/不调用真实模型 |
| 07 产品经理 | `01a0f3ab-0e4d-7151-8ea4-1285d86e2598` | pm-execution/OpenSpec价源/N七份规划已release，01逐SHA和严格校验；当前无写窗 |
| 08 美术ui | `01a0f3ab-2ce5-7be1-a1af-a3609185cd54` | Hallmark价目导入同页整宽流程只读复核完成并release，02复用原体系实现；不代签Chrome |

## 验收证据分层

| 证据 | 当前状态 | 完成条件 |
| --- | --- | --- |
| 规划/实施授权 | 已完成 | 用户明确apply及新增CNY/JSON/N，最新七份规划已审阅校验，39任务以当前tasks及证据逐项核对 |
| 02 开发自测 | 原实现及CNY基础已交付；价目增量未完成 | 344项Python等与成功CNY build原始证据已复核；新增8.1–8.4仍须相应检查，不能沿用旧通过数代签 |
| 03 独立 QA | 未开始 | 固定候选版本，源码冻结，独立核对规格、跨进程账务/故障/API/权限/脱敏 |
| 真实桌面 Chrome | 原48组合BEFORE已完成；新增导入前准备中，AFTER未开始 | 1024×768、1280×720、1440×900，light/dark/glass/snow，同条件前后图、计算字体、键盘/焦点/dialog/aria-live |
| 真实提供方 API/模型与教学质量 | 未授权、未执行 | 后续明确预算/调用数量/硬上限及授权；mock/provider fixture不替代 |
| 真机/学生试用 | 未执行 | 单独记录实际设备及学生反馈，不用桌面浏览器或单元测试代替 |
| Git 发布/服务器上线 | 未授权、未执行 | 验收后明确提交/推送/部署授权及回退准备 |

业务完成须逐项核对当前39个任务和三个spec；不能以账务服务单独通过、全部测试总数或OpenSpec校验替代所有真实调用入口/界面状态的覆盖。下文保留历轮交接原记录，当前窗口以上方状态与最新接续记录为准。

## 已派准备工作与独占路径

- 04 分支准备已完成并释放。02 的最终文件清单已完整回报并经01审阅，现已正式开放02单一业务源码/相关测试/UI/契约/i18n窗口，执行完整批准范围。名单中的现有防线只回归，避免无必要修改。
- 06 正在导出固定基线并准备隔离本机运行；仅可写 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/` 下自己新建的环境与报告，不改源码/测试/依赖/用户运行配置。不得将真实凭据或生产数据复制给截图环境。
- 03 正在准备 28 任务、26 要求、52 场景的独立矩阵及固定基线 BEFORE；仅独占本 change `qa-plan.md` 和上述 artifacts 下 `qa-before/`。准备不等于候选验收，待02释放后另开源码冻结窗口。
- 01 只读复核发现 provider 普通重试、图片降级重试、内层 API Key 轮换、DONE 后标题等都必须在最末出网边界计数，并已同步02/03。预算或权限拒绝不得被通用异常转换成再次调用许可。

## 02 实施窗口

- 允许路径以02本次最终 manifest 为准，由02原样记录至 `implementation-files.md` 并维护实际差异。额外既定契约接线包括 session protocol/WS/turn契约、OAuth可信发起人/期限/一次性、Cron/后台建议、Partner group/backup、最终wire provider与同步LLM搜索/GraphRAG拒绝，以及个人设置保存/真实auth/unknown分支；均经01确认是批准范围所需。未列业务路径须先说明必要性调整窗口。
- 02可写自己的 `implementation-files.md`、`implementation-handoff.md`，以及 `tasks.md` 中1.2至6.1本人任务；不改已批准proposal/design/specs、旧change、主specs、01/03独占文档，也不代勾独立验收或管理收口。
- 临时测试账/认证/运行根与构建输出必须隔离，不写主data或读真实配置发消费；既有依赖可用，不安装/升级依赖或改锁文件。未准许任何正式Git操作或生产动作。
- 受控adapter须形成最终wire级可靠U/usage和逐attempt计量的可计数mock闭环；未知能力在副作用前拒绝，不以全deny宣称全部接线完成。真实计量校准另记未授权，不因fixture通过宣布可售/上线。
- 02可立即开始账务及接线；固定HEAD的前图可由隔离基线导出，与候选修改分离。完成自测或实质阻塞主动回报新01并释放源码窗口，03候选验收期间冻结，03报告释放后才再派修复。

## 环境证据边界

- 06 当前确认 Node/前端依赖与固定基线一致，完整后端尚缺部分依赖，Docker 不可用。允许明确标识的本机 fixture API 仅支撑固定 HEAD 的 BEFORE 页面；其截图不证明真实业务 API/模型闭环。
- 候选最终 API 集成仍需真实本机 FastAPI 和隔离 SYSTEM_ROOT/SQLite。06可在自己的 artifacts 根内另建独立venv，按基线既有依赖声明最小安装实际缺失的服务依赖；不得改产品依赖/锁文件或全局/共享 `.venv-06`、`node_modules`。公开依赖下载不等于真实模型消费授权。
- 03 已确认 Chrome 可用并读取了实际视口/截图控制文档；BEFORE 待06固定基线交接，候选验收尚未开始。
- 06 已交接固定HEAD的本机 BEFORE：`http://127.0.0.1:18482/login`，fixture API `127.0.0.1:18481`，交接在隔离 artifacts 的 `reports/README-baseline.md`。01已实际读取交接；06报告源码hash/静态资源一致、消费拒绝和出站隔离自检通过，这些仍是环境自检，不代替03的Chrome。
- 01复核发现03计划及06初版fixture误以两个有效管理员为前提，已分别要求修正为唯一admin的两会话及第二admin被拒负例。仅重新开放06的baseline fixture/报告修正窗口；03等待一致的单admin基线后采图，初版多admin图不得用于签收。不改02业务窗口或固定HEAD源码。
- 01完成只读逐场景计划对照：28任务/52场景标题和顺序映射完整，并要求03补最终wire完整请求的U验算（历史/工具schema/兼容改写/输出与隐藏推理限制/缓存最高率）。这是验收计划覆盖结果，尚无候选通过结论。
- 06已完成单admin baseline v2修正并再次释放：fixture SHA256 `a2a37ec893c47e93160328cd4c15e3251a1a56a3e87164d89b75a28d0539c662`，URL/固定HEAD/BUILD_ID不变；仅qa-admin-a及qa-student-a可登录，第二admin负例被拒。新进程记录为隔离reports下 `processes-20261013-230742.json`；v1不用作正式前图。
- 03已报告全处单admin修正及最终wire U oracle补齐，并独立完成固定3861源文件/447资源校验；正在准备实际Chrome采图，未签候选。
- 02开始定向账务自测，首轮仍有待修失败，属于开发证据而非独立QA。因Windows默认TEMP访问失败，02明确独占隔离 artifacts 下 `dev-selftest/` 用于分次测试账/认证/缓存/构建；不修系统权限、不碰06/03目录或主data，最终交接列明自有临时路径。
- 02实际定位知识库调用方额外接线：01已只读确认 `web/features/knowledge/api/client.ts` 的创建请求无条件发送rag_provider，hook将provider声明必填。批准增加该文件与 `web/hooks/useKnowledgeBases.ts` 两实际路径，学生省略服务绑定字段但保留上传/命名，admin原行为保留；`api/catalog.ts` 仅重导出不改。必要聚焦transport回归可新增 `web/tests/knowledge-plan-access.test.ts`，不得以此放松后端伪造覆盖拒绝。
- 03真实Chrome发现准备阻塞 `PREP-B02`：baseline fixture遗漏17项GET，工作区/引导404可见且请求日志并发拼行；尚未采正式BEFORE。这属于隔离环境问题，不是候选缺陷或候选验收。01再次仅开放06 fixture/日志锁/报告修正，按实际契约合成只读响应，不加通用成功响应掩盖遗漏，不改固定网页源码。03复测后才采正式前图。
- 03已主动交付并释放本轮准备窗口：完整qa-plan及隔离 `qa-before/中文索引.md`、`preparation-result.json`、`source-loaded-manifest-v2.json`、PREP-B02错误取证。正式BEFORE为0/48，仅有一张错误图，不作签收。06修正并冻结v3后，由01续派03采正式前图；6.2/6.3及quality仍未批准。
- 01实际审阅当前diff后补准必要路径：`runtime/agentic/labeled_step.py`（权限/预算拒绝不fallback）、`services/llm/config.py`（可信profile/model ID）、四个CodeBuddy/Copilot/Codex provider副作用前拒绝、两个PartnerModelPicker/Select调用组件与 `tests/services/llm/test_openai_compat_wire_api.py`。初始未预报路径曾仅暂停其继续写、保留diff；经必要性补审现解除，02须记录准许来源。备选模型None只可关闭backup，不得回全局模型。
- 06已另建独立venv并探测固定HEAD真实FastAPI；一次公开GitHub版本GET 200暴露Windows asyncio IOCP未被旧audit hook覆盖。无模型/真实密钥，不能把旧探测称全无出站。06已在自己的隔离guard中封住异步连接并准备复验，保留原证据；同步fixture/Node/CSP隔离不受此探测影响。候选环境须核对实际Windows异步边界，不能以包存在替代运行证据。
- 02主动申请构造期SDK接线影响的单个既有fixture `tests/services/llm/test_openai_http_client.py`；01实际审阅4行diff后批准，stub请求即AssertionError，未模拟消费成功或放松断言。02报告首批SDK+隔离SQLite的28项mock接线自测通过，尚未完成全套自测或独立QA。
- 02的MCP/OAuth部分回归缺真实MCP SDK，01已交06在独立venv按基线现有声明最小补齐，并要求原始导入错误/版本/执行入口；共享venv不改，不能用fake SDK签收该范围。其它可执行实施继续推进。
- 08已获派Hallmark只读源级增量复核：限定套餐/Usage/授权及实际模型选择组件diff，检查分账、unknown、原到期/差额/末周null、官方组件/主题/字体复用；不写任何源码/文档或运行浏览器/测试。源仍可变，待实现部分不当候选缺陷，渲染仍由03实际验收。
- 06已完成PREP-B02的v3契约/日志锁修复并释放baseline窗口：fixture SHA `7af90f9b105eb516ef0fd3b12b238d6aab042c1ad58d5ee0af5c03552345e5c9`，原缺失16 GET与task-board SSE按固定源空数据契约补齐；未知GET仍404，消费仍拒绝。源码/BUILD_ID/URL不变。01已正式续开03原路径BEFORE窗口，先真实Chrome复验hydration再采48正式前图，候选源码仍02独占。
- 01按实际调用方补准Partner group REST/WS operation接线：`api/routers/partner_groups.py`、`web/lib/partner-groups-api.ts`、`web/components/partners/group/useGroupSession.ts`和已存在 `tests/api/test_partner_groups_router.py`。同ID重传只查询原执行，明确新动作新execution；不信客户端付款主体，不改变白板/导出/学习资源。两类补充locale `de/app.json`、`pl/app.json`仅准确对齐新增key，满足现有四语言严格校验。
- `partners/new/page.tsx`已在初始清单，无需重新授权；必要创建组件回归可新增 `web/tests/partners-plan-selection.spec.tsx`。学生无/非法主备选不能启动，backup None只关闭备选，保留草稿。
- Azure deployment名称不能证明实际绑定模型及硬上界。按已批准的未知能力拒绝原则，目前学生 `azure_openai_text_v1`不公布、不准入且出网0；保留管理员维护/独立审计及SDK接线。mock只证明接线，不证明可售计量。后续真实metadata/校准未授权，本期不新增attestation框架，须在breaking/支持与阻断列表如实交接。
- 06已完成独立真实MCP 1.30.0安装与导入、pip check、固定HEAD FastAPI/lifespan/health和sync/async/IOCP拒绝自检，并交02解释器 `runtime-baseline/venv-server/Scripts/python.exe`；环境准备窗口释放。01已实际读取 `reports/README-server-env.md`，报告明确候选尚未验及仍缺的非启动依赖。02在新独立环境复跑原受阻范围，不以环境报告代签业务。
- 03 v3真实Chrome hydration复测已不再出现原工作区/会话404，开始按实际主题/授权/Usage/模型菜单/配置状态准备前图；正式候选验收仍未开始。
- 03实际应用官方主题发现PREP-B03：固定网页保存完整UI偏好，v3只接受theme/language而403，不能将选中但未生效的主题当正式前图。06已在原隔离fixture窗口补v4的精确draft/apply/放弃契约，仅接受三代码偏好的冻结原值与未变业务配置，不改固定源码；正式48前图仍待兼容冻结，不以HTTP资源通过替代真实主题。
- 06按02实际缺失补独立venv的tzdata 2026.5，UTC/Tokyo/NewYork与pip check自检通过；02仍需复跑原业务测试。Windows POSIX owner-only断言与流取消结算通知的剩余失败须保留原始结果及固定HEAD等价对照，不跳过后宣称6.1完成。
- 08已完成Hallmark当前源码复核并释放只读窗口。01审核五项实际状态缺陷后交02常规修正：unknown确认框恢复动作被遮罩阻断、held误报实际耗尽、升级缺原冻结总T、GrantEditor摘要混用历史模型grant、认证查询失败永远checking。它们是源级证据，不代替冻结后的浏览器/账务验收；原规划不重开。
- 01已实际读取Partner群真实UI调用方并补准 `web/components/partners/group/PartnerGroupChat.tsx` 和必要新 `web/tests/partner-group-operation.spec.tsx`，完整接上已批准稳定operation传输的unknown提示/原ID查询/准入及四收费动作回归。不存在的GroupChatPane不纳入清单，白板/导出/布局不扩大。
- 01已实际读取并补准后台建议手动操作的三个既有调用方 `deeptutor/api/routers/dashboard.py`、`web/components/chat/home/StarterSuggestions.tsx`、`web/tests/starter-suggestions.spec.tsx`。手动换一组/明确重试采用新稳定ID，断流查原ID而不重POST；自动同材料失败/未知仍不能盲重发。原suggestions服务/测试与四契约窗口保留，不增加推荐功能或新布局。
- 01读取后补准 `deeptutor/capabilities/setup/access.py` 的共享管理员判断，优先可信billing身份，防止学生绑定Partner借管理员资源身份获得全局设置能力；保留Partner配置拒绝及个人偏好边界，复用已有setup负例。另已逐个审阅并补准02明确列出的13个既有web回归测试的局部认证/合法模型fixture，路径原样纳入02 manifest；测试内宽权限stub只支撑原组件行为，不作为新增权限证据，不用全局mock或skip替代学生/unknown负例。
- 06已冻结并释放baseline v4：fixture SHA `df63848379ba732575481427c27edf809f9c838b6fc6648c2f6662332a6c1d33`，Web PID49480/API31940，固定HEAD/3861源/BUILD_ID/447资源及URL不变。精确完整UI应用/空draft兼容和拒绝负例自检完成，01已读取实际README和ready报告，03使用新合成会话独立复验后采图；HTTP与环境13项检查仍不能代替正式浏览器签收。
- 01另开06候选环境准备窗口，仅在隔离 `runtime-candidate/` 与 `reports/candidate-preparation/` 列清单并准备复用wrapper/冻结导出/合成seed方案，当前不构建或启动可变候选。02释放后须由01明确冻结，捕获HEAD加未提交tracked/批准new源码哈希，真实FastAPI与独立SYSTEM_ROOT/SQLite，不以archive HEAD或BEFORE fixture漏掉本轮实现。
- 02故障核对发现worker_lost时原会话已终结但账attempt仍显示running。01读取实际恢复入口后补准 `deeptutor/runtime/coordination/recovery.py` 与必要既有 `tests/runtime/coordination/test_journal_recovery.py`：仅无活跃lease且terminal/fence CAS成功，将server-owned原operation的未结可能已发attempt标pending并保留hold，不退点/重发/挪其他活跃worker。既有app恢复测试继续回归，非流SDK正文已返但结账失败须保留partial且如实显示失败/held。
- 01读取后补准单个既有 `web/tests/consultation-sidebar.spec.tsx` 的partial-original群API mock与明确actor/plan fixture；保留approve/reject、native replay、草稿heartbeat原断言并新增收费operation稳定ID断言。既有secret_files仅POSIX chmod“when OS supports”，Windows stat0666不等同实际DACL；不改全局helper，不伪造0600通过，实际候选私有根ACL/同库共享由独立验收另核。
- 01已读取并补准 `tests/services/mcp/test_call_failures.py` 与 `test_progress_reporting.py` 两份既有回归fixture明确local-admin/可信user_context，原失败和progress断言保留；它们不作为学生/unknown权限证明。strict i18n audit额外门禁报告的未改KbIndexingRun两处旧字面量保留，须记录固定HEAD对照，不扩大无关汉化或声称strict全绿。
- 02收尾发现Partner直聊真实socket收费入口漏operation_id。01实际读取后补准 `web/components/partners/PartnerChat.tsx` 最小接上既定helper和原ID恢复；以账号/Partner/会话限定本地原ID，unknown仅查原执行/结算、禁新收费，明确新动作新ID，保留草稿/partial/原渲染/heartbeat/停止。已准既有测试继续，新增改动后必须复跑，不使用改前自测数代签。
- 01读取后补准单个旧 `web/tests/partner-chat-continuity.spec.tsx` 的可信actor/current plan fixture，不削原连续性与草稿负例。03固定HEAD预检发现模型菜单Esc不关闭；这不是候选回归，但本期套餐模型菜单必须完成已批准键盘/Esc要求。01读取当前ModelSelector后要求02在已准该组件内最小补Esc关闭/归焦点，保持视觉与选择、不扩全局UI体系，03冻结后真实核验。
- 只读增量复核发现P1接线错位，01通过当前源码及diff确认：pipeline的billing更新块误入kb_files分支，造成无cron_owner时KeyError，而真实Partner cron未获人类user_id/is_admin。已交02在原批准pipeline/cron窗口将该块移至两类cron owner构造之后，始终取可信billing，恢复kb_files只注入language，并做拒绝匿名/不借admin owner权限的聚焦回归。这是可变源发现，不代03；已看到建议和memory恢复幂等防线的静态证据也不代真实调用验收。

## 必须告知的兼容影响与上线条件

### 2026-10-14 接续状态

- 已核实02、03、06的上一轮均为`interrupted`，未收到完成交接或窗口释放；中断不作为任务完成或源码冻结依据。01已续派原范围、要求先检查仍在运行的进程，保留现有成果并避免重复执行。02仍是唯一业务源码/测试写者，03仅续采固定HEAD的v4正式前图，06仅完成候选环境脚本准备，尚未允许复制、构建或运行可变候选。
- 02最新隔离回归报告275项通过，但cron身份注入和后续收尾改动仍须复跑受影响检查；该数字是开发自测，不是最终冻结版本或独立QA。03已采奶油主题的三个管理员视口，全部48前图尚未正式交接，1024原版授权栏截断如实记录为基线限制。
- 07另获本change新报告`real-provider-calibration-proposal.md`的独占窗口，按实际严格adapter和公开官方费率形成请求数/费用硬边界及中止规则。只读源及公共文档，不调用真实提供方、不修改已批准规划；候选尚未冻结，报告须待最终版本复核。报告不构成真实消费、可售、正式启用或部署批准。
- 01实际读取`tests/api/test_partners_router.py`的WebSocket接线回归及当前Partner wire diff，补准该既有测试模块最小对齐稳定operation字段/结构化错误码与可信actor fixture；不删原状态顺序、会话连续性或越权负例。02新报worker_lost真实隔离SQLite与MemoryCoordinator的12项自测通过，扩大347项通过/2项失败正分别修fixture和核对旧基线，尚无最终release或独立QA结论。

### 2026-10-15 恢复核实

- 用户要求继续同一apply目标。01重新查询权威线程状态，02/03/06/07上一轮均interrupted且当前notLoaded，没有收到完成或release；当前分支/HEAD仍与原基线相符，实施交接与真实校准提案尚不存在。已逐一续派原窗口，要求先确认实际live进程/已有产物再接续，不能凭旧PID、意图或旧测试数宣布完成。
- 本机18481—18484监听查询未见Listen记录。06获准先核实固定baseline v4源/构建/fixture和实际进程；仅当已终止时按原文件、物理依赖和出站guard恢复同一隔离服务，报告新PID/health/hash后03再续采。不能误杀复用PID、改固定源码、重建可变候选或触碰主data。03可先整理已存在照片；已采管理员四主题12张，全部48张尚未交接。
- 候选准备目录目前仅见capture_source.py/offline_provider.py/serve_candidate.py，未有完整准备报告；这不是候选环境就绪。02源码窗口仍开放，06只能完成脚本自身准备/selfcheck，候选复制/构建/真实业务API/独立QA均须等待明确冻结。
- 06已从原冻结文件恢复baseline v4，01已读取实际恢复报告：Web18482/PID35648，API18481/PID26080及launcher54916，仅loopback，health/login200；3861源、BUILD_ID及fixture摘要不变，无候选或真实消费。已交03独立核对后续采。
- 01只读审查并确认新增未决恢复缺口：旧unknown操作同ID重送遇401/403/429或本地存储失败时，PlansWorkspace会清原ID并误报未生效，可能导致同一线下加包另建ID重复发放。已在原批准三文件内交02最小保留原ID/快照/禁新操作并补回归；03仅补未来oracle，冻结后独立核验，不记为已修或已通过。
- 用户另提供五点静态审查报告。01已开05具体身份并发与sandbox学生可达链的只读诊断窗口，不修身份数据库/容器、不运行漏洞或并发测试；另只读复核既有非LLM限制及账号删除范围，区分已确认单运营者产品边界与新阶段范围。报告不得直接成为扩写业务或生产安全认证的依据。
- 02实际遇既有QR回归缺qrcode。01核实pyproject默认约束`qrcode>=7.4.0,<9.0.0`后，只准06在既有独立venv补此必需单包并记录原错/版本diff/pip check/纯内存生成；不改源码依赖声明、共享环境或顺带安装无关包。由02复跑真实回归，不以依赖安装替代业务验收。
- 02和01按原spec3.4确认可信usage的跨重启恢复仍缺入口：现有settle可结算pending，但SDK当场usage在结算失败后无可恢复receipt。01已批准02在原store/metrics/plans router及对应测试/契约内，最小新增服务端不可变receipt和管理员原operation/reconcile：严格最终usage先独立事务留证，重启后只从原receipt幂等恢复结算，不接金额/usage/evidence输入、不出网；缺证据仍pending，0usage释放原hold或到期归失效，审计保留actor/proof/结果。无新增运维UI或消费授权，03未来独立故障/权限/重复/跨周到期验收，不提前勾完成。
- 05静态专项已完成释放。01实际核对identity与现有角色测试后，仅补准02的`multi_user/identity.py`中set_role管理员资格检查及`tests/multi_user/test_admin_role_contract.py`：完整bootstrap admin必须计入第二admin拒绝，不把env overlay/hash写回JSON，不重构身份存储。该分支影响本期已有唯一admin验收门禁；03只补未来bootstrap场景，冻结后真实API验，不以源码报告代通过。
- 06候选准备已正式完成并释放：11项脚本/文档及3报告齐全，manifest SHA`85141788230b7526a0db7d8476f689fe9a19f1c557fda11a6e684ec13508699e`，脚本自检/四次进程内SDK mock通过；01已读取README/preparation。候选source/runtime/账号/账库仍未创建，不能把环境准备当真实候选运行或独立QA。
- 02误将receipt实现方案确认理解为规划写窗，已停止并报告原件、精确diff及逆向重建文本（非原始备份）至`dev-selftest/d-3f667a20/`。01实际核对三份diff，重建文本转LF后的SHA与原冻结`866c53d.../efb7aa23.../c054b2a6...`一致，确认仅proposal一条、design两段及accounting一个场景，外加tasks3.4澄清。现补审通过这些具体文本，不改金额/期限/升级/授权、不弱化验收；当前字节保留，02规划写窗再次关闭，07仅只读确认。03须据实际新scenario更新未来覆盖映射，保留原52场景历史，不提前签收。
- 当前该三份新规划SHA分别为proposal`4c30e6ba60f0990783c7eeb1ac6d4feb01d42f649425e8971be5cf171e4523c9`、design`604d254e657d9ec009a5112da12e81d8a02767616a8d4da26ecbd58ec602119c`、accounting spec`81da6f87534cbb17442bacb404457ee7b0baf556dffc1d5985a04db1f090588a`；access/desktop spec仍为原SHA。最终源码冻结仍另行产生，不把此规划补审当02release。
- 07已交付并释放`real-provider-calibration-proposal.md`，SHA`91abefa26f0b6690210b301b423fd8c092a9e1e0a3902206f06e992c33881645`。01审阅后指出1小时不符合StrictInt天数契约，报告现改最短1天测试套餐、真实运行仍30分钟。提案优先mini最多8次/USD0.16，全部候选最多20次/USD6标准token服务费，完整context U累计且失败不退名额；尚无真实消费、账号创建、正式启用或部署批准，待最终冻结重新核对wire/入口/hash。07只读确认receipt澄清不改产品语义。
- 04已另获Git只读预核与`git-review.md`唯一记录窗口：核对当前可变tree/manifest/依赖和运行产物边界，保留旧change与被拒绝清理的自产目录；不改index/refs或任何源码，不stage/commit/push/fetch/merge。该预核不是冻结签名，最终QA后还须核对实际候选。
- 用户统一人民币决定已交07在原校准报告窗口重算所有对用户价格/U/预算与测试点数，并查可验证汇率；不增加请求数、不把参考折算冒充实际结算保证。02先只读列本期套餐售价及原Usage/聊天诊断成本的实际入口与最小必要路径，01审阅后明确CNY业务窗口，当前不全库替换、设定任意汇率或改冻结历史金额。原实施/自测继续，尚不freeze。
- 02已正式交付并释放原实现窗口，当前OpenSpec为25/28、最后源码/测试/契约202文件和完整SHA清单在`dev-selftest/f-41b0302f/`，独立build成功；03/01任务仍未勾。这是统一人民币及国内上游澄清前的候选，不能据25/28宣称已满足实际平台目标或直接进入最终验收。07/02当前仅报告/只读清单窗口，业务源码已关闭；06保持准备脚本不capture/build/start，03只交既定BEFORE基线。
- 01已用agent-reach读取用户URL，仅得到统一登录页，未登录或访问个人配置；另读取官方公开价格、公告和Chat API。官方公告确认北京时间02:00—08:00与其他时段两档原生CNY价；API文档明确max_tokens不包含思维链，不能直接套用旧OpenAI文本adapter的输出预算。正在形成具体OpenSpec适配增量供用户确认后再改规划/派02实施，原账务/幂等/恢复成果保留。

### 用户提供审查报告的复核边界

- 身份JSON确有多进程读改写覆盖风险，原子replace不能保护整个事务；load_users的旧格式迁移/规范化还可能在读取路径回写。实际部署worker/其他写者/共享文件系统未验，不能据此宣称现网已丢账号或已有双admin。限制为单身份写者或改成跨进程事务需单独完整范围；PocketBase单用户集成不自动解决此事。
- 默认Compose的sidecar共享`/workspace`只读及`outputs`可写，实际owner内容位于共享outputs子树；runner只检查起始cwd，mounts是描述而无每执行OS隔离。学生exec可达且同UID文件权限允许时存在条件性跨用户文件隔离缺口。应用HTTP有owner校验、runner没有挂整个system/users，不能夸大为平台密钥已泄漏。未运行真实双用户exec、容器或网络测试；多用户开放exec之前须另做真实隔离专项或明确拒绝策略，当前不擅改grant/容器或声称修复。
- 账本方向与事务/幂等实现已有证据，独立冻结QA尚未完成；开发自测、队列mock、跨进程账、真实业务API与真实提供方仍分列。可信receipt恢复正在补齐；无证据保持pending不能改成超时自动退点。查询、证据核对和人工处理时限须明确，不能将永久无证据状态当已结清。
- 一个管理员直接服务学生是已确认产品边界，机构、多租户和在线支付不是本期漏实现；本期也明确纯非LLM继续权限控制，其统一计量以后定义。现有单文档200MiB、附件限制、索引writer锁/部分并发及超时已存在，但不是每用户累计存储/跨KB任务预算；后者和数据保留政策是后续发布范围。
- 删除账号现只移除身份记录、尽力撤销guardian关系并删除头像，不等于清除用户目录、向量/外部服务、secrets/grants、备份、审计或套餐账。删除helper也用于创建失败回滚，不可直接扩成递归清理。应先定义账号移除/数据保留/彻底删除语义及账务留存，当前没有删除任何真实用户数据。
- 本期仍以基线HEAD加完整未提交变更hash冻结候选，不因报告说“明确提交版本”就擅自正式提交或推送。身份并发/真实执行隔离、实际部署、完整密钥链、许可证及升级回滚均不凭本轮静态诊断获得生产签收。

- 已注册学生的旧模型 grant、个人 OAuth 或自定义模型不自动成为已购套餐；未开通有效套餐将不能发出新的收费 LLM 请求。已有对话、草稿、知识库和历史设置保留，管理员仍需按标准模板后台开通。
- 学生的模型/服务配置读取、修改、测试、连接、OAuth及对话setup凭据入口收归管理员；学生仍可按有效套餐选择模型，个人语言/主题与授权学习资源保留。
- timeout、usage缺失、可能已发送的crash保留预占并显示核对中，不自动退点或重发。可能已发请求按原期/周/费率/分摊结算；升级、重置及续期不清除旧待核对账。
- 无法证明消耗上界或可靠usage的模型/网关/隐藏推理/图片路径，以及无法受控计量的外CLI/远程智能体，必须在副作用前拒绝。离线接线通过不等于真实提供方计量已校准。
- 新账库必须由所有收费worker共享可事务访问的受保护SYSTEM_ROOT。当前方案不承诺任意多主机共享SQLite；生产若不满足此条件，须停止收费准入而不是各worker独立预算。
- 当前固定文本adapter按模型完整输入硬上限及最终输出cap保守预占U，并非短请求的精确输入成本；余额足以付实际短答仍可能不够预占。套餐配置与上线校准必须考虑此门槛，拒绝时保留草稿并如实提示，不能宣称余额大于零必可发送。01只读源级复核已看到逐Key/attempt、ownhold、超U停用与原期结算防线，尚未代替独立QA或真实provider校准。
- 回滚不得用旧版绕过套餐门禁，也不得覆盖/清空已消费或pending；应先停止收费执行，再核对在途及未结算操作，保留全部账与审计。

## 真实提供方校准候选方案（尚未授权）

候选完成后只对拟售且严格adapter闭环的精确provider/模型/参数组合提案。先列每组合的非缓存文本、流式最终usage、适用缓存/隐藏推理和受控重试场景；只对真实支持项安排请求，不为不可计量路径消耗测试预算。每场景最多一次明确执行，重试、Key轮换和DONE后辅助均单独计入最大请求数，不让SDK自动重试。

提案必须填入精确请求数量、最大输入/输出/隐藏推理及U、各provider实际费率、总费用硬上限、测试账号有效套餐/周额度/包上限和中止规则；无法给出费用或调用数硬上限时不发送。费用/请求数由实际模型列表形成后供用户确认，本协调稿不设置生产套餐T/W/G或批准任何消费。

01已只读核对公开官方文档：当前代码限定两个OpenAI精确snapshot，对应官方[GPT-4o](https://developers.openai.com/api/docs/models/gpt-4o)和[GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini)声明128000上下文/16384输出；Claude [context窗口说明](https://platform.claude.com/docs/en/build-with-claude/context-windows)列Sonnet4.5为200k，[弃用表](https://platform.claude.com/docs/en/about-claude/model-deprecations)列 `claude-sonnet-4-5-20250929` 已于2026-09-30弃用、2026-11-30退出。文档支持声明边界，不证明本账号可用或真实usage闭环；不自动替换/启用新模型，正式售卖校准须另核模型寿命和精确参数。没有真实模型请求或费用消费。

### 2026-10-15 人民币与硅基流动增量

- 用户确认上游为硅基流动，控制台入口为 `https://cloud.siliconflow.cn/me/models`。此前汇率折算、海外三模型校准金额均被本次原生人民币方向取代，未执行；不再把USD或任意汇率当新计费基础。供应商成本、冻结套餐点数率、人民币线下售价分别表达，未授权将1点定义为1元或把夜间供应商优惠自动变成学生点数规则。
- 公开官方公告给出DeepSeek-V4-Flash北京时间02:00—08:00缓存命中/非缓存输入/输出为0.15/1.50/4.50元每百万token，其他时段0.30/3.00/9.00；请求跨计价边界的归属尚未确认，不能自行按开始或结束时刻下结论。控制台需登录，01/07未登录或读取个人配置。
- 01与独立只读协议审查确认：Chat文档的max_tokens排除思考；Reasoning指南只有Qwen3原生thinking_budget能强制停止，不能证明V4的thinking_budget、enable_thinking=false或宣传1M/384K是精确全输出硬界。示例reasoning属于completion子集，缓存别名不得重复计额；公开流式文档未提供include_usage及最终完整usage保证。实际发送前须形成该型号独立计量契约，不能仅放宽旧OpenAI主机/模型白名单，不能以永久全拒绝宣称国内模型已支持。
- 02本轮只读清单已完成并release，01实际复核store幂等先于新模板校验、metrics旧白名单/非零reasoning拒绝/首个usage结算等源码；202文件与最终开发manifest逐SHA核对无漂移。新CNY模板校验不得破坏历史同ID原body重放，历史USD数字不得直接改标CNY，既有T/W/G/已耗/held/pending不改写。局部中文错误码与费率类别接线列入待审最小增量；Web Usage现无金额，不能凭名称扩大重做页面。
- 03已完成并release原版BEFORE准备：48主组合、6替代帧、2参考组；01读取preparation-result-v4.json及validation-v4.json核对边界。它们是固定HEAD原版和fixture的浏览器证据，不是候选真实认证/账务或国内模型验收。6.2/6.3仍未勾，quality_approved=false，新增CNY/SiliconFlow规格尚未计入原53场景。
- 07当前仅可写real-provider-calibration-proposal.md并消息提出既有六规划文件精确修订；规划写窗和02源码写窗继续关闭。06候选不capture/build/start，03候选不验，04不操作Git。待具体增量方案经用户确认，07单写规划并校验后再由01限定02实施窗口；真实模型、消费预算、正式启用、提交/推送/部署仍未授权。
- 用户随后明确确认“现有数据可以不用管他，因为还在开发中，直接完全适配人民币”。该决定取代上述旧USD兼容要求：新货币契约、售价输入、成本字段/计算/展示完整使用CNY，不为旧模板/原USD操作体/美元诊断增加兼容或迁移，不设FX。此为开发数据兼容边界，不是删除主data/用户目录授权；T/W/G仍是套餐点数。01已据此开放07本change既有六规划artifact的必要修订单写窗，完成严格校验/release后再审明02源/测试/契约窗口；本币方向无需重复请求许可。独立只读货币出口审查与02调用方补充并行，国内型号真实计量证据缺口继续单列，不能拖停可执行CNY适配或伪称已经支持。
- 用户进一步提出“模型平台的定价导入，然后统一经过人民币和额度的转换”，当前为新增产品方案讨论。01建议集中原生CNY价格版本→统一换点规则版本→生成并冻结套餐模型点数率，避免逐套餐手填供应商费率；导入/上游调价不自动改变既有套餐或在途attempt。07仅在当前报告拟出最小增量与取舍，现阶段不把未确认导入功能写成已批准实施任务；不设生产换算比例、零售利润或自动支付。只读核实现有fetch-models仅同步模型ID/名称，尚无可信价格导入事实；官方价格接口可用性待公开文档核对，没有Key或真实API请求。新增方案经用户确认后才开放对应02窗口，CNY已授权决定保持有效。
- 07已完成并release七文档。01独立核对全部SHA与交接一致、实际阅读新增规则与报告、严格OpenSpec校验通过；当前34任务中25旧开发任务完成、9项待完成，新7.1–7.6均未勾。报告第7节给出待确认价格导入方案：首版JSON、原生CNY/百万Token、版本化正整数N点/元、最高适用价生成下一模板冻结率，不预设N，缺价或无法表达的条件保留待核对。官方GET/models公开schema没有价格字段，暂不承诺自动同步。
- 01已正式重开02人民币基础实现单写窗，仅7.1–7.3、其实际调用方/相关测试/标准契约生成及自身implementation清单/handoff；派工逐项列明候选文件、条件性接线和验收，02只可勾7.1–7.3。proposal/design/specs与07报告恢复冻结；03候选不验、06候选不capture/build/start、04无Git动作。价格导入/N换点尚未获具体阶段批准，不在02此窗；SF严格meter7.4/7.5缺证据保持未完成，真实消费仍无授权。
- 08已用Hallmark完成并release价格导入只读建议：沿现有/admin/plans“模型与计量”旁增入口，整宽工作区核对长价目，官方Dialog仅用于最终确认；分清保存价格版本与保存套餐版本两个结果。需要人民币/点数/套餐零售价分别标单位，保留原草稿、未知同ID查询、冲突重做预览及四主题三桌面约束。该建议是源级方案，无浏览器/视觉/QA签收，不新增导航、字体或移动端。
- 用户已明确选择“按此方案纳入本阶段”，批准首版JSON导入原生CNY价、差异核对后保存版本、管理员配置正整数N点/元、按最高适用价生成下一套餐固定费率；N具体值由后台明确设置，原售价/T/W/G/包/已开通/在途保持，桌面且不承诺自动同步。新增导入范围已获批准，不再重复问方向或生产N；具体数据契约由07补进既有planning，01审阅后扩展02文件窗，不授权真实消费。
- 为保证同文件单写，02已明确释放整个tasks.md（未改，SHA仍13d16ca9e39d083944619b39d1a9e0e7bb7874fafc0f0c302592935fa5ec2b94），01随后将其连同其余六文档独占交07写统一价源规划；02仅继续CNY基础源码/自身交接，不再勾tasks，完成事实先记handoff。新导入/N/价格表/派生费率业务实现尚未开窗。02已在隔离dev-selftest/cny-6d48a12c封存本轮291文件before副本与SHA，可供后续取证；这不是候选浏览器基线或QA。
- 02已正式完成人民币基础并release源/测试/自身交接。01读取summary、交接新增段、344项pytest原日志/前端gates/build-r2.exit，独立核214业务文件SHA与1427输入对repo/构建副本均无漂移。当前完整开发manifest为dev-selftest/cny-6d48a12c/source-manifest.json（SHA09f998d169891eb765f895e51b5073d83cd1a026d6dac2a78b8cead6c3cca2fd），最终前端BUILD_ID sy6Jm7MQwA-aVrI1-LEo4；未签独立QA或真实平台成本。
- 01已在外部reports/before-pricing-preparation/freeze-input.json单写冻结授权：release_id=cny-before-pricing-20261015-214，3861 tracked+27批准new共3888文件，source_manifest_sha256=90f156271ff40c3f02197574beed9e82c2ee1352ff59e5cf03688f272ceec29d，输入SHA3e9ff0b7350a89cb3907711bffa0d62ee7428f4b5f01beb7eaa2f8188370fde4。06获准先capture并主动报副本一致，再复用02最终standalone必要产物/真实独立FastAPI与CNY账库，准备同/admin/plans的价格导入前照片入口。02新业务窗在捕获及07规划完成前保持关闭；07未跟踪规划不进本次源码清单。
- 05已完成限两个Qwen3型号、六主要官方URL的只读补证诊断并release：Qwen3原生thinking_budget强制路线与V4不同，但仍缺具体托管Icap/当前适用性与完整终帧，不能直接启用或借此替代V4原目标。没有Key/API/模型调用、源码或Git动作；技术缺口继续准确分列，不推断整个国内平台永久不可支持。待所有可执行离线工作完成后，官方精确计量证据及真实校准授权仍是独立待办。


## 官方更新整合窗口（2026-10-15）

- 用户原话：『然后官方进行了代码更新记得拉取新的代码合并到当前的二开里』。由04执行官方Git同步，不派06。授权沿upstream→main→独立sync分支→当前feature产品整合，先实查远端/分支/共同历史，不凭旧工作树名称认定最新版本。
- 窗口转交前：02/07/03/05/08均已释放；01写完本记录后停止仓库写入，04结束并明确释放后才恢复。06暂停合并前基线的服务启动/采图，只在自己隔离产物内保留恢复证据。
- 必须完整保留当前187项tracked修改、27项新增业务文件，以及两个未跟踪OpenSpec变更目录全部文档；源快照不包含未跟踪规划，不可代替文档备份。实际数量以04执行前重新核对为准，安全备份放既有artifacts下专属新目录，不再向桌面散放文件。禁止删除被自动审核阻止清理的ignored证据。
- 04产物：执行前后HEAD/refs/状态与文件SHA、官方旧新提交和变更范围、冲突与语义处理、依赖/配置/数据迁移检查、适用回归原始结果、当前产品保留证明及恢复入口。冲突不能整文件选ours/theirs或覆盖二开；需产品决策/业务修复时先报告具体路径和问题，由01限定新写窗。
- 接续：官方整合释放后重新冻结导入前基线，必要时由07仅适配上游引起的规划路径变化，然后继续已批准8.1–8.5，不重问CNY/JSON/N范围。全程不推送、不部署、不调用真实模型。


## 官方同步结果与价目实施接续（2026-10-15）

- 04已主动完成并释放：git fetch upstream --prune --tags exit0、在线ls-remote确认官方main=6cf793bd868ba5ecbe64722936d4be8fab5a01df（v1.6.14）；main与upstream/main相同，HEAD...upstream/main为12/0，官方main已是feature e2857e48祖先。本轮没有待合并main提交，无stash/换分支/新sync/新commit/产品引用变动；官方dev的63项开发提交未纳入此次main同步。
- 01已实际读取整合报告和verification-after.json，独立检查upstream URL、四个分支SHA、祖先返回0，重哈希234项（187 tracked修改+27业务新增+20文档）全部一致，zip SHA也一致。恢复入口：C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/git-upstream-20261015-2aba0cdf/。diff-check由04执行exit0；本轮没有代码差异，未重复回归。
- 01独立只读核验3888文件冻结副本：路径集合/文件SHA/输入与规范清单SHA全部一致；其HEAD仅为记录值，Git血缘以上述实际仓库为准。因本轮源码零变化，既有CNY冻结源码与02最终build可继续作为新增价格导入的BEFORE，不必重复捕获。06恢复隔离准备时必须先核实此前在途进程和端口，不沿旧PID盲停；仍不碰主data/真实配置或模型。
- 02现仅按design第9节白名单独占价库/现有plans router与store/真实SDK绑定及成本观察出口/原plans桌面组件/必要locale和生成契约/对应测试，具体路径随01派工原文；catalog、provider_links只读，不改provider/factory、strict meter、Key或points数学。额外必需调用方须先报01。tasks仅7.1–7.3、8.1–8.4本人实现项可据证据更新；8.5只记开发部分，不代勾03独立部分，6.2/6.3/7.4–7.6保持未签。
- 03只独占qa-plan.md及专属隔离准备产物，依据最新39任务和实际spec补验收映射；候选仍02可写，禁止现在验收或修改业务。收到06真实隔离环境交接并由01续派后才能采新增同页BEFORE；最终候选QA仍等02正式释放、01冻结。


- 价目窗口补准（2026-10-15）：02报告 tests/runtime/coordination/test_journal_recovery.py 的raw-rate模板fixture。01实际读取108–115行确认函数名为recovery_ledger，现仅补准该文件初始化先真实保存price/N并预览派生模板来源；worker_lost、原hold/week/rates/receipt及重放/SQLite故障断言全部保留，不跳过、不造测试旁路，不扩recovery业务源码。
- 01独立重数当前三spec为36要求/78场景，SHA仍与07释放值一致；tasks39/旧25[x]。03正在据此重建准备映射，数量核对不代表候选通过。

- 同文件补准澄清：01实际读取test_journal_recovery.py的_expired_accounted_turn，150/151/156行reserve_attempt第5参旧fixture meter须与真实price/N生成模板一致，允许改为openai_text_v1；身份、3/4/1预占、attempt IDs、故障与余额断言保持。该已准测试内fixture及直接消费者的同等参数对齐不再逐行申请，不扩业务或弱化断言。


## CNY导入前环境已交付（2026-10-15）

- 06完成并release环境写窗，服务保留供03后续前图：Web 127.0.0.1:18484/admin/plans、真实FastAPI 127.0.0.1:18483；01实际读取runtime-ready.json及runtime-before-pricing/README.md。数据为同根独立Auth/ModelCatalog/PlanStore/SQLite，唯一合成admin、两学生及CNY售价模板，只有供应商末端HTTPX MockTransport，不是旧fixture API，也不是最终新价源候选。
- 交接记录Web PID27836、API子PID61216/launcher30992及命令/创建时间，采图后停止须按processes-20261015-174501.json重新核身份，不能凭这些旧数值盲停。06原始health/admin200、学生管理API403、14动态与448资源一致、auth子目录私有ACL收紧/quick_check记录齐；源码3888/构建1427输入和3390运行产物已核。01另做只读manifest与实时进程复核后续派03。
- 交接入口 C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/runtime-before-pricing/README.md，报告reports/before-pricing-preparation/runtime-ready.json。03需专用浏览器上下文，loopback不同端口不会隔离cookie，不得污染旧baseline；仅UI主题/中文偏好与合成登录可写，不触发模型/开通/余额业务。
- 运行provider请求0/真实消费0；环境自检累计8次SDK模拟，不代真实API/教学质量/最终QA。6.2/6.3和quality仍未签，02新价源源码窗继续，不与不可变BEFORE副本混用。

- 01已独立核验06交接：runtime-ready文件SHA37949583fda6849f0fa698cf36f236d0af4f6de3c4d9b0c33b8721a936933232匹配；13脚本/文档逐SHA匹配，e2e589…11fa是files映射规范SHA而非manifest文件SHA；实际Web/API/launcher命令、UTC创建时间、127.0.0.1监听与交接相同。现续开03准备：完成36要求/78场景映射后直接用专用Chrome上下文补/admin/plans三桌面四主题至少12主帧，锚定基础套餐模型与计量区域，原48不动。仅合成登录及UI偏好，不改余额/套餐或触发模型，不是最终候选QA，02主仓源窗继续。


- 01只读复核最新qa-plan观察快照：39任务原文、36要求父关系、S01–S78完整唯一且映射一致，E11–E16覆盖新价/N/CAS/冻结/绑定/白名单/正向CNY/三独立unknown，算术oracle为10非11。仍仅准备证据，03尚未release，环境暂停旧时态待当前工作更新。
- 02增量报告价源/API/账务/成本/前端定向自测后正在统一回归与构建，尚未release。其复核修正调用后保存价不可用于更早call、新发布来源生效区间两项时间边界；01已要求03在既有E13/E15明示回填effective_from也不穿越created_at、起止半开与旧期后续attempt/addon继续原R的正反对照，不扩原批准范围或代签通过。


## 官方文档新入口与Chrome隔离门禁（2026-10-15）

- 用户应01缺证信息请求给出 https://api-docs.siliconflow.cn/docs/userguide/introduction 并要求自行查看。01已用agent-reach/Jina实际读到官方介绍正文；兼容协议和产品矩阵不等于硬界/最终usage。现续派05独占仓外official-doc-recheck-20261015报告做该站点实际链接/合同核查，比较旧站结论；不改主仓、不访问账号/Key/带认证metadata或模型，真实消费仍未授权。
- 03计划准备校验已报告通过且补入时间边界；CNY B05源/资源接收继续，但CUA仅暴露用户Chrome现用配置/viewport，无可控新context/profile，无痕尝试未出现独立库存。03尚未打开/登录18484、未触碰cookie，12图未执行；这是工具/环境隔离阻塞，不是候选产品缺陷。
- 01给06新的原隔离目录窄窗，验证唯一*.localhost主机名是否可等效隔离cookie host与storage origin：须实际核冻结Auth的host-only cookie、同源proxy/CSP/guards，不改系统hosts/DNS/防火墙/Chrome用户配置，不改冻结源/余额/真实出站；必要环境记录仅Cookie存在/名称，不读值或真实会话。不能证明就报告，不以新tab/sessionName代替隔离。03先完成其余接收并释放，待新证据续派。
- 02最新报告后端统一回归453项通过、前端收尾中；这些尚待原始日志/最终manifest核验，仍未release或独立验收。
