# 02 开发交接：套餐模型权限与点数账

日期：2026-10-15（Asia/Tokyo）。02已完成本轮获准实现、必要自测与交接，释放业务源码、测试及开发文档窗口。由01决定冻结后交06捕获实际候选、03独立验收；本稿不代表真实模型计量、在线集成、浏览器或生产签收。

最新交接见文末“JSON价目与换算规则增量（8.1–8.4）”。当前完整源码清单为`dev-selftest/p-81d6e4a9/source-manifest.json`的220文件，本轮源码/测试/契约增量37文件；此前214/202文件清单及旧测试证据保留。01已在本轮重开02源码、测试、自身交接及指定开发任务状态窗口，独立QA仍由03负责。

## 版本、范围和恢复依据

- 工作区：`C:/Users/yuqingxiang/Desktop/deeptutor`。
- 分支：`feature/plan-based-model-access-and-quotas`；基线HEAD：`e2857e486ac1982ccd77537bbe14d7c275607053`，未stage、commit、push、合并或部署。
- 实施沿 `openspec-apply-change`，完整文件许可见 `implementation-files.md`，逐项补准见01维护的 `execution-management.md`。02曾越过冻结规划窗口，通过 `openspec-update-change` 给proposal增加一条、design增加两段、accounting spec增加一个receipt场景；精确差异与文本重建保存在 `dev-selftest/d-3f667a20/`。01核对原冻结SHA后对这三个具体文本增量补审通过，保留当前字节。规划写窗仍关闭，后续不可由02自行改动proposal/design/三spec；此前1.2–6.1及3.4文字窗口现已结束，当前tasks整文件归07，02不能继续写入。
- `.codegraph/`、`PROJECT_CONTEXT.md`、`CURRENT_STATUS.md` 当前均不存在；不创建索引、不恢复旧Phase3文件，也不据旧P3材料代本change验收。
- 可恢复基线是该HEAD及最终源码SHA清单；不执行reset/clean，不覆盖用户数据。其他规划change `admin-managed-model-service-config` 未改。
- 最终实际源码/测试/契约清单为 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/f-41b0302f/source-manifest.json`：202文件，每项记录modified/new、SHA256和字节数，全部在批准文件范围内。独立前端输入与4829个构建产物另见 `b-1ff52cb7/source-manifest-build-input.json`、`build-manifest.json`；不能用仅archive HEAD的快照替代这些未提交实现。
- 自测输出仅本线程的 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/` 新子根；DEEPTUTOR_HOME、SYSTEM_ROOT、auth/grants、usage、plans、TEMP/TMP、pytest cache/basetemp均隔离。没有在主服务或06的BEFORE数据上运行测试。

## 已实现的行为

套餐、包和实际attempt共用私有SYSTEM_ROOT内的权威SQLite。模板与权益冻结版本，模型权限由当前有效套餐派生；保存/开通/升级/加包以原operation ID和digest幂等，修订CAS阻止并发旧预览覆盖。首次开通、递进差额D、原到期与周锚点、独立FIFO包及不结转规则均沿已批准规格。

点数采用百万分之一的整数最小单位，HTTP给JavaScript的是精确十进制整数字符串。一次attempt按互斥usage类别汇总后只向上舍入一次；普通总池和原周限联合预占，包补足U。结算只消费自己的hold，pending是held子集；旧周/旧期/升级前费率与来源保持，不把U当消耗或将周限当第二钱包。

每次实际provider/key/SDK调用前重查真实扣额账号、角色、套餐模型、费率与硬上界。标题、摘要、Reason/Brainstorm、CoWriter、memory、Partner/nested/backup、cron保持真实payer，资源owner和synthetic scope不能冒充管理员。无可靠计量的学生native/外CLI/远程agent或LLM搜索在副作用前拒绝；管理员维护单独审计。没有改任意网络行为的sandbox或承诺全域计费。

单管理员资格判断把完整且不同用户名的bootstrap管理员计入，拒绝再提升学生为第二逻辑管理员。`set_role`仍不将env bootstrap加载后写回JSON，不持久化bootstrap hash；无/不完整bootstrap、同名存储hash及既有降级/删除规则保持。该窄修没有重构身份JSON多进程写入或全局锁。

聊天、Partner/群、CoWriter、memory、手动建议刷新均保留原operation和断流正文；传输重发查询原执行，明确新操作才创建新ID。Partner同ID replay、attach、stop校验原payer与真实actor，防其他账号猜session取正文或取消原任务。失去worker lease后，两个恢复入口共用同一fence/CAS路径，保留未flush内容及原hold，不按时间退款或重发。SDK正文已返回但结算失败仍抛原错，正文只作为未完成内容保留。

桌面沿AdminShell、原Usage与ModelSelector呈现套餐和包。模板保存和开通/升级/加包的unknown保留原ID及提交快照，恢复时403/429/网络/本地存储故障不清原操作、不放开新经济提交；首次明确拒绝保留原语义。预览用服务器当前冻结T/D；GrantEditor区分当前派生模型与历史授权。held/pending不说成已耗尽，auth不可用有真正重试入口，ModelSelector支持Esc关闭归焦点。

## 实际复用

| 位置 | 复用内容 |
| --- | --- |
| 持久执行 | TurnApplicationService、SQLiteSessionStore、TurnEventJournal、RuntimeCoordinator、原submission/digest/fence与StreamEvent |
| 模型调用 | 原provider factory、PlanAttempt接入的实际SDK边界、原严格usage解析；diagnostic UsageTracker/token估算保持独立 |
| 身份与配置 | 原CurrentUser/user_context、scope路径、原管理权限依赖；不修改凭据owner推断helper |
| 页面与表单 | AdminShell、SettingsPageHeader、Button、Dialog/ConfirmDialog、Field、InlineAlert、inputClass/selectClass |
| 聊天与内容 | 原ModelSelector/useOutsideClick/useLingerExpand、PartnerComposer、AssistantActivity、Markdown及公式/代码渲染器、browserStorage |
| 字体与主题 | 原Geist/Lora及CJK回退与区域层级、原四主题；没有新增全局CSS或套餐字体体系 |

## 自测证据

