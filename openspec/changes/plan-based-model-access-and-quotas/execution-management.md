# 套餐模型权限与点数实施协调

## 当前执行状态（2026-10-24）

> 当前状态修订（2026-10-24）：官方 v1.6.15 已通过 `develop` 合并进本功能分支，当前候选 HEAD 为 `e8226b49`。工作区保留 5 个业务实现文件、对应测试和协调文档，尚未提交；远端功能分支仍指向同一 HEAD。下方旧记录保留作历史证据，不再作为当前基线。

- 已批准：完整CNY适配；JSON原生人民币价目导入、版本预览保存、管理员配置正整数N点/元、最高适用价派生下一套餐固定模型率。套餐售价、T/W/G、升级与加包独立，已开通/在途不自动改价；不保留旧USD开发数据兼容，不做FX。
- 当前写窗：04已确认 `upstream/main` 与 `origin/main` 均为官方 v1.6.15，暂无新官方提交需要合并；04窗口已释放。02已完成流终态、辅助 WebSocket 套餐门禁、cron 重放、strict meter 缺口和 Hallmark UI 修复并释放源码窗口；03已完成 r10 候选独立检查。不得把未验收改动提交、推送、部署或推进 production。
- 当前证据：r10 已从 Hallmark UI 修复后的当前工作树重新构建，contracts/build 均 exit=0，BUILD_ID=`gYLhHS1hc-JHIGjerHvdq`，4829 个产物逐文件哈希通过；r9 仅作为修复前历史候选保留。03独立复验 WS 辅助门禁 69 passed/0 failed、cron replay 7/7、入口/CNY补验 406 passed/0 failed、strict meter 220 passed/0 failed，r10 候选认证/CNY空账根限制已记录；流终态和跨进程账本既有证据继续有效。`quality_approved=false`，这些证据仍不代替真实 provider、Chrome 视觉、真机或学生试用。
- 暂不启动：真实 provider/model/Key、SiliconFlow 校准、正式模型启用、生产部署、Git提交/推送和 production 发布均未授权。r10 候选已停止，监听与候选进程为空；Chrome 6.3 仍受 `ENV-B05-ISOLATION-01` 阻塞。
- 最新规划：39 项任务中 **33 项已完成、6 项待完成**；6.4管理汇总已完成。7.5 的 strict meter 离线子集已独立通过，但因任务依赖 7.4 官方合同仍不勾选。待完成为 6.2 独立 QA、6.3 Chrome 桌面视觉验收、7.4 官方精确计费/流终帧契约、7.5 完整任务、7.6 独立 CNY/计量验收与真实校准授权、8.5 当前增量最终自测与独立验收。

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
- 当前代码基线：`e8226b497eb3cbe4c48da6d79fca9b5dc86bd133`；`e2857e486ac1982ccd77537bbe14d7c275607053` 仅作为历史候选基线保留。
- 04 创建分支前后核对了两份未跟踪规划目录内 14 个文件的路径与 SHA，内容不变、索引空；01 独立复核分支及 HEAD。没有提交、推送、上游同步或重置。
- 根目录 `PROJECT_CONTEXT.md`、`CURRENT_STATUS.md` 未找到；`openspec/changes/phase3-guided-study/` 是空目录，没有可用的规划/交接/验收。以本 change 六份当前规划文件为依据，不推断旧阶段完成。
- `.codegraph/` 不存在，不创建索引，不以旧 CodeGraph 记录代替当前源码证据。
- 本协调文件由 01 独占写入。02 仅更新自己的实施任务和实施交接；03 仅写独立验收产物。

## 负责人、窗口及回报入口

所有角色 hostId 均为 `local`，回报当前 01：`01a0f3a7-9a45-7140-bd45-577b10021795`。

| 角色 | threadId | 责任与当前窗口 |
| --- | --- | --- |
| 02 开发 | `01a0f3a8-8429-7272-b0de-8c36cde43e32` | CNY基础、流终态、WS辅助门禁、cron重放与strict meter缺口已release；当前无源码写窗，正式候选尚未冻结 |
| 03 测试与验收 | `01a0f3a9-2922-7683-8bf2-6a2c61f7d2e2` | 原48组合BEFORE已完成；入口/CNY补验与strict meter独立复验已release；Chrome候选视觉仍未执行，不修源码 |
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


## v1.6.15候选冻结与独立验收接续（2026-10-24）

- 当前Git基线：feature/plan-based-model-access-and-quotas@e8226b49，提交链包含 ccd4e414（develop含官方v1.6.15合并）、83de90cc（官方版本与点数语义适配）及最新文档提交；main/develop已指向官方v1.6.15血缘，工作区和索引均干净，当前分支已跟踪origin。该状态由04此前Git整合后形成，当前不再使用旧v1.6.14/e2857e48作为候选。
- 02已正式释放 7.1–7.3、8.1–8.4 源码窗口。source-manifest为220文件、37项本轮增量；源码SHA零漂移；开发交接的Python453、Vitest735、Node1319、定向UI55、契约/typecheck/i18n/architecture/OpenSpec/diff/build均报告通过。仅作开发自测，不能代03 QA。
- tasks当前32/39；未完成7项为6.2、6.3、6.4、7.4、7.5、7.6、8.5。7.4/7.5仍受SiliconFlow V4完整硬界、终帧usage与精确绑定证据缺口约束；真实提供方调用/费用仍为0且未授权。8.5的开发部分已由02交付，独立验收部分未勾。
- 02释放后源码冻结，不再派任何业务修复。候选QA窗口由03独占QA产物，03只能在发现问题后回报具体路径，01另行开修复窗口；未授权不让03或06改业务源。6.2/6.3采用当前e8226b49候选，不能沿用旧v1.6.14快照或旧CNY BEFORE作为候选通过证据。
- 06新开独立候选环境窗口：从当前e8226b49源码和02构建 b-8a91d023（BUILD_ID 8HjipLKyoz3i8mr6opPvQ）重建真实FastAPI/Auth/SQLite运行根；旧18483/18484服务及runtime-before-pricing只保留历史CNY BEFORE，必须按实时命令/创建时间安全停止后再建。供应商末端继续HTTPX MockTransport，禁止真实Key、模型、出网、Docker生产和主data写入。先交候选ready报告，再派03运行API/Chrome。
- 03已释放准备窗口：qa-plan覆盖39任务/36要求/78场景且B05为0/12（Chrome隔离门禁），不能伪造截图。待06候选ready交接后，若可控Chrome context仍不可证明，则记录6.3阻塞并先执行可用的API/静态/组件证据；不清理用户cookie、不把新标签页或sessionName当隔离。
- 04暂不做新Git提交/推送；6.4待6.2/6.3及07/05证据汇总后，由01另开授权窗口整理OpenSpec、截图和发布说明。


- 05官方文档复核（用户提供api-docs入口后）已收束：确认wire ID deepseek-ai/DeepSeek-V4-Flash及官方分时价格公告，但仍未找到0731固定映射、包含全部CoT的整数输入/输出硬界或完整流累计usage保证；7.4/7.5继续未签，不把兼容协议、max_tokens、宣传上下文或Qwen3证据套给V4。诊断产物仅在仓外，未访问账号/Key/API/模型。
- 02最终交接已收到：当前HEAD e8226b49、工作区干净；开发证据Python453/Vitest735/Node1319、构建b-8a91d023 exit0/BUILD_ID 8HjipLKyoz3i8mr6opPvQ、source-manifest220项、37项增量；未做真实浏览器/API/provider。02窗口已释放，当前只等待06新候选ready与03独立QA。


## v1.6.15候选环境交付（2026-10-24）