以下数字是不同批次，有交集，不累加为总测试数。pytest使用真实06隔离解释器：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/runtime-baseline/venv-server/Scripts/python.exe`。HTTP/模型为离线受控fixture；SQLite、两个独立进程及已安装SDK是真实本机执行，不代表真实provider计量或03在线签收。

| 批次与范围 | 实际结果 | dev-selftest内证据 |
| --- | --- | --- |
| 主聊天/CoWriter/memory/cron/建议/账务/API初轮 | 275 passed | `r-9d7e6f39/pytest.log` |
| SDK结算失败正文、原操作恢复、money/API/memory/建议/worker_lost定向 | 198 passed | `r-e05f7c9f/pytest.log` |
| session迁移/再生成/标题/context/WS协议/契约导出 | 163 passed，4 warnings | `r-e83d24a9/pytest.log` |
| worker_lost双入口、lease/fence/CAS、真实SQLite触发器失败后重试 | 12 passed | `llm/recovery-470f5d9da053/pytest.log` |
| 多包FIFO/别的hold、升级保留、相等到期边界、三类瓶颈各双进程 | 22 passed | `h-48b61457/pytest.log`、`command.json` |
| 三协议非流/流式真实SQLite结算及pending二次故障、原异常保留 | 56 passed | `llm/903b5a07fbd54b629b261468ad94a347/physical-fault-stream.log` |
| 原native/key/wire provider受影响回归 | 70 passed | `llm/2b031f30fd9a4da7af59447a16380b8a/physical-fault-provider-regression.log` |
| Partner稳定ID/正文/跨账号/QR、完整call_wiring与setup guards | 151 passed | `a-f8f701f7/pytest.log` |
| bootstrap第二管理员负例、角色/normalization/bootstrap | 44 passed；修前新负例真实失败 | `a-f1e23b00/pytest.log`、`a-dbffbc4a/before.log` |
| 受影响identity/路径/batch/auth context/logout | 20 passed，1 warning | `a-036fe122/pytest.log` |
| server receipt真实故障→重启→管理员API恢复专项 | 103 passed | `h-0d9ec21e/pytest.log` |
| receipt最终受影响回归：全部plans/API/recovery/app与metrics/usage/key/wire/providers | 254 passed | `h-c5775411/pytest.log`、`command.json` |
| 前端完整Vitest，含资金unknown修复 | 154文件，692 passed | `w-c141ba50/vitest-verified.log` |
| 前端完整Node | 1314 passed | `w-c141ba50/node-all-r3.log` |
| typecheck / lint / architecture / i18n | typecheck通过；ESLint 0 errors、50 warnings；architecture通过；默认i18n及四语parity通过 | `w-c141ba50/` 各原始日志 |
| 最终schema→TypeScript契约及再次typecheck | 全部通过，4份生成结果纳SHA | `c-c1f5a414/`、`w-c141ba50/contracts-final.log`、`typecheck-contract-final.log` |
| 后端契约check/OpenSpec strict/diff check | 三者exit0；diff只有换行提示 | `f-41b0302f/checks.json`、各原始日志 |
| 独立真实Next生产构建与standalone包装 | exit0；1427个源码输入0漂移，4829个产物有SHA | `b-1ff52cb7/build.log`、`build-manifest.json`、`source-manifest-build-input.json` |

最新受影响Python回归为254项，旧批次数字按各自范围保留；完整前端与构建使用最后冻结的前端输入。构建使用已有锁定版本的941份物理复制依赖，未共享node_modules或构建cache，未安装package，未启动standalone服务。BUILD_ID为 `9LqBpJQffC-4l9VPFsFCk`，产物入口 `b-1ff52cb7/source/web/.next-dev-selftest/standalone/server.js`；本机Node24.20/npm12与项目文档建议Node22 LTS的差异保留，候选环境仍由06独立核对。

## 原操作证据核对入口

调用链为 `PlanAttempt.complete` → 严格 `normalize_plan_usage` → `PlanStore.save_server_receipt` 独立事务 → 原 `settle`。表 `attempt_receipts` 保存绑定原account/operation/execution/attempt/fence/wire、冻结费率及分摊proof的证据，trigger拒绝改写原body/proof；真实SDK request/response ID缺失时为null。出现不同证据会留下不可自动清除的conflicted标志，不能从第二份证据挑一个较小消费解除hold。`reconciliation_audit`记录管理员actor、receipt proof和实际结果，重复同一结果去重。

候选base URL和认证由01冻结后的06隔离wrapper提供；以下只描述本期API，不是主环境操作授权：

1. 先 `GET /api/plans/operations/{原operation_id}` 保留原结果/partial，再 `GET /api/plans/operations/{原operation_id}/settlement` 查看原attempt、held/consumed及当前财务状态。学生只能读本人操作；管理员核对不改变原业务回答的成功/失败状态。
2. 已确认是管理员时，`POST /api/plans/operations/{原operation_id}/reconcile`，body省略或 `{}`。不提交余额、消费数字、usage或外来evidence，不另建operation，不重发模型。
3. 该请求仅读取服务端已存receipt，按原fence/proof调用 `settle`；可靠0usage释放原来源hold，旧周消费只归旧周，到期释放归旧期失效。再次核对相同结果不双扣；仍运行的execution不提前报最终结算，原result/partial不覆盖。
4. 再查同一settlement及管理员同库的 `reconciliation_audit`。只有权威状态结清才能称已核对；receipt缺失仍返回pending及原hold，conflict为409，账故障为503，超U仍停表且不退hold。不得把HTTP失败或等待时长当成“没消费”。

没有服务端receipt时，本期接口没有人工解除入口。必须保留原operation/attempt并另行调查可信提供方证据；本期没有提供方日志拉取适配器或接受手工证据的后门，也没有真实出网核对授权。全库不可写时receipt也可能未持久化，不能保证自动恢复。该限制与无证据不退款的门禁保留，不伪造零usage或盲重发。

## 复跑入口

工作目录为本仓库。每轮新建官方输出根，不能复用主data或06的fixture-data；例如PowerShell：

```powershell
$devRun = 'C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/v-' + [guid]::NewGuid().ToString('N').Substring(0,8)
New-Item -ItemType Directory -Path $devRun,($devRun+'/t') | Out-Null
$env:DEEPTUTOR_HOME=$devRun
$env:TEMP=$devRun+'/t'
$env:TMP=$env:TEMP
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONPATH='C:/Users/yuqingxiang/Desktop/deeptutor'
rtk proxy C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/runtime-baseline/venv-server/Scripts/python.exe -m pytest tests/services/plans tests/api/test_plans.py tests/runtime/coordination/test_journal_recovery.py tests/app/test_turn_application_service.py -q -o "cache_dir=$devRun/c" --basetemp "$devRun/b"
rtk proxy C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/runtime-baseline/venv-server/Scripts/python.exe scripts/export_frontend_contracts.py --check
rtk proxy openspec validate plan-based-model-access-and-quotas --strict
```

完整末轮Python文件列表与真实argv以 `h-c5775411/command.json` 为准；前端精确命令、外置Node真实静态fixture、保留的失败和缓存路径见 `w-c141ba50/README.md`。独立构建仅可在 `b-1ff52cb7/source/web` 的对应隔离环境内复跑，不把主环境或源码web当产物目录。不要运行06 BEFORE专用 `network-guard.cjs` 到本轮测试，它会写原fixture-data；本轮没有这样复用。

## 原始失败、环境限制与证据边界

- 旧Windows私密文件断言将POSIX stat权限要求为0600，Windows返回0666；helper和该测试函数与HEAD逐字相等。该结果不等于实际Windows DACL公开，也不能伪称0600通过；候选SYSTEM_ROOT的实际ACL及同库共享由03/06另核。见 `h-48b61457/source-evidence.json` 及 `access/a-5c887795/pytest-raw.txt`。
- 原agent-loop部分流的metadata断言期待provider_transport>=1，当前及只读提取的HEAD原方法均出现同错，原失败保留。有效HEAD对照见 `llm/c2cf84eed0bd4043adaea6c621d714ca/baseline-method-three-phases.log`、`llm/3d28e3a6e80e4e80b0b6c57afa9e4330/baseline-warmed-phases.log`；早期无效整个module harness不作该结论证据。
- 严格i18n额外门禁仍因未改 `web/components/knowledge/KbIndexingRun.tsx:68` 两处 `s ·` 失败，固定HEAD同命令也失败。原始日志 `w-c141ba50/i18n-strict.log`、`i18n-strict-fixed-head.log`；默认check及en/zh/de/pl的4149用键/四语parity通过，未为追全绿扩修该文件。
- Python Ruff模块和binary未安装；未新装依赖，AST只能证明语法，不替代lint。ESLint另有真实执行结果。
- 宽Partners目录收集因未安装可选 `slack_sdk`、`telegram` 失败，见 `a-a43d4c26/pytest.log`；相关实际受影响文件已定向执行，未fake模块或skip新失败。
- 原setup并发偏好写用例曾丢probe_5，相关interface_settings/path_service与测试函数均HEAD等价；宽回归 `a-f2103ebd/pytest.log` 保留失败，单独重跑 `a-e2a9af24/pytest.log` 1 passed，`source-equivalence.json`保留方法依据。不改未批准的共享偏好writer，不称完全消除该竞争。
- QR旧失败已由06按既有声明仅在隔离venv补qrcode8.2，原用例随后151批次真实通过。原导入错误、before/after inventory、PNG/SVG与pip check见上级 `reports/server-env-qrcode-final.json`；不能继续把QR列为当前不可执行。此前mcp1.30.0、tzdata2026.5亦为真实依赖；不等于全部可选依赖已安装。
- 原legacy迁移测试的SQLite上下文只commit未close，Windows `os.replace`原始WinError32。当前及HEAD原方法同错，只给已批准测试补 `conn.close()`，163项通过，迁移源码未改。对照 `h-dcc111f8/`、`h-b9ded9af/close-0.log`、`close-1.log`。
- 早期过长GUID隔离路径触发WinError206，以及本次修复前的失败/超时、前端外置测试目录缺静态fixture等原日志均保留；采用允许根下短唯一子目录或完整复制实际fixture后复跑，没有修改Windows系统策略、换假SDK或删失败证据。

## 模型与部署门禁

当前严格文本meter只声明代码列出的精确OpenAI snapshots和Claude Sonnet4.5 snapshot；管理员维护audit与学生可售名单不同。Azure deployment别名不能证明实际模型硬上界，因此不向学生发布；没有新建attestation体系或查询真实账号模型。

U按完整模型输入硬上限与最终输出cap保守计算，并非短prompt的token精估。实际短答可能便宜，但余额仍不够预占；余额大于零不保证可发送。真实账号模型可用性、缓存/推理usage口径、真实SDK返回与费用仍待07提案及用户逐项授权校准。Claude snapshot的弃用/退出信息和官方来源由01记录在 `execution-management.md`，不能据文档声明认为本账号仍可用或自动换新模型。

全部收费worker必须共享可事务访问、受保护的同一SYSTEM_ROOT；本实现不承诺任意多主机各放一份SQLite仍有统一预算。rollback先停止收费，保留ledger、receipt和pending，不能退回旧版绕开门禁或清账。

未创建真实许可、未切付费模型、未发真实模型/搜索/MCP/OAuth请求、未跑质量集、未启动主服务。03的BEFORE fixture、02的HTTP stub与实际候选API是不同证据；真实桌面×主题/手机或真机、故障恢复界面及候选端到端由03在01冻结后独立完成。6.2–6.4不由02勾选。

## 自产临时目录保留

原自产目录精确resolved路径 `C:/Users/yuqingxiang/Desktop/deeptutor/.artifacts/02-plans` 已将13文件归档到 `dev-selftest/a-61923c75/owned-pre-runtime.zip`，CRC校验通过，SHA及源路径见该目录 `archive.json`。PowerShell原生单shell精确路径删除被自动审批审查拒绝，原文 `blocked by policy`，未给更具体原因；01已要求保留原目录与归档、不换工具绕过或重试删除。该清理门禁不作为账务或开发完成依据。

逐文件 `git check-ignore -v` 已确认13个文件均由 `.gitignore:271:*.sqlite3` 忽略，当前 `.artifacts` 不在Git变更候选中；不能据此删除其他ignored文件。

## 窗口与下一步

tasks中1.2–6.1勾选表示相应实现及列明的开发自测/交接已完成，不能理解为消除了上述基线失败、完成所有可选依赖或获得真实计量质量批准。6.2–6.4保持未勾选。

02交回源码、测试和开发文档窗口。请01按最终源码manifest冻结实际HEAD加未提交tracked/批准new文件；06再准备真实候选backend/frontend及隔离账号/账库，03用同条件桌面/四主题/必要手机与故障恢复界面独立验收并写自己的材料，04只在另获授权后处理Git。真实模型费用/请求数、正式启用和部署仍须单独批准；本稿不授权这些动作。

## 人民币基础增量（7.1–7.3，2026-10-15）

01按design SHA `b963a16c17d9baacc4de60424b9dcce549f3edbd27b3cbd97fcfe72bcd0bd512`及tasks SHA `13d16ca9e39d083944619b39d1a9e0e7bb7874fafc0f0c302592935fa5ec2b94`重开本轮源码窗口，02使用openspec-apply-change读取最新规划。开始时25/34项完成，7.1–7.3未勾；随后01将tasks整文件交07，02已回报release且从未写入本轮tasks，不代勾7.6或6.2–6.4。以下是实现与离线自测完成证据，由01/07衔接任务状态，03独立验收尚未完成。

### 实际行为与复用

- 套餐及包模板固定CNY，price保留null或非负十进制字符串、最多2位小数，不经float。空价和显式0不同，拒绝USD/null币种、负值、数值JSON、指数/非有限值、超精度和非ASCII数字；直接store入口也校验。原操作同ID幂等、digest与CAS继续生效，不做旧USD兼容/FX/重标。无需重置任何旧临时账。
- PlansWorkspace沿原Field固定“售价（元，选填）”，无币种输入；空价明确未设置。MyPlanSection原位置用五类中文费率与“点/百万Token”。router局部detail保留code/message并加error_code，现有ApiError.code接到套餐局部安全翻译；未知码不回显原始message。未改全局client、HTTP未知判定、未决操作快照、401/403/429同ID恢复或草稿保护。
- 诊断删除美元表、默认廉价模型和USD字段/别名，统一cost_cny/total_cost_cny十进制字符串或null。内部显式原生CNY报价须含精确provider/model/version及每百万Token率，完整互斥类别合计须等于prompt/completion；逐调用Decimal算术后累加，多模型/同名不同provider任一未知则合计未知，缓存和reasoning子集不重加。旧Tracker记录/组汇总/format/save/reset及CLI都一致，可信零和极小非零不误写0或免费。
- 缺帧、坏usage、记录异常及空文本不能保留已知小计冒充总额；原token/calls行为保留。LLMStats和UsageTracker仍是独立观察面，不相加。Perplexity的裸usage.cost不代表可信CNY，产品response、to_dict、工具metadata和JSON导出均为cost_cny:null，保留正文/token/搜索功能。
- 当前没有接入可信生产原生CNY价格源，因此实际未报价调用显示“人民币估算：未知（非供应商账单）”。正向报价算术仅为明确的非生产fixture，不是生产价格或真实账单验证；金额估算不进入点数结算。
- 实际复用Button/Dialog/Field及hint和aria关联、InlineAlert、SettingsPageHeader/inputClass、原details/网格布局、主题token和区域字体、现有API客户端、原pending/CAS恢复。无新CSS/字体/面板/Usage现金页；不把点数兑元，也不按上游分时优惠自动改学生扣点。

### 源码与构建清单

本次before封存291文件：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/cny-6d48a12c/before-manifest.json`及`before/`。当前HEAD/分支不变，无Git正式操作。

同目录`incremental-files.json`和`incremental.patch`为34文件的本轮增量；`source-manifest.json`为完整214个modified/new源码、测试、生成文件的SHA/字节数。`protected-source-checks.json`证明metrics/points/access/identity及搜索透传消费者未改，PlanStore除save_template外所有方法AST一致；`global-api-client-unchanged.json`证明全局client与HEAD文本一致。四契约均按标准生成/校验，实际只改openapi.json和generated/api.ts，turn-protocol两件无diff。

独立最终构建为`dev-selftest/b-c8f3d920/`：已有锁定依赖941份物理复制且逐package版本核验，无安装依赖。最终1427个输入对当前源码和构建副本SHA均0漂移，4834个输出有SHA。BUILD_ID `sy6Jm7MQwA-aVrI1-LEo4`；入口为该目录`source/web/.next-cny/standalone/server.js`。`build-r2.log`/`.exit`、`source-manifest-build-input.json`、`dependencies.json`和`build-manifest.json`是最终证据。首轮build.log及r1输入保留，不能用其旧locale代最终候选。未启动构建产物服务。

### 本轮实际自测

以下批次有交集，不相加。pytest使用06隔离venv，DEEPTUTOR_HOME/TEMP/TMP、账库及basetemp均在新的dev-selftest根。