- 06候选窗口已完成并释放。候选目录：C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/candidate-v1.6.15-20261024/；报告：C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/reports/candidate-v1.6.15-20261024/runtime-ready.json。01已读取README/runtime-ready/real-http-smoke/seed-complete：源为e8226b49、4024文件、manifest SHA c6ebf196…ae99，bundle b-8a91d023/BUILD_ID 8HjipLKyoz3i8mr6opPvQ/3390文件；真实FastAPI/Auth/PlanStore/SQLite独立根，唯一admin和两学生，CNY price/N/template已seed。
- 06实际摘要：health/ready=200；管理员登录、plans、pricing GET/preview/rates-preview=200；学生admin plans/pricing=403、my_plan=200；匿名auth/status未认证。student public字段与pricing管理面分离证据已保留。provider HTTPX MockTransport，provider_requests/real_requests=0、未读Key/真实API/模型/metadata/生产网络。候选自有PID/命令/创建时间在processes-20261024-020609.json，actual-listeners和stop-verification已保存；停止脚本仅停止候选自有PID，旧18483/18484未知owner未碰。
- 06候选环境ready并非QA通过：浏览器profile/视觉无障碍、真实provider、设备/IME、Docker、跨worker/CAS和学生试用仍未验；quality_approved=false。源码和依赖窗口继续冻结。
- 现转03独立QA：允许写本change qa-plan.md（仅修正当前窗口状态/验收结果）及 C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-candidate-v1.6.15-20261024/；不改业务源码/tests/契约/locale/tasks/02/06/07文档或Git。

## 11. 01管理汇总与后续授权边界（2026-10-24）

### 当前候选与证据分层

- 当前候选固定为 `feature/plan-based-model-access-and-quotas@e8226b49`，对应官方 v1.6.15 合并后的工作树；本轮没有业务源码改动，当前未提交变化仅为本协调文档和 `qa-plan.md`。
- 02 已释放实现窗口：开发自测、构建、契约、类型、国际化和 OpenSpec 严格校验均通过；这些证据属于开发自测/离线或 fixture 范围，不能代替真实 API、真实 provider 或教学质量验收。
- 03 已释放独立 QA 窗口：候选源树聚焦测试 272 passed/0 failed；账本探针只覆盖部分幂等行为。真实 HTTP 因候选在探针前已由 06 按报告停止而未形成结果，Chrome 专用 profile/context 不可证明而未采集 12 帧，故 `quality_approved=false`，不开放修复窗口。
- 06 已停止候选运行环境并保留进程、监听、停止和 guard 证据；provider 请求、真实请求、Key 读取均为 0。未证明 Docker/跨 worker/CAS、真实模型、真机或学生试用。

### OpenSpec任务状态

当前 `tasks.md` 为 39 项中的 32 项已勾选，仍保留未完成的 6.2、6.3、6.4、7.4、7.5、7.6、8.5。01 不把 03 的部分 fixture 结果、06 smoke、旧截图或 HTTP 拒绝结果代签为通过，也不因本轮文档更新擅自勾选任务。`openspec validate --strict` 与 `git diff --check` 已通过。

### 必须保留的风险与禁用路径

- 身份 JSON 的跨进程读改写、执行容器的共享 workspace/outputs 隔离、真实账务竞争与重启恢复仍未获得生产级证据；未完成前不得扩 worker、开放多用户 exec 或把候选当作生产安全认证。
- 价格导入成功不等于模型可用；人民币价格版本、点数换算版本、套餐发布、在途 attempt 和旧周期必须分别冻结。缺少完整流 usage、思维链硬上限或无法受控计量的路径在副作用前拒绝，未知结果保持 pending，不自动退点或重发。
- 本阶段不启用在线支付、自动调价、美元/汇率兼容、正式售卖、真实 provider、真实模型、Key 读取、部署或推送。现行真实校准授权仍为 0 次、0 元。

### 可继续执行与待用户另行授权

- 在现有隔离目录内可继续做离线契约、fixture、文档和本地可复现检查；02 没有新的业务源码修复窗口，03 没有新的验收窗口，04 不执行 Git 操作。
- 若要进行真实 SiliconFlow 校准，必须先补齐 `DeepSeek-V4-Flash` 精确型号/计价版本、全输入/缓存/输出/思维链整数上限、完整流最终 usage 约定，以及每 attempt 和在途请求的人民币硬上限、最大请求数、执行日期/时段、并发=1、停止条件和责任人。即使获批，也只校准计量，不等于教学质量、真机或学生试用通过。
- 若要重做 6.2/6.3，06 必须先提供仍在运行且可核验的候选环境、专用浏览器 context/profile 与创建时间/监听证据；03 重新独立执行并报告后，01 才能决定是否开启修复窗口。

本节是01管理交接与授权边界，不是生产安全认证、真实模型可售声明或部署批准。

## 12. 官方上游复核与候选 API 补验窗口（2026-10-24）

- 04 已完成只读上游复核：`upstream/main` 与 `origin/main` 均为 `a31d8262`，对应官方 v1.6.15；`v1.6.15..upstream/main=0`，当前没有发现官方 main 的后续提交，不需要新开 upstream 合并窗口。当前功能分支 HEAD 与 origin 同为 `e8226b49`。
- 当前工作区仍只有本 change 的 `execution-management.md`、`qa-plan.md` 两个未提交协调文档；04 未修改索引、引用、源码、未提交、合并或推送。
- 为补齐 03 报告中因候选提前停止而缺失的 HTTP 证据，01 临时重新开放 06 独立候选运行窗口。06 使用现有冻结源码/构建和原 guard 重启候选 run `20261024-140347`，`/health/ready=200`、Web `/login=200`，provider/真实请求/Key 读取仍为 0，Node guard 自检拒绝 4 次外部连接；服务保持运行交由 03 API-only 复核。
- 本窗口只允许匿名/合成身份的 HTTP/Auth/PlanStore/权限路径证据，不允许真实 provider、模型、Key、浏览器截图、生产网络、源码或主数据修改。03 完成后必须回报并释放，不能据此代签 6.2 全部场景或 6.3。

### 03 API-only 补验结果