| 检查 | 实际结果 | 原始证据（dev-selftest内） |
| --- | --- | --- |
| 最终全部plans/API/metrics/usage/core/stats/CLI/research/search受影响回归 | 344 passed | `cny-6d48a12c/final-python/pytest.log`、根command.json |
| 诊断正向CNY/未知/子集/分组/导出/重置专项 | 78 passed | `cny-6d48a12c/diag/r-e2a7b7c3/command.json`及pytest.log |
| 完整Vitest | 154文件、712 passed | `w-c518af2b/vitest.log`、`.exit` |
| 最终窄修后套餐/准入/页脚聚焦 | 4文件、44 passed | `w-c518af2b/vitest-focused-final.log`、`.exit` |
| 最终完整Node | 1317 passed | `w-c518af2b/node-all-r2.log`、`.exit`及node-compile-r2.log |
| contracts/typecheck/lint/i18n/architecture | 全部exit0；lint 0 errors、50既有warnings | `w-c518af2b/gates.json`及各原始日志 |
| Python契约check/OpenSpec strict/diff check | 全部exit0 | `cny-6d48a12c/checks/results.json`及原始日志 |
| 最终独立Next构建/standalone包装 | exit0，输入0漂移 | `b-c8f3d920/build-r2.log`、build-manifest.json |

自测复跑沿上述现有命令与前轮入口，每轮创建新隔离输出根。完整Python实际文件列表见根command.json（final-python合并backend/regression与诊断4文件）；前端完整Node外置编译后复制其实际读取的当前静态源码fixture，清单见`w-c518af2b/static-fixtures.json`，不是旧fixture替业务实现。新契约按Python exporter→Node generator顺序，不手改生成类型。

保留失败：完整Node首轮1315/1316，本轮新de文案formal Sie违反已有语言测试；已改原文案为项目du并最终1317/1317，不放宽测试。旧dist局部重跑读到过期locale的失败也保留，最终Node刷新当前静态输入后通过。诊断初轮系统Temp权限失败及shell包装转义错误日志保留，修正隔离basetemp/包装后复跑。此前strict i18n旧失败、50 warnings、Ruff不可用等边界不抹掉；本轮默认i18n/parity通过，未扩修无关源码。

一次标准tsc曾生成/覆盖ignored `C:/Users/yuqingxiang/Desktop/deeptutor/web/dist/node-tests`，未删除旧产物，未封存此前dist，无法逐文件区分旧覆盖/新创建；最终父验证已用外置`w-c518af2b/node-tests`。不清理或绕过此前自动审批拒绝的.artifacts目录。

### 剩余门禁与窗口释放

本轮没有真实Chrome/手机修改前后截图、字体计算样式、真机或在线候选API/模型验收；源码before、构建和fixture不能替代真实界面基线或03签收。无服务启动许可，02未擅起服务，已向01明确该证据缺口；请01冻结后由06提供隔离候选，再由03完成真实浏览器/集成证据，旧失败证据继续保留。

用户已批准新的JSON原生CNY价导入、版本预览保存和全局N点/元方向；07正在收敛具体契约，仍需01给出精确扩展文件窗口。本轮未写新导入API/价格库/N/按价换点，不新建临时硬编码价表或价格平台。国内7.4/7.5仍缺完整硬界/终帧等证据，strict meter/白名单原样，不以全deny或fixture宣称国内支持完成。7.6及6.2–6.4不由02签收。

02现交回本轮业务源码、测试及自身开发文档窗口；tasks早已单独交07。请01按上述214文件SHA冻结实际未提交实现，并协调下一步。没有主data/旧账删除、真实Key/API/搜索/模型/质量集、依赖改动、服务、Git或部署操作。

## JSON价目与换算规则增量（8.1–8.4，2026-10-15）

本节取代上一节关于“尚未接入保存价源”“待07规划/01扩展窗”的当前状态；此前记录继续作为历史证据保留。01在07规划释放、04确认官方main已是本feature祖先且无源差异后，批准02实施design第9节列明的价格/N、冻结绑定、管理员诊断与同页工作区，并补准协调恢复测试的真实目录/meter fixture对齐。02继续使用openspec-apply-change，未重写proposal/design/specs、01协调记录或03验收材料。

### 实际实现