- 03 已在同一候选 run `20261024-140347` 上独立完成 API-only 复核。源仍为 `e8226b49`，BUILD_ID 与 06 交接一致；测试前后 API/Web 监听保持稳定，证据目录为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-api-recheck-20261024T050644Z/`。
- 匿名状态与管理端权限符合预期：匿名状态 200 且未认证，匿名套餐/管理/价格接口 401；管理员登录、套餐、CNY价格、预览和费率预览成功；错误币种、过期 CAS、客户端费率注入和无效模板分别得到 422/409/422 等约束结果。学生访问管理/价格及预览接口均 403。
- `qa-student-a` 的 `/plans/me` 返回 active，`qa-student-b` 返回 none；顶层、套餐和模型字段白名单中没有 price/conversion/source/provenance 等私有字段。有效预览无阻塞且产生 digest；rates-preview 有 5 个 rate keys；缺 operation 的业务状态为 unknown，未把异常输入误报成功。
- provider mock 日志测试前后均 9 行、增量为 0；业务成功写操作为 0。该证据补齐了候选 HTTP/Auth/PlanStore 权限边界，但仍不覆盖跨 worker 账务争用、完整 6.2 场景、Chrome 6.3、真实 provider/model、真机或学生试用，`quality_approved` 继续为 false。

## 13. SiliconFlow 官方 API 文档复核补充（2026-10-24）

- 用户提供的[官方文档入口](https://api-docs.siliconflow.cn/docs/userguide/introduction)已跳转到当前 API 参考页。该页以 `deepseek-ai/DeepSeek-V4-Flash` 为请求示例，并明确 `max_tokens` 不包含思维链；`reasoning_effort` 明确适用于 DeepSeek-V4-Flash，取值为 `high` 或 `max`。同页把 `thinking_budget` 标为大多数推理模型的思维链上限，范围为 128–32768，但没有证明 V4-Flash 的具体版本、实际强制停止行为或完整计费边界。
- 官方响应示例包含 `usage`、`completion_tokens_details.reasoning_tokens`、`prompt_tokens_details.cached_tokens`、`prompt_cache_hit_tokens` 和 `prompt_cache_miss_tokens`；文档的 Streaming 响应段没有给出 `include_usage`、最终帧必带完整累计 usage 或断流后的结算保证。
- 因此 7.4 目前由“完全没有字段线索”收窄为“已知请求/响应字段与部分参数范围，但仍缺 0731 计价绑定、完整输入/输出/思维链硬界和流式终帧合同”。不据此修改 U、放宽 meter、启用模型或发起真实请求；7.5/7.6继续未签。

### 当前代码路径只读核对

- `deeptutor/services/llm/metrics.py` 的 `PlanMeteredStream` 只有收到可由 `normalize_plan_usage` 完整归一化的 `usage` 才结算；空、部分或矛盾 usage 会继续等待，流结束、关闭或异常而没有完整 usage 时保持 pending。这符合缺证据不退点的原则，但不等于硅基流动流式合同已证实。
- 同文件 `normalize_plan_usage` 当前把非零 `reasoning_tokens` 视为未支持的隐藏推理用量并转为 `raw_usage_unavailable`，因此 V4-Flash 推理结果会保守地阻止点数结算；`_cash_usage` 的 reasoning 子集逻辑只是现金观察面，不能代替点数 meter 合同。
- `deeptutor/services/provider_registry.py` 的 SiliconFlow `ProviderSpec` 沿用默认 `supports_stream_options=True`，而官方页面没有给出 V4-Flash 的 `include_usage`/最终帧保证。该现状记录为 7.4/7.5 的待处理适配风险，证据不足时不擅自改成“已支持”或“全拒绝”。

## 14. 构建血缘复核与 8.5 暂停（2026-10-24）

- 02 只读复核发现：旧 `dev-selftest/p-81d6e4a9` 的源清单和 `b-8a91d023` 构建输入仍以 `e2857e48` 为 HEAD，不是当前候选 `e8226b49`。因此此前构建成功不能证明当前官方 v1.6.15 合并后工作树的前端产物。
- 当前 HEAD 相对旧清单的 37 项增量中，31 项核心实现/测试/组件仍匹配，以下 6 个 web 生成/本地化文件发生漂移：`web/contracts/generated/api.ts`、`web/contracts/schema/openapi.json`、`web/locales/de/app.json`、`web/locales/en/app.json`、`web/locales/pl/app.json`、`web/locales/zh/app.json`。完整旧/当前 SHA 由02写入仓外交接报告。
- 在隔离外置环境复跑 `tests/services/plans/test_pricing.py tests/api/test_plans.py` 得到 116 passed，覆盖后端/fixture 的版本、CAS、原ID、N大整数、一次向上取整、全0/unknown、真实 model binding drift、学生投影和正向 CNY；这只能作为后端/fixture 自测，不能代替当前 HEAD 的前端构建或03独立验收。
- `8.5` 暂不勾选。必须先由02重新以当前 `e8226b49` 冻结源生成契约、完成前端定向检查和构建，并交付新的 source/build manifest；在此之前不重启06候选、不派03继续使用旧 build，也不把旧候选的 API/截图证据迁移到新构建。
- 02 最终血缘报告已保存于 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49/final-lineage-report.md` 与同目录 JSON：契约检查 before/after 均为 0，116 项后端/fixture 自测通过；当前 HEAD source manifest 为 1458 文件、drift=[]。但初次构建锁冲突、r2 使用了被前次构建改写的副本、r3 中断且无完整 exit/manifest，正式 build 仍拒收。下一次必须使用重新复制的零漂移源和唯一 dist 目录，完整记录单次 exit、BUILD_ID 与 manifest 后再交03。
- 02 随后以全新 `b-e8226b49-r4` 外部副本和唯一 `.next-e8226b49-r4` 输出目录重试：当前 HEAD source manifest 1458 文件、before/after drift=[]，contracts exit=0；Next 在 TypeScript 阶段因 Node 原生 out-of-memory 退出 134，未生成 BUILD_ID，summary 已明确 `accepted=false`。这次失败是资源/运行环境证据，不是业务源码缺陷；不得通过增大并发、复用旧产物或把“Compiled successfully”当完整 build 通过。

## 15. 当前 HEAD r5 构建交接与重新派03（2026-10-24）

- 02 已在全新外部目录 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r5/` 完成当前 HEAD 构建交接。source manifest 1458 文件，before/after 均 `head=e8226b49`、`drift=[]`；941 个锁定依赖仅物理复制，未安装。
- 契约检查 `node scripts/generate-contracts.mjs --check` exit=0；唯一 dist 为 `.next-e8226b49-r5`，使用 `NODE_OPTIONS=--max-old-space-size=8192`，build exit=0，BUILD_ID=`ohHgZLUE-cjCtfxhvd0iG`，4846 个输出逐文件 SHA 无错误，且无残留 Node/Next 构建进程。完整报告：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r5/final-r5-report.md`。
- 02 在隔离环境复跑 116 项套餐/价格/计划 API 自测全部通过，provider 请求为0；这仍是开发/fixture证据，8.5不由02自签。r5现可作为03新的独立验证输入，旧 e2857e 构建与 r4/r2/r3 产物不得混用。
- 01 现重新开放03独立 QA 窗口：只允许使用 r5 source/build manifest，先由06按相同 source/build/guard 创建新的候选运行根，再由03独立复核 API/权限/账本场景；不调用真实provider/model/Key，不使用旧候选截图，不修改业务源码、tests、契约、locale、tasks或Git。Chrome context/profile 若仍无法证明隔离，6.3如实记录环境阻塞；不得以 r5 build 通过替代 6.2/6.3/7.4–7.6。

## 16. r5 独立 QA 结果与释放（2026-10-24）

- 03 已在 r5 候选上完成并释放独立 QA 窗口。报告：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-candidate-e8226b49-r5-03-20261024T054919Z/final-r5-03-report.md`；逐场景矩阵为同目录 `scenario-result-matrix.json`。
- 候选身份与血缘核对通过：`e8226b49`、BUILD_ID=`ohHgZLUE-cjCtfxhvd0iG`、run=`20261024-145104`；health/listeners/PID/SYSTEM_ROOT/SQLite 均核对一致。live API 29/29；plans/price/points/access/attempt/API fixture 260 passed；auth/permission/allowlist/usage-ledger fixture 347 passed。
- 只读账库核对到模板3、period1、price_versions1、conversion_versions1、operations6、attempts0、receipts0；student-a model allowlist=1、student-b=0、admin resources/catalog=403。provider_requests、real provider、Key 读取均为0。
- Chrome 6.3 仍为 `ENV-B05-ISOLATION-01`：CUA 只有用户1 profile，无法证明新的 context/profile，未清 cookie、未用新 tab 冒充隔离，截图矩阵未执行。真实 provider/model、教学质量、真机、学生试用和 production 仍未验，`quality_approved=false`。
- 这些结果补强了当前 HEAD 的 API/权限/fixture 边界，但不代签完整 6.2、6.3、7.4–7.6 或 8.5；03 未修改业务源码/tests/契约/locale/tasks/Git，候选服务交由06按精确报告停止。
- 06 已按 run=`20261024-145104` 精确停止候选 PID `9972/15032/6140`；18483/18484 监听为空、候选进程为空、provider/real provider/Key 均为0。停止证据：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/reports/candidate-v1.6.15-r5/stop-verification-20261024-145104.json`。

## 23. 6.4 管理汇总与授权包（2026-10-24）

本节完成 01 对当前候选的阶段管理交付，供后续角色和用户复核：

- **候选与证据**：当前产品分支为 `feature/plan-based-model-access-and-quotas`，基线 `e8226b49`；r5/r6 构建与独立 QA 证据分别保存在 `dev-selftest/b-e8226b49-r5/r6`、`qa-candidate-e8226b49-r5-03-20261024T054919Z` 和 `qa03-r6-stream-fix-20261024`。当前业务源码窗口已释放，未把 fixture、HTTP smoke 或旧截图代签真实 provider、教学质量或生产验收。
- **可靠计量与禁用路径**：学生请求必须在副作用前通过已绑定套餐/模型/费率和预占；原始 usage 不完整、矛盾、超过上界或流终态缺失时保持 pending/hold，不能自动退点或重发。当前 SiliconFlow 没有专用 meter；缺少 0731 绑定、完整 CoT/输入输出硬界和最终流 usage 合同的路径继续禁用。
- **BREAKING/产品边界**：本阶段统一使用人民币，不保留旧 USD/汇率兼容；套餐、周额度、加油包和在途 attempt 按版本快照冻结；仅一个管理员，学生不能修改供应商/模型配置；不引入在线支付、自动调价、多管理员、多租户或非 LLM 计量。
- **真实测试授权包**：当前明确授权为真实 provider/model/Key 请求 **0 次、费用上限 0 元**；不创建真实校准套餐、不读取 Key、不调用 metadata/模型 API。未来若重新授权，须先提交精确型号/计价版本、最大请求数、每 attempt 与在途总风险人民币硬上限、并发、执行时段、停止和对账责任人。
- **部署/日常启用包**：当前不批准部署、生产切换、正式售卖、日常启用或 Git 提交/推送；r6 候选已停止。后续必须同时满足 6.2/6.3、7.4–7.6、真实模型校准、真机/学生试用及用户另行授权，不能用离线测试数字替代。
- **交接责任**：02负责源码修复和自测，03负责独立 QA，05只处理具体诊断，06负责隔离环境，04仅在明确版本窗口整理并提交 Git，07/08只维护规划与视觉边界；当前没有新的业务修复窗口。