- 原plans.sqlite3新增不可变price_versions、conversion_versions，两类版本分别CAS并共用原全局operation命名空间。BEGIN IMMEDIATE内先返回同ID/规范化摘要原结果，再核新head/目录；版本、结果一并提交，异常不落半版本。ready/draft由管理员明确选择，有阻塞不静默降级。draft推进保存修订但不替换current_ready；未设N可保存价，N不默认1，未确认版本不能供新模板引用。
- JSON请求保留原始字符串，由后端拒重复键、非有限值、秘密字段、超过1MiB/1000行或畸形内容。仅接受原生CNY/1M_tokens；供应商P最多18位整数/6位小数，不套套餐售价2位限制。五类逐项声明priced/included/not_applicable/unknown；未知条件留路径阻塞，不补零、不展平阶梯或未知模态。完整daily_bands校验时区、覆盖和半开时段；included/不适用必须有合同依据，互斥计量不另加推理子集。
- N为显式正ASCII整数字符串，最多18位；服务器规范化前导零。R由最高完整适用P的micro-CNY整数乘N生成，接口为精确整数字符串，不经Number/float。全零价可存ready，但不能发布收费模型/U=0。fixture的P_input=0.123456、P_cache=0.010001、P_output=0.200000、N=7产生R=864192/70007/1400000；usage=3/1/5时人民币0.000001380369元，点数总和一次ceil为10最小单位，未按类别舍入成11。
- 新模板models仅收profile_id/model_id，显式引用当前ready价格、当前N及两修订/预览digest；拒客户端raw rates/meter。服务器核实际严格meter并冻结价源、N、最大价依据、R和无秘密binding proof。新模板/开通/升级还要求来源处于半开生效范围；历史/未来ready可存，不能绕此门禁发布。旧无provenance模板不补假来源、不作新开通/升级或新attempt来源。
- 每个新attempt、出网前及学生候选共用冻结绑定核对，连接/profile/catalog ID/供应商真实型号/端点指纹/wire/meter发生变化即拒绝；同meter内mini换4o仍拒绝，Key轮换本身允许且每次重新准入。未发送hold沿原安全释放路径；已可能发送的attempt/receipt继续原proof。纯价/N更新、价源到期不改既有期T/W/G/R/N，也不阻止该期标准加包；原期新attempt只重核绑定及原权益，不查新发布head。
- PublicPlan/PublicModelRate、学生operation/partial/settlement/候选及RESULT/CLI使用显式白名单，学生只获公开模型身份、Token和点数，不回整份模板、P/N/URL/proof/配置或现金估算。attempt.snapshot仍只有period_id/week_index/entitlement_revision；原receipt的rate_proof覆盖整份私有来源，未改点数数学或receipt格式。
- 管理员真实应用调用可从同库已保存ready价源冻结cost_quote，无学生套餐、无N也能正向估算。逐调用区分cost_price_version和学生原R来源；只选调用时已保存且有效的版本，不用后来价给过去调用报价。明确flat/分时计费时点及互斥usage齐全时有金额；计费时点/完整usage不明仍null，多模型任一未知则总额未知，两个观察面不相加，保存新版本不回算旧记录。学生显式身份优先于admin billing context，缺身份同样不输出金额。
- 原/admin/plans增加同页整宽PricingWorkspace，JSON文件/文本、差异/来源/阻塞及完整规范化JSON核对、官方Dialog分别保存价格/N，返回原套餐草稿后只读派生率并另存模板。三个保存动作各有原ID/提交快照/session恢复和独立成功文案；unknown先查原操作，matching unknown后只重送原ID/原快照。恢复原记录失败锁经济提交并保留提示，401/403/429/本地存储或查询故障不盲换ID。没有新路由、CSS体系、字体、支付或自动同步。

### 复用与文件证据

价格版本复用PlanStore原事务、_repeat/_result/public_units，绑定复用_catalog_binding、admin目录解析及原严格meter，诊断复用CallMeasurement/UsageTracker/LLMStats。页面复用AdminShell、SettingsPageHeader、Button、Field、InlineAlert、Dialog、inputClass、browserStorage、原列表/details/网格和dirty离页保护。保持原主题与区域字体；JSON使用现有mono体系，普通内容/公式/代码渲染器没有全局CSS覆盖。

完整源码manifest为`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/p-81d6e4a9/source-manifest.json`：220文件（190 modified、30 new），HEAD仍为e2857e486ac1982ccd77537bbe14d7c275607053、分支不变。`before-manifest.json`及before/封存296文件；`incremental-files.json`/`incremental.patch`记录本轮37个源码/测试/契约增量。开发文档和tasks另列SHA，不将01同时更新的execution-management/qa-plan记作02修改。

`protected-checks.json`证明points.py、factory/provider_factory、identity及两份turn-protocol与本轮BEFORE字节一致，10个严格meter/normalizer/硬界函数AST一致。`planning-checks.json`证明proposal/design/specs未变。两份API契约由Python exporter→Node generator生成，只有openapi.json、generated/api.ts变化；没有手改生成物或借价目放宽SF/其他meter。

### 本轮最终开发验证

以下批次有交集，不累加；所有测试使用新的外置DEEPTUTOR_HOME/TEMP/TMP/缓存/SQLite，供应商为离线fixture。账务、应用代码、ASGI及SDK对象/SQLite是真实执行，但不是远程供应商或候选在线集成。

| 检查 | 最终结果 | 本轮p-81d6e4a9内证据 |
| --- | --- | --- |
| 全部plans/API/metrics/usage/core/stats/CLI/research/search和journal合并回归 | 453 passed，exit0 | final-c307ff95/command.json、pytest.log、pytest.exit |
| 同页工作区及原套餐/自身用量定向渲染 | 55 passed | web/final-7f64427d/vitest-targeted-frozen.log |
| 全量Vitest | 154文件、735 passed | web/final-7f64427d/vitest-full-web-cwd.log |
| 完整Node/外置tsc | 1319 passed，编译exit0；原1317全保留，新增2 | node-7862c783/commands.json、summary.json、test-name-delta.json |
| schema/生成契约、typecheck、lint、i18n、architecture | 全部通过；lint 0 errors/50既有warnings，套餐文件0 warnings；四语4206/4206用键 | web/final-7f64427d/verification-final.json及各原日志 |
| 后端契约/OpenSpec strict/diff check/Python AST | 全部exit0；AST仅语法，不替Ruff | checks/results.json、各原日志 |
| 独立Next构建、输入/产物SHA | exit0，1428输入0漂移，4829产物 | dev-selftest/b-8a91d023/build.log、build-manifest.json、input-checks.json |

旧49解析、216账务及96诊断正向批次均已被453统一覆盖。源码冻结后13个前端依赖文件与1342个Node输入0漂移，18个运行时实际读取的静态fixture均从当前源复制、SHA一致；未写web/dist。前端源冻结记录为web/final-7f64427d/source-frozen.json、release.json。

独立构建位于`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/b-8a91d023`，941份已安装依赖为原隔离runtime的物理复制，未安装依赖或共享构建缓存。1428个构建输入对当前源及副本均0漂移，4829个输出逐文件有SHA；BUILD_ID为`8HjipLKyoz3i8mr6opPvQ`，入口`source/web/.next-pricing/standalone/server.js`，未启动。Node24.20/npm12与项目建议Node22 LTS的既有差异继续由06核对，不据构建通过假定目标环境等价。

保留失败：早期参数化把1MiB原文塞入pytest ID导致Windows环境过长，已改短ID；旧fixture裸模型别名被既有strict meter拒绝，已对齐真实snapshot而非放宽meter，Azure学生负例仍0调用/0attempt；API包fixture在改kind后残留pricing_ref已清除。全Vitest第一轮外置config未改变cwd，导致原i18n/branding相对路径取错，已保留vitest-full.log并从web目录复跑。构建前核验首轮错误地要求锁文件全部跨平台optional包在本机存在，实际941已安装包与原隔离依赖一致、89个optional缺失也与来源一致，修正核验后继续原物理副本，未安装包。此前严格i18n旧失败、Ruff缺失、Windows权限及其他可选依赖等历史限制继续保留，不扩修无关源码。