本节的 0 次/0 元与不部署是不虚构生产数据的授权边界；它不等于真实模型或生产安全已经通过。

## 17. 跨进程账本补验结果（2026-10-24）

- 03 在仓外临时 SQLite 目录使用 Windows `spawn` 完成独立跨进程探针：三组“余额只够一次”的 total/weekly/addon 争用均为 1 个进程成功、1 个预期 `admission_insufficient`，最终 held=12；same-attempt 幂等/冲突、发送异常→pending+server receipt、重复 settle/settlement_conflict、跨周/到期/unknown hold 不重派、加油包 FIFO 和守恒均通过。
- 首轮 2 个失败已定位为探针限制而非产品结论：跨周/unknown 共用 duration=1 导致测试前已到期，改为独立数据库后通过；FIFO 守恒初版漏计 available，修正公式后通过。修正版结果为 8 PASS / 0 FAIL / 0 NOT_EXECUTED。
- 证据目录：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-ledger-cross-process-20261024T060318Z/`。真实 provider/model/Key、HTTP、生产部署和多主机共享仍未验证；该补验加强 6.2，但不代签完整 6.2。

## 18. SiliconFlow strict meter 合成诊断（2026-10-24）

- 05 在当前 HEAD 对 `metrics.py` 做了仓外 synthetic fixture 诊断，报告：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/reports/sf-meter-fixture-20261024-060954/report.md`。无 provider/model/Key/network，未修改源码或测试。
- 已确认的保守行为：一致的 cached input + `reasoning_tokens=0` 可归一化；total/cache/subset 矛盾被拒绝；非零隐藏 reasoning 会进入 `raw_usage_unavailable`；缺终帧 usage 保持 pending；重复 final usage 和重复 complete 只结算一次。
- 待官方合同确认的风险：`PlanMeteredStream` 遇到首个空/部分 usage 会立即 pending，后续完整 final usage 被忽略；现金观察面接受 `prompt_cache_hit_tokens` 但不校验 `hit+miss=prompt`，且忽略 miss 字段。当前只能记录为可能的合同/实现缺口，不能在没有硅基流动流式约定时修复或放宽 meter。
- 另发现两个观察面的差异：`_cash_usage` 可单独接受 `prompt_cache_hit_tokens` 并推导 cache_read，而 `normalize_plan_usage` 对同构 hit-only usage 要求 `prompt_tokens_details.cached_tokens`；这应由 7.4 合同决定是否统一，当前不擅自放宽点数 meter。
- 该诊断进一步证明 7.5 仍不能签；它不证明 provider 违规，也不授权真实校准。7.4 的 0731绑定、完整 CoT/输入输出硬界和最终 usage 契约仍是前置条件。
- 05 另核对到当前 `_PLAN_METERS` 没有 SiliconFlow 专用条目；现有 synthetic 结果只是通用 OpenAI-compatible chat parser 的行为，不能被称为硅基流动适配已完成。

## 19. 官方流式文档再次复核（2026-10-24）