### 复跑、门禁和交回

后端直接采用final-c307ff95/command.json的14个selectors，每轮另建短隔离根，不复用06/03数据。前端最终命令、cwd、静态fixture和冻结SHA分别见web/final-7f64427d及node-7862c783；Vitest/Node进程cwd必须是仓库web，外置config不替代cwd。构建只在对应独立副本运行node scripts/build.mjs，不在仓库web重建或启动服务。

本轮未获得或生成真实Chrome/手机修改前后截图、三桌面四主题计算样式、在线API/新后端接入/真机/学生试用/真实模型结果。06的独立3888文件BEFORE封存和既有浏览器fixture不等于本候选；请01冻结本220文件及最终构建后，协调06候选和03独立验收。源码before、组件/ASGI fixture和构建不能补签界面基线。

7.1–7.3、8.1–8.4仅表示本节明确范围的实现及开发验证；6.2–6.4、7.4–7.6、8.5仍未勾，不代03验收或用户参数批准。SF完整输出/隐藏推理硬界、原生usage及流终帧契约缺口保持，未以全deny或人工价目宣称国内strict meter完成。真实请求数/人民币硬预算、Key/模型切换、许可、质量集、部署、日常启用和Git仍另批。

02交回业务源码、测试及自身开发文档窗口，主动通知01并提供本节复跑入口。未修改主data、06/03运行账、目录凭据或依赖/锁文件，未起服务、出网模型、stage/commit/push或部署。

## WebSocket 辅助 LLM 门禁修复（2026-10-24）

03 复核发现 `/ws/questions/generate` 与 `/ws/questions/judge` 可在 WebSocket 认证后直接沿用管理员全局 LLM 配置，绕过普通用户的套餐模型选择与出网计量边界。本次仅在获准的两个 router、最小共享 gate 和对应 API 测试范围内修复：`_llm_ws_gate.llm_ws_billing_scope` 先绑定 `capture_billing_identity`/`billing_scope`，普通用户再通过 `allowed_llm_options`、`apply_allowed_llm_selection` 与 `activate_llm_selection` 解析当前套餐模型；管理员继续使用全局配置。门禁失败在 question task/output 路径、judge `started` 帧及 provider 前返回，现有 instrumented provider/PlanAttempt 负责额度预占与实际计量。