- 官方[流式输出文档](https://docs.siliconflow.cn/docs/userguide/capabilities/stream-mode)只说明 OpenAI SDK/requests 的 SSE 接收方式、`reasoning_content`/`content` 增量和 `[DONE]` 结束；没有给出 V4-Flash 的 usage trailer、`include_usage`、累计 usage 或缺帧结算规则。
- 这与官方 Chat API 页的字段示例一致：可见 usage 字段和 `[DONE]` 形状，但不能推出流式最终计费合同。7.4/7.5 继续保持未签，不能用该文档放宽当前严格 meter。

## 20. 通用流式 usage 终态修复（2026-10-24）

- 02 在限定窗口只修改 `deeptutor/services/llm/metrics.py` 和 `tests/services/llm/test_metrics.py`：流式账本现在忽略首个空/部分/不可归一化 usage，只有完整且通过 `normalize_plan_usage` 的 usage 才结算；流结束没有完整 usage 仍 pending，重复终态仍幂等。现金观察面仍记录原始 usage，未放宽学生点数 meter。
- 新增 4 个回归场景：empty→valid、partial→valid、invalid reasoning→DONE pending、valid→DONE once，独立运行 4 passed。原 metrics/plans 聚焦命令 92 passed，唯一失败是环境缺 `tzdata` 导致既有 Asia/Shanghai 现金测试无法构造时区；在进程内 UTC+8 等价时区补环境后同命令 94 passed。OpenSpec strict、`git diff --check`、`py_compile` 均通过。
- 该修复是通用流终态保护，不是 SiliconFlow 适配完成；未改 provider/CNY/spec/tasks/Git，未调用真实 provider/model/Key。源码窗口已释放，须在下一次候选冻结后由03独立复验。

## 21. r6 流终态修复构建交接（2026-10-24）

- 02 已将当前工作树的两个业务改动（`metrics.py` 与 `test_metrics.py`）复制到全新 r6 外部源；base HEAD 仍为 `e8226b49`，业务 diff 的 working-tree/HEAD/patch SHA 记录在 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r6/business-diffs.json`。
- r6 source 1458 输入、before/after drift=[]，contracts exit=0；唯一 build exit=0，BUILD_ID=`FfBlLjABtOx1PP50EHIOJ`，输出 4846 文件且逐文件 hash 无错误，941 个锁定依赖物理复制，无残留构建进程。报告：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r6/final-r6-report.md`。
- r6 尚未通过独立 QA；下一步仅从 r6 source/build 建候选，03 复核流式 empty/partial→valid、invalid reasoning pending、重复终态以及既有 metrics/plans API 边界。真实 provider/model/Key、Chrome、生产仍不执行。

## 22. r6 流终态修复独立 QA 结果（2026-10-24）

- 03 已使用 r6 source/build 和两个业务 diff SHA 独立验证，未使用旧 r5。4 个 chat 流终态场景、responses empty→valid/invalid reasoning fixture 通过，`tests/services/plans/test_call_wiring.py` 为 78 passed。
- 首次全量 `test_metrics.py` 在未安装声明依赖的隔离环境中为 15 passed/1 failed，唯一失败由缺少 `tzdata` 导致既有 Asia/Shanghai 现金分时测试无法加载时区。改用项目声明依赖已安装的隔离 venv（`tzdata 2026.5`，`pip check=0`）复跑后为 **16 passed/0 failed**，金额 `0.000001040001`、band `02:00` 均通过；未修改源码或依赖。
- QA报告：[qa03-r6-final-report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa03-r6-stream-fix-20261024/qa03-r6-final-report.md)。该修复已获得 targeted 独立证据，但仍不代表 SiliconFlow 实际 provider、真实流合同或完整阶段验收完成。

## 24. 6.2 独立 QA 缺口审查（2026-10-24）

- 03 支援审查已释放窗口，报告为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-gap-audit-20261024/report.md`，矩阵为同目录 `matrix.json`；结论 `PARTIAL_NOT_RELEASABLE`，因此 6.2 不勾选，也不开启新的 02 修复窗口。
- 已有独立子集包括：total/weekly/addon 最后余额跨进程竞争 3 组、attempt 幂等/冲突、发送异常 pending+receipt、重复 settle、跨周/unknown 不重派、加油包 FIFO/守恒，以及 r5 API/fixture、r6 流终态/wiring/metrics 证据。
- 仍缺管理变更链与丢响应、持久化故障/重启/partial/cancel/crash、递进升级 D/CAS、7×24短末周/跨界组合、U12/base8/pack4/C6 一次舍入、Key 轮换与 title/summary/reason/brainstorm/CoWriter/memory/cron/Partner 归属、学生深层配置脱敏与绕过以及全量入口证据。真实 provider/model/Key/API 仍为 0。

## 25. 8.5 当前增量独立缺口审查（2026-10-24）

- 02 只读核对报告为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-85-gap-audit-20261024/report.md`，矩阵为同目录 `matrix.json`；结论 `DO_NOT_RELEASE_AS_ACCEPTED`，`can_release_8_5_window=false`。
- r6 已有 116 项离线 fixture、当前 source/build/941 依赖、03 流/wiring/metrics 证据，但尚未由 03 独立覆盖版本/CAS/原 ID、大 N 一次舍入、全 0/unknown、实际 model drift、学生深层投影、正向 CNY import/template/API 和三桌面四主题浏览器。因此 8.5 继续未签，不把 r6 构建通过当作阶段完成。

## 26. 6.2 P0 故障恢复补验收（2026-10-24）

- 03 在隔离 SQLite/mock 窗口完成 P0 子集，报告为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-fault-recovery-20261024/report.md`，矩阵为同目录 `matrix.json`；现有 `test_call_wiring` 故障/恢复参数化为 17 passed/61 deselected。
- 一次性探针以两个进程重新打开同一 SQLite：有可信 receipt 的 `dispatching→pending→settled` 正常结清；无 receipt 保持 pending/held，重复 reconcile 不变，`mark_sent` 拒绝 `attempt_already_dispatched`，不盲重发；补可信 receipt 后才结算；未越过发送 fence 的 reserved 可释放。最终账务守恒为 `issued=100000000=consumed6+reserved0+pending0+available99999994`。
- 这是 6.2 的 P0 子集通过，不改变 `PARTIAL_NOT_RELEASABLE` 总结；管理变更链、升级 CAS、短末周/分摊组合、辅助入口归属和深层配置脱敏仍缺。provider/model/Key/API 为 0，未修改仓库源码、测试、OpenSpec 或 Git。

## 27. SiliconFlow 官方公开资料复核（2026-10-24）

- 官方 [Chat Completions API](https://api-docs.siliconflow.cn/docs/api/chat-completions-post) 和 [模型列表 API](https://api-docs.siliconflow.cn/docs/api/models-get) 当前公开的模型 ID 是 `deepseek-ai/DeepSeek-V4-Flash`；请求参数说明确认 `max_tokens` 不包含思维链，`thinking_budget` 只给出大多数推理模型的通用范围 `128–32768`，并未给出 V4-Flash/0731 的专属硬上限。
- 官方响应示例展示 `reasoning_tokens`、`cached_tokens`、`prompt_cache_hit_tokens`、`prompt_cache_miss_tokens` 等字段；流式说明仍只写 SSE 增量与 `[DONE]` 结束，没有承诺最终帧必带完整累计 usage、`include_usage` 或断流结算语义。
- 官方[更新公告](https://docs.siliconflow.cn/docs/release-notes/overview)确认当前分时价格为北京时间 02:00–08:00 缓存命中/未命中输入/输出 `0.15/1.5/4.5` 元每百万 token，其余时段 `0.3/3/9` 元每百万 token，并注明价格可能调整；这能作为 CNY 价源证据，但没有证明 `0731` 版本绑定、完整输入/生成/CoT硬界或流式最终 usage 合同。
- 因此 7.4 仍不能勾选，7.5/7.6 的 strict meter 与真实校准前置条件仍未满足；未登录控制台、未读取 Key、未调用真实 API。

## 28. 6.2 管理链、分摊与脱敏补验收（2026-10-24）

- 03 follow-up 报告为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-followup-20261024/report.md`，矩阵为同目录 `matrix.json`；未修改仓库、未调用真实 provider/model/Key/API。
- 管理变更链通过离线/mock 子集：`test_plans.py` 52 passed，access/attempts/points 19 passed；开通重放 exact、升级 revision 冲突与递进差额、两次加包重放 exact、丢响应后 attempt 保持 pending，升级不释放在途 held。
- 分摊子集通过：`U=12`、`base=8`、`addon=4`、`C=6` 只消费 base6；FIFO 场景验证自己的 hold 与其他 attempt 隔离，重复结算 exact，最终守恒成立。
- 学生配置拒绝/脱敏子集通过：配置、能力、system、知识库/RAG/LightRAG、MCP、CLI、subagent、OAuth、tool kwargs 共 218 passed；MCP gate、非 admin system status、LLM/catalog/settings secret redaction 6 passed。学生 WebSocket 配置绕过没有可复用 fixture，标记 `NOT_EXECUTED`。
- 这些证据显著补强 6.2，但仍不能勾选：全量 HTTP/WS/durable/retry/regenerate/import/Partner/cron 归属、学生 WebSocket 绕过、真实多主机和完整短末周组合仍缺。

## 29. Chrome 6.3 隔离条件复核（2026-10-24）

- 03/01 重新读取 CUA 浏览器清单：可用 Chrome 仍只有 `profileName=用户1`；新建 QA 标签页后 profile 仍为“用户1”，不能证明新的 profile/context 隔离。候选 r6 已停止，且没有可用于截图的当前候选服务 URL。
- 因此 6.3 继续标记为环境阻塞 `ENV-B05-ISOLATION-01`，不使用旧截图、不把生产页面或普通新 tab 冒充三视口四主题验收，也不勾选任务。

## 30. WebSocket 配置与辅助调用独立审查（2026-10-24）

- 03 专项报告为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-websocket-config-20261024/report.md`，矩阵为同目录 `matrix.json`。9 条 WebSocket 路由均在 accept 前执行 `ws_require_auth`；14 个路由/auth/context/protocol/workspace 测试和 67 个 question/knowledge-progress/quiz fixture 通过；无 token 关闭码 4001，学生身份映射为 `user` scope，副作用为 0。
- 统一 `/ws` 的 `TurnRequest → request_preparer` 共享链已确认包含 `apply_allowed_llm_selection` 与能力准入，普通用户不会静默回落到全局 LLM。
- 发现两个具体待修复入口：`/ws/questions/generate` 在处理函数直接读取全局 `get_llm_config()` 构造 `AgentCoordinator`，未见 `apply_allowed_llm_selection`、套餐/账务 scope gate；`/ws/questions/judge` 同样读取全局配置后直接 `llm_stream`，未见套餐/计量/可信账务 gate。两者尚未宣称解决，需02专项修复后由03重新进行学生 WebSocket mock 验收。真实 provider/model/Key/API 仍为 0。

## 31. WebSocket 辅助调用门禁修复与独立复验（2026-10-24）

- 02 在源码窗口只修改 `_llm_ws_gate.py`、`question.py`、`quiz_judge.py` 及对应测试：普通用户先绑定可信 billing identity、有效套餐和允许模型，再进入 task/output、`started` 或 provider；管理员保留全局配置；既有 provider/PlanAttempt 计量链未改。交接：[ws-aux-gates-fix-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/ws-aux-gates-fix-20261024/report.md)。
- 03 独立复验报告：[qa-62-ws-aux-reverify-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-ws-aux-reverify-20261024/report.md)，矩阵为同目录 `matrix.json`；门禁、question、quiz 与 websocket routing 全套 **69 passed/0 failed**。6 个 mock 场景覆盖学生无权拒绝且无 task/output/coordinator/provider 副作用、学生授权成功、管理员全局路径成功，以及 quiz 对应三条路径；服务端生成 `operation_id`，scope 正常退出。
- 该修复关闭了报告中发现的两个辅助 WebSocket 全局配置绕过风险，但仍只证明隔离 mock/fixture；真实 provider/model/Key/API=0，不因此勾选完整 6.2 或 7.5/7.6。

## 32. r7 当前工作树构建交接（2026-10-24）

- 由于 r6 早于两个 WebSocket router 修复，02重新从当前工作树生成 r7 外部源：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r7-retry/`。HEAD=`e8226b497eb3cbe4c48da6d79fca9b5dc86bd133`，source drift=`[]`，contracts exit=0，唯一 build exit=0。
- 构建产物 BUILD_ID=`-8yXCrKz-Rz5zF77Kd7Ws`，dist=`.next-e8226b49-r7-retry`，4839 个文件逐文件 SHA 无错误；941 个锁定依赖已核对，外部 HOME 复制现有 settings，process-after 为空。报告：[final-r7-retry-report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r7-retry/final-r7-retry-report.md)。
- 该证据仅证明当前工作树的离线契约/构建血缘，不证明服务、真实 provider/model/Key、Chrome、真机或生产；下一步由06在隔离根准备候选，03再决定是否补 API/WS 证据。

## 33. r7 隔离候选环境交接（2026-10-24）

- 06 使用 r7 构建交接在 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/candidate-v1.6.15-r7` 准备并停止隔离候选；HEAD、BUILD_ID、4839 产物哈希和 source drift 均核对一致。backend `18001`、frontend `13782` 的 `/health/ready` 与 `/` 返回 200，未认证 `/ws` 与 `/ws/` 返回 403。
- provider_requests、real_provider_calls、key_usage 均为 0；停止证据 `stop-verification.json` 显示 residual_pids/listeners 为空。未修改仓库、Git、Docker、依赖或主 data。
- 重要边界：r7 外部 artifact 只有 web+version，backend 运行使用当前 checkout 同一 HEAD 与 `.venv-06`，所以这不是纯 backend 镜像证据；真实 provider、Chrome、学生试用和 production 仍未验证。

## 34. 6.2 入口归属离线批次一（2026-10-24）

- 03 独立批次报告：[qa-62-entrypoint-batch1-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-entrypoint-batch1-20261024/report.md)，矩阵为同目录 `matrix.json`。`test_regenerate.py` 34 passed、`test_import_session.py` 5 passed、`test_partner_groups_router.py` 19 passed；`test_partners_router.py` 47 passed/1 failed。
- 首次失败是既有 `TestChannelOnboarding.test_channel_runtime_qr_output_is_available_to_the_webui`：`.venv-06` 缺少 `qrcode`，使 `setup["qr_data_url"]` 为 `None`；在已安装声明依赖的 runtime-baseline venv 中补跑后，二维码单测通过。该批次未修改测试或业务源码。
- 覆盖矩阵显示 session regenerate/import 尚未断言 operation/execution/attempt/account；partner-group 有 operation/execution/account 断言但无 attempt；partners 有 operation/account 但无 execution/attempt。依赖补齐后的二维码与 cron partner owner 补跑为 2 passed/0 failed。真实服务、并发、provider 和生产计量仍未覆盖，因此 6.2 继续未签收。

## 35. Partner 二维码失败专项诊断（2026-10-24）

- 05 报告：[debug-partner-qr-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/debug-partner-qr-20261024/report.md)。失败主因是03使用的 `.venv-06` 缺少项目声明依赖 `qrcode>=7.4.0,<9.0.0`；`_qr_data_url()` 按设计捕获导入异常并返回 `None`，前端仍有 `qr_payload/fallback_url` 降级路径。
- 将 `qrcode 8.2` 仅安装到仓外临时 target 后，同一失败测试 **1 passed**，证明当前证据更符合环境依赖缺失，而不是已证实的业务逻辑回归。未修改仓库、依赖声明、共享环境、Git 或真实服务。
- 该结果不自动勾选 6.2；后续独立 QA 若需要二维码图像断言，必须先核对隔离 venv 满足项目声明依赖，并保留缺依赖时的降级行为证据。

## 36. Cron 重放结果修复与独立复验（2026-10-24）

- 02 修复报告：[cron-replay-fix-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/cron-replay-fix-20261024/report.md)。根因是 cron 重放误用学生公开 `PlanStore.operation()` 投影读取内部 `result.outcome`；修复改为复用 `begin_execution()` 返回的可信 execution body，未放宽公开投影。
- 03 独立复验报告：[qa-62-cron-replay-reverify-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-cron-replay-reverify-20261024/report.md)，`test_cron_executor.py` 7/7 通过；重复执行实际调用仅 1 次、settlement 为 settled。普通用户投影不暴露 `outcome`，管理员投影保留 outcome。
- 该修复关闭了本批次发现的 cron 重放业务缺陷，但真实 scheduler、跨进程存储、provider/API 和生产仍未验证。

## 37. 8.5 后端与 fixture 独立子集（2026-10-24）

- 03 报告：[qa-85-backend-subset-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-85-backend-subset-20261024/report.md)，矩阵为同目录 `matrix.json`。pricing 全量 64、plans API 52、access 3、attempts 3、points 29，合计 **151 passed/0 failed**。
- 该子集覆盖版本/CAS、原 ID 重放、大 N、一次舍入、全 0/unknown、model drift、学生投影和正向 CNY；仍不能代签完整 8.5，因为当前版本三桌面四主题浏览器验收、完整服务集成和真实 provider/API 尚未完成。

## 38. Cron 修复后 r8 当前工作树构建（2026-10-24）

- r7 构建之后加入了 cron 重放修复，02再次从当前工作树生成 r8：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r8-retry/`。HEAD=`e8226b497eb3cbe4c48da6d79fca9b5dc86bd133`，business diff 聚合 SHA=`2ee5e0c230d6a3bda5a83e0678de2b6b51f5df9e7a20b57e36ea92b2ce8181ad`，source drift=`[]`，contracts/build 均 exit=0。
- BUILD_ID=`XegRv4nU0IbTzWWZUQWuS`，dist=`.next-e8226b49-r8-retry`，4839 个产物逐文件 SHA 无错误；941 个锁定依赖、外部 HOME/settings 和 process-after 为空均已记录。报告：[final-r8-retry-report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r8-retry/final-r8-retry-report.md)。
- 该构建只证明当前工作树离线构建血缘，不替代服务、真实 provider/API、Chrome、真机或 production 验收。

## 39. r8 隔离候选交接（2026-10-24）

- 06 使用 r8 构建准备并停止 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/candidate-v1.6.15-r8`；HEAD、BUILD_ID=`XegRv4nU0IbTzWWZUQWuS`、4839 文件哈希和 source drift 均一致。backend `18002`、frontend `13783` 的 live/ready 与首页返回 200，未认证 `/ws` 与 `/ws/` 返回 403。
- provider_requests、real_provider_calls、key_usage、API/model 均为 0；`stop-verification.json` 显示 residual_pids/listeners 为空。未修改仓库、Git、Docker、依赖或主 data。
- 与 r7 相同的边界继续有效：r8 artifact 不含完整 backend source，backend 检查使用当前 checkout 同 HEAD 与 `.venv-06`；这不是纯 backend 镜像验收，也不代替真实 provider、Chrome、真机或 production。

## 40. QA 运行时依赖审计（2026-10-24）

- 06 报告：[qa-runtime-dependency-audit-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/reports/qa-runtime-dependency-audit-20261024/report.md)。项目声明 `qrcode>=7.4.0,<9.0.0` 与 `tzdata>=2024.1`；`.venv-06` 两者均缺失，且 `pip check` 还有既有 `safety/packaging` 冲突，不适合作为03验收环境。
- `runtime-baseline/venv-server` 为 Python 3.13.7，`pip check=0`，`tzdata 2026.5`、`qrcode 8.2` 均可导入。后续离线 QA 应使用该隔离解释器，不修改 `.venv-06` 或主环境。

## 41. 官方 SiliconFlow 文档当前版本复核（2026-10-24）

- 本次重新打开用户提供的[官方 API 文档入口](https://api-docs.siliconflow.cn/docs/userguide/introduction)，并核对当前[Chat Completions API](https://docs.siliconflow.cn/docs/api/chat-completions-post)、[流式输出说明](https://api-docs.siliconflow.cn/docs/userguide/capabilities/stream-mode)、[推理说明](https://api-docs.siliconflow.cn/docs/userguide/capabilities/reasoning)及[更新公告](https://docs.siliconflow.cn/docs/release-notes/overview)。本次仍为公开文档只读核验，未登录控制台、未读取 Key/余额、未调用真实 API。
- 当前 Chat API 文档仍以 `deepseek-ai/DeepSeek-V4-Flash` 作为示例 wire ID；`max_tokens` 明确不包含思维链，`reasoning_effort` 为 `high`/`max`，`thinking_budget` 的公开范围仍为 `128–32768`。这些内容不足以证明用户价目表中的 `0731` 后缀绑定，也不足以证明 V4-Flash 的完整输入/输出/CoT 硬界。
- 当前流式文档只保证 SSE 增量和 `data: [DONE]` 结束；没有公开 `include_usage`、最终累计 usage 必达、取消/断流结算或重试计费合同。因此不能把 `[DONE]` 当作可结算 usage，也不能据此放宽 `PlanMeteredStream` 的 pending/hold 规则。
- 更新公告确认 `DeepSeek-V4-Flash` 自 2026-09-01 起按北京时间分时定价：02:00–08:00 为缓存命中/未命中输入/输出 `¥0.15/1.5/4.5` 每百万 Token，其余时段为 `¥0.3/3/9`；公告同时提示价格可能调整。该资料可作为 CNY 价格导入的公开来源，但没有提供 0731 绑定、跨时段归属或完整 usage 终帧合同。
- 结论：本次只补强 7.4 的公开证据记录，**不勾选 7.4/7.5/7.6，不修改 provider/meter，不填写真实预算，不启用模型，不发起真实请求**。若后续官方公开完整合同，须由 02 先提交适配源/调用方/fixture 清单，再由 01 冻结并交 03 独立验收。

## 42. 6.2/8.5 独立离线补验收（2026-10-24）

- 03 在源码冻结窗口使用 `runtime-baseline/venv-server` 完成本轮补验收，报告：[qa-remaining-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-remaining-20261024/report.md)，矩阵：[matrix.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-remaining-20261024/matrix.json)。本轮合计 **406 passed / 0 failed**，覆盖 regenerate、import、partner-groups、partners、cron、应用层 replay，以及 CNY/plans 和 provider 接线子集。
- 本轮补齐了此前记录的 operation/execution/attempt/account 归属核对；纯 import/stub partner 中 attempt 标记为 `N/A`，不是伪造计量证据。runtime-baseline 为 Python 3.13.7、pytest 8.4.2、`pip check` 通过。
- 6.2 与 8.5 的完整任务仍不勾选：跨主机并发、真实 provider/API、Chrome 三视口四主题、生产部署和完整真实服务链未执行；本轮没有修改业务源码、测试、OpenSpec、Git、Docker 或主 data，验收窗口已释放。

## 43. 7.5 strict meter 独立缺口审计（2026-10-24）

- 03/05 只读审计报告：[qa-meter-audit-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-meter-audit-20261024/report.md)，矩阵：[matrix.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-meter-audit-20261024/matrix.json)。runtime-baseline 下 metrics 16、call wiring 78、attempts+metrics 27、定向 wiring 13、定向 attempts 6、points 44 均通过；真实 provider/API/Key/model 为 0。
- 已覆盖完整终帧、缺终帧、重复结算、超 U 和 unknown 保 hold。仍有两个明确缺口：非 canonical `cache_read_input_tokens`/`prompt_cache_hit_tokens` 或 top-level `reasoning_tokens` 与嵌套字段冲突时当前 normalizer 可能静默接受/忽略别名；缺少错误 `attempt_id`/fence/receipt 的跨 attempt 串账端到端 fixture。
- 03/05 未修改源码、测试、OpenSpec、Git 或环境，已释放窗口。01 现授权 02 开一个最小源码窗口，仅处理上述两个缺口；不勾 7.5，不因此放宽 SiliconFlow strict meter，也不调用真实模型/API。

## 44. 7.5 strict meter 缺口修复交接（2026-10-24）

- 02 在独占源码窗口使用 `openspec-apply-change`，仅修改 `deeptutor/services/llm/metrics.py`、`tests/services/llm/test_metrics.py` 和 `tests/services/plans/test_points.py`。报告：[meter-gap-fix-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/meter-gap-fix-20261024/report.md)。
- strict normalizer 现在拒绝未被当前协议白名单定义的 chat/responses 顶层缓存/推理别名及 canonical detail 内缓存别名；歧义帧不会被当作最终 usage，流结束无完整 usage 继续保持 pending。Anthropic 已有 canonical 缓存字段保持可用，没有猜测 SiliconFlow 合同。
- 新增真实 `PlanStore` 两个 attempt fixture：错误 fence 在 receipt/settle 前拒绝；将 A receipt 注入 B 返回 `receipt_conflict` 并保留 B hold；A 只结算自身 usage，最终守恒。
- 02 自测：metrics+points 67 passed、call_wiring+attempts 89 passed、pricing 64 passed，compileall 和 `git diff --check` 通过；默认临时目录 WinError 5 仅为环境问题，改用短隔离 `--basetemp` 重跑通过。provider/API/Key/model=0，未提交/推送/部署，已释放源码窗口。
- 本交接仍不勾 7.5，须由 03 独立复验后再决定；7.4 的官方 0731/终帧证据缺口仍独立存在。

## 45. 7.5 strict meter 独立复验（2026-10-24）

- 03 在 02 释放源码窗口后使用 `runtime-baseline/venv-server` 独立复验，报告：[qa-meter-reverify-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-meter-reverify-20261024/report.md)，矩阵：[matrix.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-meter-reverify-20261024/matrix.json)。metrics 22、call wiring 78、attempts 11、points 45、pricing canonical 64，合计 **220 passed / 0 failed**；独立 probe 也通过。
- probe 证实非 canonical alias 被拒绝、非法终帧保持 pending、重复完整终帧只结算一次、错误 attempt/fence/receipt 返回 `attempt_fenced`/`receipt_conflict`，hold 守恒。首次默认临时目录 WinError 5 仅为环境限制，隔离临时目录重跑通过。
- 7.5 的离线 strict meter/receipt 子集可以标记为 **PASS（离线范围）**，但 OpenSpec 任务仍不勾选：任务明确依赖 7.4 官方 SiliconFlow 0731 计费与终帧证据，真实 provider/model/Key/API=0，`quality_approved=false`。7.4/7.6、6.2/6.3/8.5仍未闭环。

## 46. r9 strict meter 修复后构建交接（2026-10-24）

- 02/构建负责人从当前 strict meter 修复后的工作树重新生成 r9，报告：[final-r9-meter-fix-report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r9-meter-fix/final-r9-meter-fix-report.md)。contracts/build 均单次 exit 0，BUILD_ID=`-irZCyVd-PpDI44JGwNqE`，dist 为 `.next-e8226b49-r9-meter-fix`，4814 个产物逐文件 SHA 通过，source drift 为空，941 个锁定依赖未补装，process-after 为空。
- r9 仅是离线 contracts/build 证据，不包含真实服务、provider、API、Key、Docker、Chrome 或生产验证；未改仓库、Git、依赖或服务。r8 不再作为修复后候选引用。

## 47. 04 Git 与上游状态复核（2026-10-24）

- 04 报告：[git-status-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/git-status-20261024/report.md)。`upstream`/`origin` fetch 均 exit 0；当前功能分支与 `origin/feature` 同为 `e8226b497eb3cbe4c48da6d79fca9b5dc86bd133`，ahead/behind 为 `0/0`。
- `upstream/main`、`upstream/dev`、`origin/main` 均为官方 v1.6.15 的 `a31d82624c27d75f4e771d4fcb78dce16470b383`；当前功能分支相对官方 main 为 `17/0`，官方 main 已在当前功能分支祖先内，无需合并。04 未修改源码、分支或索引。
- 当前工作树有 13 个 tracked 修改和 2 个新增文件，暂存区为空；`diff-check` 通过（仅 CRLF 转换提示）。未 commit、push、reset、clean、merge 或推进 production。

## 48. 08 Hallmark 价目导入界面复核（2026-10-24）

- 08 使用 Hallmark 只读复核，报告：[hallmark-review-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/hallmark-review-20261024/report.md)。确认 `/admin/plans` 复用现有 AdminShell、PricingWorkspace、Button、Field、Dialog、InlineAlert、四主题 token 和 Geist/Lora+CJK 字体；未修改源码、测试、规划或 Git。
- 发现 4 个需要修复/验收的问题：P1 pending 时“返回套餐草稿”会隐藏唯一的原 operation 查询入口；P2 差异主视图没有直接显示规范化 CNY 金额和类别状态；P2 价格/N Dialog footer 缺少明确 busy/disabled 状态；P3 校验摘要和初次 pending 行缺少完整 status/live 语义。
- 08 已释放只读窗口；下一步由 02 在独占源码窗口处理最小 UI 状态修复，再由 03 独立验证三视口×四主题、键盘/焦点和 aria-live。不能用源级复核代替浏览器截图签收。

## 49. 06 r9 隔离候选交接（2026-10-24）

- 06 已基于 r9 外部构建启动隔离候选：API `18583`、Web `18584`，仅监听 `127.0.0.1`；HEAD=`e8226b497eb3cbe4c48da6d79fca9b5dc86bd133`、BUILD_ID=`-irZCyVd-PpDI44JGwNqE`、4814 个构建文件、source drift 为空。
- 只读检查：API/Web health 200、`auth/status` 200、匿名套餐 admin 401、Web 首页 200、Web 套餐 admin 401、未认证 WS HTTP 400；provider/model/key 均为 0，`quality_approved=false`。报告：[candidate-r9-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/reports/candidate-r9-20261024/report.md)。
- 该候选暂不接受 03 签收：02 当前正在独占 UI 源码修复窗口，03 已暂停正式验收；02 释放后由 03 再继续，06 按精确 PID 停止并写 `stop-verification.json`。不部署、不接真实 provider、不读取 Key、不改主 data。

## 50. 02 当前实现接管审查（2026-10-24）

- 02 当前只读审查报告：[02-current-handoff-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/02-current-handoff-20261024/report.md)。WS 门禁、cron 重放、strict meter alias/流终态、跨 attempt fence/receipt 与现有 OpenSpec 任务状态一致，未发现需要改后端的确定缺陷。
- 在仓外 settings 初始化后，相关 WS/cron/metrics/points 测试 **143 passed / 0 failed**；OpenSpec strict valid，`git diff --check` 通过。首次配置缺失导致的收集失败已保留并由隔离 settings 复跑解决。
- 该报告不覆盖 08 发现的 UI 状态问题；02 随后另开 UI 源码窗口处理 P1/P2/P3，03 在此期间继续保持验收冻结。

## 51. 05 SiliconFlow 官方证据专项复核（2026-10-24）

- 05 专项报告：[debug-sf-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/debug-sf-20261024/report.md)。公开文档确认 wire 示例为 `deepseek-ai/DeepSeek-V4-Flash`，并确认北京时间分时 CNY 价；没有补出 `0731` 计价绑定、不可变 price version、完整整数硬界、缓存/CoT互斥计费或流式最终累计 usage 合同。
- `max_tokens` 排除 CoT、`reasoning_effort` 适用于 V4-Flash、`thinking_budget` 的 `128..32768` 仍只是多数推理模型通用范围，不能当作 V4-Flash 完整硬界。流式资料仍只有 SSE 和 `data: [DONE]`，没有 `include_usage`、`stream_options`、取消/断流/retry 计量保证。
- 当前 alias rejection、完整 usage gate、receipt/fence 是内部 fail-closed 防线；现有 meter 没有 SiliconFlow/V4 专用条目，因此不能宣称国内 SF 已接入。7.4/7.5/7.6 继续未签，不填写人民币 U，不启用 SF 学生 meter，不批准真实校准。05 未改源码、OpenSpec、配置或 Git，真实 provider/model/API 请求为 0。

## 52. 02 Hallmark UI 最小修复交接（2026-10-24）

- 02 已完成 08 指定的 P1/P2/P3 修复，报告：[02-hallmark-ui-fix-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/02-hallmark-ui-fix-20261024/report.md)。仅修改 `web/features/plans/PlansWorkspace.tsx`、`web/features/plans/PricingWorkspace.tsx`、`web/tests/plans-workspace.spec.tsx`。
- 修复内容：pending/dirty 回退保留原 operation 查询且 pending 时禁用回退；差异摘要显示服务器归一化 CNY 单位/类别状态/旧→新值；价格/N Dialog 提交时锁定返回和确认并显示 loading；校验摘要与 pending 短状态补 `role=status`/`aria-live=polite`，完整 JSON 不进入 live 区域。
- 在既有隔离前端依赖副本中定向 Vitest **50/50 通过**，TypeScript、contracts:check 和 `git diff --check` 通过；工作区 `web/node_modules` 为空，未安装依赖。未执行真实浏览器截图、API/provider/model、部署或 Git，源码窗口已释放。
- 由于 r9 构建早于本次 UI 修复，后续必须先由构建/环境角色生成当前源码 r10，再由 03 复核候选；不能把 r9 当成 UI 修复后的候选。

## 53. r10 UI 修复构建交接（2026-10-24）

- 06 已在外部 r10 副本补齐同版本 `pdfjs-dist/wasm` 并重新生成外部 contracts；最终 contracts check/build 均 exit 0，BUILD_ID=`gYLhHS1hc-JHIGjerHvdq`，产物清单 4829 文件：[build-manifest.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-e8226b49-r10-ui-fix/build-manifest.json)。
- 首次构建的 PDF.js 资源缺失和 generated contracts stale 均只在 r10 外部副本修复，未写回仓库、未安装依赖。最终 source drift 仅包含 02 交接的三个 UI 文件；provider/model/key/API=0，`quality_approved=false`。
- r10 已启动隔离候选：API `18593`、Web `18594`，均仅监听 `127.0.0.1`；health/ready/home=200，未认证 WS=HTTP 400，provider/model/key=0。候选 settings 下匿名 `/api/plans/admin` 实际返回 200，已作为限制记录，不能当作 401 权限验收。报告：[candidate-r10-20261024/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/reports/candidate-r10-20261024/report.md)。现在交给 03 独立验收，完成后由 06 按精确 PID 停止。

## 54. 03 r10 独立验收（2026-10-24）

- 03 报告：[qa-r10-candidate-20261024/20261024T130748Z-03-r10/report.md](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-r10-candidate-20261024/20261024T130748Z-03-r10/report.md)，矩阵：[matrix.json](C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-r10-candidate-20261024/20261024T130748Z-03-r10/matrix.json)。候选血缘、health/listener、未认证 WS 和学生 `me` 白名单通过；当前 UI 源级检查为 `PASS-SRC`，不等于浏览器视觉通过。
- 认证/权限与 CNY 保存列为 `BLOCKED-ENV`/`NOT-EXECUTED`：copied home settings 使匿名管理/价格接口返回 200，学生登录无 cookie，候选账根没有 price/conversion/template 数据；03 未伪造 401、CNY CAS 或套餐变更证据。
- Chrome 仍只有用户1 profile，标记 `ENV-B05-ISOLATION-01`，截图 0；provider/model/key/API=0，`quality_approved=false`，真实模型/真机/学生试用/生产仍未验。03 未修改源码/测试/OpenSpec/Git；06 已按精确 PID 停止 r10。

## 55. 官方 v1.7.2 同步协调窗口（2026-11-12）

- 用户本轮授权“拉取远端官方最新更新合并到我的 git 里”，包含必要本地合并提交；未新增推送、部署或真实模型消费授权。01 仅协调与记录，04 管理 Git，02 修复集成，03 独立验收，06 准备隔离依赖。
- 04 本轮 fetch 核实官方 `main`/`v1.7.2` 为 `60fb3bdfddb30b7740c7ce3bd9b28d908f2af6db`，本地 `main` 通过祖先检查后 ff-only 对齐。原产品 `feature/plan-based-model-access-and-quotas` 为 `a61616fca70332551622c9baf928f16fafb4f5ba`，起始工作区干净；`develop` 未移动，未创建或推进 `production`。
- 从原产品建立 `sync/upstream-v1.7.2-20261112`，合并出现 20 文件、42 冲突块。04 已保留三方索引和合并状态并释放写窗，报告：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/upstream-sync-20261112/git/report.md`。
- 02 持有唯一业务源码窗口：先处理上述精确冲突，再核查 SDK 前门禁、任务模型套餐归属、逐 attempt 推理恢复预算及原请求重放。契约由后端重新生成；直接契约源 `api/main.py` 的重复注册及必要路由索引纳入最小修复。已另开 `api/routers/settings.py` 的 OAuth 管理员 helper、`services/session/turns/executor.py` 的过时实参；`services/cron/executor.py` 仅允许经证据确认的本次集成兼容修复。路径、依据及直接回归由 02 写入 scope/交接，不扩展套餐产品设计。
- 保留人民币价格/N 和费率冻结、套餐准入、可信扣额账号、receipt/unknown 恢复、中文化、知识库图片来源及国内构建源回退，同时合入官方功能与 UI；禁止整文件择边抹去任一方必要行为。
- 06 已准备本地 `web/node_modules`，TypeScript/Vitest/独立 DOM 冒烟可运行，package/lock 哈希未变；报告在同一交接根的 `environment/report.md`。安装钩子跳过、正式构建及产品浏览器仍需本次独立证据。
- 03 仅完成只读准备，未冻结候选、未签本次 QA。后续顺序为：02 自测并释放源码 → 04 创建固定候选合并 SHA → 冻结源码并交 03 独立回归 → 03 释放后由 04 将原产品 ff-only 到通过的候选。失败先记录并释放，再给 02 最小修复窗口。
- 本次开发自测、独立 QA、真实模型/教学质量、真机/学生试用和生产验证分别记录；不沿用历史测试数字。原有 6.2、6.3、7.4–7.6、8.5 门禁不因 Git 同步自动勾选或归档，`quality_approved=false`。