实现文件：`deeptutor/api/routers/_llm_ws_gate.py`、`deeptutor/api/routers/question.py`、`deeptutor/api/routers/quiz_judge.py`。测试文件：`tests/api/test_ws_auxiliary_plan_gate.py`、`tests/api/routers/test_quiz_judge_unit.py`、`tests/api/test_question_router.py` 与 `tests/api/test_websocket_routing.py`。隔离运行结果：上述新增门禁、question、quiz judge 与 routing 全套合计 **69 passed in 3.66s，exit 0**；实际命令与原始结果以仓外 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/ws-aux-gates-fix-20261024/report.md` 及 `pytest-rerun.log`/`pytest-rerun.exit` 为准。`git diff --check` 通过。测试使用仓外 TEMP/TMP 和现有本地 settings，未调用真实 provider/model/key/API，未启动服务，未修改 Docker、依赖、Git 或用户数据。03 独立复验报告：`C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-62-ws-aux-reverify-20261024/report.md`。

## Strict meter 缺口修复与独立复验（2026-10-24）

02 在独占源码窗口只修改 `deeptutor/services/llm/metrics.py`、`tests/services/llm/test_metrics.py` 和 `tests/services/plans/test_points.py`。strict normalizer 拒绝未定义的非 canonical 缓存/推理别名及嵌套缓存别名；无效流帧不作为最终 usage，缺完整终帧继续保持 pending。新增跨 attempt fixture 验证错误 fence 返回 `attempt_fenced`、跨 attempt receipt 返回 `receipt_conflict`，不串账且 hold 守恒。

02 自测为 metrics+points 67、call wiring+attempts 89、pricing 64 passed；03 独立复验为 metrics 22、call wiring 78、attempts 11、points 45、pricing 64，合计 **220 passed / 0 failed**，独立 probe 通过。报告分别见 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/meter-gap-fix-20261024/` 与 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/qa-meter-reverify-20261024/`。

该结果只证明离线 strict meter/receipt 范围；真实 SiliconFlow 0731 usage、计费硬界和流式终帧仍未验证，OpenSpec 7.4/7.5/7.6 不勾选。源码窗口已释放，未提交、未推送、未部署。

## 2026-10-31 ChatWorkspace v1.7 冲突清理

线上候选构建在 `web/features/chat/components/ChatWorkspace.tsx:2932-2945` 发现残留 Git 冲突标记。02 只读扫描全仓后确认该处是唯一真实冲突块；其他匹配到的 `=======` 均为源码分隔线，不是冲突标记。

- 选择保留 upstream 已合入的 `queueWhileStreaming`、`QueuedMessages` `inputFooter` 和 starter 仅预填语义。
- 选择保留本地 `PlanAdmissionStatus`，继续显示 operation admission/套餐计量状态。
- 删除冲突标记和冲突注释；未引入 UI 设计、字体、主题或组件改造。
- OpenSpec 任务状态未修改；6.2、6.3、7.4–7.6、8.5 仍由对应角色独立验收或后续窗口处理。

验证：精确冲突标记扫描无结果；`git diff --check` 通过；静态断言确认三个关键路径存在。`web/node_modules` 当前缺少 `typescript` 与 `vitest`，因此 `npm run typecheck` 和 ChatWorkspace 单测未能启动，未以失败环境结果代替类型或浏览器验收。

## 2026-10-31 PartnerChat 最小导入修复

部署构建暴露 `web/components/partners/PartnerChat.tsx:95` 使用 `recomputeAnswerContent` 却未导入。02 核对 `web/lib/stream.ts` 的实际导出后，仅补充同一命名导入，保留 receipt 的 `partial/events` 重算路径和现有 `shouldAppendEventContent` 行为；未重构 PartnerChat 或改变回执语义。

验证：`git diff --check` 通过；静态符号扫描确认导入、导出和调用点一致。`npm run typecheck` 仍受当前 `web/node_modules/typescript/bin/tsc` 缺失阻断，未将环境缺依赖误报为类型通过。未修改 `tasks.md`，未执行 Git、部署或真实 API/模型验证。

## 国内构建源接入与远端探测（2026-10-31）

本窗口只处理构建期依赖源，目标是缓解 Dockerfile 中 Debian `apt-get update` 卡住，同时保留可覆盖和官方回退路径。修改文件仅为 `Dockerfile`、`Dockerfile.runner` 与本交接文档；未修改 `tasks.md`、proposal/design/specs、运行数据或依赖版本。

### 已写入的构建配置

- `Dockerfile` 顶部新增可覆盖的 build args：`APT_MIRROR`/`APT_FALLBACK`、`PIP_INDEX_URL`/`PIP_INDEX_FALLBACK`、`NPM_REGISTRY`/`NPM_REGISTRY_FALLBACK`。默认分别为阿里云 Debian/PyPI、npmmirror，回退为 `deb.debian.org`、`pypi.org`、`registry.npmjs.org`。
- frontend builder 的 `npm ci` 使用 `--registry` 先试 npmmirror，失败后完整重试官方源；保留 `fetch-timeout=600000`、`fetch-retries=5`，并设置 `replace-registry-host=always`，不改写 `web/package-lock.json` 的 integrity/resolved 内容。
- Python base、production、development 以及 `Dockerfile.runner` 的构建期 APT 均先把 `debian.sources` 的 `deb.debian.org` 主机替换为 `APT_MIRROR`，以 `Acquire::Retries=3` 完整执行 update/install；事务失败时恢复官方主机并用同一重试参数重新执行，成功后清理 `/var/lib/apt/lists/*` 与临时备份。保留 Rust 下载的 HTTPS 与 TLS 参数。
- Python 依赖安装先使用 `PIP_INDEX_URL`，失败后用 `PIP_INDEX_FALLBACK` 完整重试；继续沿用现有 `PIP_NO_CACHE_DIR=1`/`--no-cache-dir`，未把镜像写入运行时环境。

### 远端只读证据

验证主机为 `ubuntu@106.53.123.54`（Ubuntu 24.04，`amd64`），命令为 BatchMode SSH 后执行只读 `curl`，没有写远端文件、构建镜像或启动服务。

| 类别 | 实测 URL | 结果 |
| --- | --- | --- |
| APT 主仓 | `https://mirrors.aliyun.com/debian/dists/bookworm/InRelease` | HTTP 200，151075 bytes，约 0.053s |
| APT 安全仓 | `https://mirrors.aliyun.com/debian-security/dists/bookworm-security/InRelease` | HTTP 200，34770 bytes，约 0.038s |
| APT 对照 | `https://mirrors.tuna.tsinghua.edu.cn/debian{,-security}/dists/bookworm{,-security}/InRelease` | HTTP 200；约 0.271–0.415s，较阿里云慢 |
| PyPI | `https://mirrors.aliyun.com/pypi/simple/{pyyaml,pydantic,openai,mcp}/` | 四项复探 HTTP 200；约 0.048–0.091s。`mcp` 首次探测出现一次 curl 格式错误，重复请求 HTTP 200、37517 bytes |
| npm 锁定版本 | `https://registry.npmmirror.com/{typescript/5.9.3,next/16.2.3,react/19.2.3,react-dom/19.2.3,@types/node/25.0.3}` | 五项 HTTP 200；约 0.048–0.153s，版本与当前 `web/package-lock.json` 一致 |

官方 Debian 对照请求也返回 HTTP 200，但 bookworm/security 约 3.27s/1.15s；官方 npm `typescript` 对照约 1.26s。选择镜像只依据该远端当次延迟和可达性，未据此宣称完整依赖安装或生产可用性。

### 明确未改项与边界

- `requirements/*.txt`、`requirements.txt`、`pyproject.toml` 未加入全局 index 配置；`web/package-lock.json` 的 `resolved` URL 未批量改写，锁文件和完整性校验保持原样。
- `Dockerfile` 运行时按需安装缺失 CLI 的 `apt-get update` 路径未改；`Dockerfile.runner` 中注释掉的 LibreOffice 可选块未改。它们不属于本次已授权的构建期卡顿修复。
- 文档/脚本中的 `https://sh.rustup.rs`、GitHub clone/API、Docker 基础镜像 registry 和用户配置中的 provider/local URL 未替换；这些来源不是当前依赖安装入口，且本窗口没有对其做兼容性实测。
- 没有硬编码密钥、切换付费模型、创建真实许可、运行质量集、部署或执行 Git 操作。

### 自测与复跑

- `git diff --check`：通过。
- 远端探测原始命令和响应已记录在仓外 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/dev-selftest/source-mirror-20261031/`。
- 当前电脑没有 `docker` 命令，因此未执行本地 Docker build；也未在远端执行完整构建、`apt install`、`pip install` 或 `npm ci`。下一次构建可直接使用默认镜像，或以 `--build-arg APT_MIRROR=...`、`PIP_INDEX_URL=...`、`NPM_REGISTRY=...` 覆盖，并在失败时自动重试官方源。

本节是 02 的构建配置与开发自测交接，不代 03 的浏览器/独立验收，也不改变 6.2、6.3、7.4–7.6、8.5 的任务状态。

## Rustup 国内镜像回退修复（2026-10-31）

05 专项 Debug 证明此前 Dockerfile:140 的 `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y` 是 06 构建唯一的外部下载阻塞；`Dockerfile.runner` 没有 Rustup 安装点。本次新增修复仍只触及 `Dockerfile` 与本交接文档，未修改 `Dockerfile.runner`、依赖/锁文件、`tasks.md`、运行数据或 Git。

### 配置与流程

- 顶层新增可覆盖 build args：
  - `RUSTUP_INSTALL_URL=https://mirrors.ustc.edu.cn/misc/rustup-install.sh`
  - `RUSTUP_DIST_SERVER=https://mirrors.ustc.edu.cn/rust-static`
  - `RUSTUP_UPDATE_ROOT=https://mirrors.ustc.edu.cn/rust-static/rustup`
  - `RUSTUP_FALLBACK_INSTALL_URL=https://sh.rustup.rs`
- 仅 `python-base` stage 重新声明这些参数。安装块先用 `curl --fail --location --silent --show-error --retry 3 --retry-all-errors --connect-timeout 15 --max-time 600` 将镜像脚本下载到 `/tmp/rustup-install.sh`，以镜像 `RUSTUP_DIST_SERVER`/`RUSTUP_UPDATE_ROOT` 执行 `sh ... -y`。
- 镜像下载或安装失败时删除临时脚本，`unset RUSTUP_DIST_SERVER RUSTUP_UPDATE_ROOT`，用同一 HTTPS/重试/超时策略下载 `RUSTUP_FALLBACK_INSTALL_URL` 并执行；`trap ... 0` 确保成功和失败路径都清理临时文件。没有继续使用 `curl | sh`，避免下载错误被管道末端状态掩盖。

### 05 只读证据

05 报告 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/debug-rustup-20261031/report.json` 记录：科大安装脚本 HTTP 200/29915 bytes、stable dist HTTP 200/921460 bytes、update HTTP 200/40 bytes、`rustup-init` HTTP 200/21139856 bytes；清华 dist/update 可达，但猜测的 `rustup-init.sh` 路径 HTTP 404，因此没有选作安装脚本入口。官方脚本本机 HTTP 200，但 06 远端原始构建曾在官方首次下载无活动。

### 自测与限制

- Git Bash `sh -n` 对 Rustup fallback shell 块通过（exit 0），确认 `trap 0`、条件回退和 `unset` 语法可解析。
- `git diff --check` 与静态断言通过；OpenSpec instructions 仍为 33/39，未勾选任何任务。
- 未在本机或远端执行 Docker build、完整 rustup toolchain 安装、Cargo crates.io 下载或官方回退实跑；这些仍由 06/03 后续窗口独立验证。镜像端点的公开可达性不等同于部署主机完整构建成功。

本节仅交回 02 的构建修复与复跑入口，不代 03 验收，不声明真实模型/API/许可或生产构建通过。

## 2026-11-12 官方v1.7.2同步兼容修复交接

02按01唯一源码窗口完成现有合并树修复，继续既有实现。固定product为 `a61616fca70332551622c9baf928f16fafb4f5ba`，upstream为 `60fb3bdfddb30b7740c7ce3bd9b28d908f2af6db`，base为 `1ea7df155447f4caf0e3abc86b3ff5395479cd4a`；分支 `sync/upstream-v1.7.2-20261112`。原20个冲突文件的真实标记已清理，未stage；index仍保留原冲突stage，供04固定候选merge SHA。没有创建提交、推送、移动引用或部署。

完整中文报告、准确命令/环境、全部失败及后续复跑、逐文件前后SHA与构建manifest位于 `C:/Users/yuqingxiang/.codex/artifacts/deeptutor-plan-quotas/upstream-sync-20261112/dev/`：`report.md/json`、`source-manifest.json`、`build-manifest.json`、`final-check.json`。编辑前真实冲突树封存在 `baseline/` 与 `baseline-manifest.json`；实际范围及后续明确授权见 `scope.md`、`api-scope.md`、`llm-scope.md`、`web-scope.md`。不把上游838文件的自动合并算作02本轮编写。

### 最终实现与复用

- 保留精确可信CNY quote、套餐冻结率/价格版本/N、模型准入、账号与operation/attempt/receipt归属，以及未知usage/成本语义。OpenAI缓存参数重试保留每次物理调用计量与PermissionError直通；Claude不透明SDK仅可信管理员维护调用并记录opaque audit，学生在SDK副作用前拒绝。
- task-model helper绑定完整scoped配置，构造及每次stream核对可信payer、有效账号和套餐模型，拒绝跨账号复用与权限错误回退。reasoning恢复继续复用官方host/recovery和现有物理meter；真实隔离PlanStore+fake SDK回归验证恢复max_tokens重新预占，不另造双重预占链。
- knowledge继续学生脱敏与异常直通；visual assets复用原版store/解析器及官方线性索引，保留递归提图、精确相对路径和provenance；RAG工具保留中英文、page_reference与scoped text拒绝。
- API装配复用官方RouterLoader/module mount，清除自动合并留下的重复逐路由注册，本地plans/courses仍以learning鉴权单次挂载。router index和前端OpenAPI/类型均由原后端与原生成器生成，未手工择边；turn-protocol schema无语义变化，generated文件只被生成器规范行尾。
- OAuth helper在所有副作用前复用管理员gate，保留partner拒绝与管理员原功能。session executor只移除过时第二实参，恢复失败正文/turn收尾。cron移除废弃导入及仅服务该逻辑的收集、改现有单参helper；该项明确是“同步核查中发现的既有产品缺陷”，三方证据 `api-cron-integration-evidence.json`，不是官方merge引入。
- Web复用原版语言组件、SettingsStore账号ownership fence、ChatStateAdapter原请求/replacement协议、ChatComposer草稿/排队链。保留admission、queue/inputFooter、starter仅预填；恢复未确认submission时重放原wire及原operation，显式regenerate新operation；切换账号拒绝迟到管理写入。没有新增界面、主题、字体或全局CSS，Markdown/公式/代码沿既有渲染能力。
- core保留course_study与官方creator及工具共同注册，teacher保留中文教学原则并接入官方不靠文字格式泄露练习关键细节约束；Docker保留国内源及官方fallback、Node22.23.4、运行HOME与两条production安装路径的ffmpeg。

### 开发自测与未决结果

已通过root 62项、套餐/turn/契约635项、API/身份422项、OAuth直接131项、cron 8项、最后全新隔离home的LLM 203项；完整结果见对应报告。Web相关Vitest225项、兼容22项、排队/草稿26项、最后fixture修正后设置30项、Node编译与33项通过，最终typecheck通过。各批次有交集，不相加。`node scripts/build.mjs` exit0，Next16.2.3生成49静态页及完整standalone；构建后记录1709项tracked Web输入与5238项输出SHA，没有另行取得全部输入的构建前逐字节快照；没有启动服务。

契约导出、generated check、i18n parity通过；限定13文件ESLint exit0、0 errors/1个SettingsStore稳定回调依赖warning。全局i18n audit仍exit1：vi/tr/ja/pt各缺相同201 used keys，中文4717/4717缺词0。固定HEAD/官方对象同等审计、201条逐key归因及中文使用面见 `i18n-gap-report.md/json`；本轮新增缺词0，上游四locale未丢翻译。01决定本轮不扩804条非中文补译、不放宽检查；该结果不阻止本地候选merge，但不能声明全语种完工或生产质量。中文真实浏览器面由03核验。

RAG受限集合65 passed/2 skipped/1明确deselected；被排除的managed-KB symlink用例在Windows因WinError1314未获通过，需合适环境补验。旧collection初始化、Temp ACL、Windows长路径、fixture权限/旧grant、generated冲突、typecheck、queue、cron6/1等失败均保留，根报告逐项给归因与后续结果，不覆盖或伪装通过。

### 隔离复跑、Git例外与窗口释放

`reproduce.md` 提供可直接执行的全新仓外 `DEEPTUTOR_HOME/TEMP/TMP/--basetemp`、`DEEPTUTOR_IGNORE_PROCESS_ENV_OVERRIDES=1` 与项目原生 `init_user_directories()` 默认初始化；只使用合成fixture，不复制真实data/settings。`run-root-regressions.py`、`run-api-regressions.py`、`run-llm-tests.py`和各报告给准确argv、独立label与日志入口，供03在同等条件独立复验。

一次普通git status刷新了index stat缓存，二进制SHA由 `de94462a0eda636fdc0eb54749592bd3d2c61f41b83e295aee19fe2a9dd1d9d2` 变为 `1d758d56e17b4ee5ac7442fdef96d772811f539323c60102416679aff7eb75a6`。`index-refresh-audit.json`证明4673个stage-0条目的blob/mode与原AUTO_MERGE完全相同，60个unmerged stage与04快照精确一致，HEAD/MERGE_HEAD未变；没有暂存修复。不回写index字节；后续只读Git禁optional locks，04接手按该审计识别缓存刷新。

OpenSpec保持33/39，6.2、6.3、7.4、7.5、7.6、8.5未勾，`quality_approved=false`。proposal/design/specs/tasks/git-review及依赖package/lock的保护哈希见final-check。01独占更新的execution-management第55节由04一并纳入候选，02未编辑。

02完成本轮开发自测与交接后释放源码/测试及这两份开发文档窗口，主动通知新01。后续04先在sync分支固定候选merge SHA，03冻结独立验收，通过后产品分支才ff-only。真实PC/手机同条件前后截图、真实模型/API/费用/许可、质量集、Docker镜像构建和部署没有执行；不以fixture或build结果代替在线签收。
