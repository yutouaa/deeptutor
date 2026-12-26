# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> 语言约定：与用户的沟通、新写的文档、注释说明、提交信息一律使用中文；代码标识符、命令、文件路径保持原样。

## 仓库概览

这是 DeepTutor 学习伴侣的一个 fork（`origin` = yutouaa/deeptutor，`upstream` = HKUDS/DeepTutor）：Python 3.11–3.14 的 FastAPI 后端（`deeptutor/`）、Typer 命令行（`deeptutor_cli/`）、Next.js 16 / React 19 的 Web 前端（`web/`）。该 fork 增加了完整中文本地化、多用户管理、套餐与额度计费，以及面向邀请制付费内测的学生版（账号类型 `student`）；这些都已在 `develop` 上。并定期合并上游发布（`sync/upstream-*` 分支、`openspec/changes/sync-upstream-*`）。

`AGENTS.md` 里有 capability / tool 清单和 CLI 用法，可以读，但已有偏差：SDK 门面是 `deeptutor/app/facade.py`（不存在 `deeptutor/app.py`）；`emit_capability_result()` 在 `deeptutor/agents/_shared/capability_result.py`；`audio_overview` 是已注册的 capability，但 AGENTS.md 没列（见 `deeptutor/runtime/bootstrap/builtin_capabilities.py`）。

## 常用命令

安装：`pip install -e ".[all]"` 与 `cd web && npm ci`。`deeptutor start --dev` 同时启动后端（`:8001`）和 Next.js（`:3782`）；`deeptutor serve --port 8001` 只启动后端。

### 后端

```bash
pytest -q tests deeptutor/learning/tests          # 完整测试，与 CI 一致
pytest tests/services/plans/test_x.py::test_name -q   # 单个测试
ruff check . && ruff format --check .             # CI 固定 ruff 0.16.0，行宽 100
lint-imports && python scripts/check_architecture.py  # 分层边界（见下文）
pre-commit run --all-files
```

- pytest 带 `--strict-markers` 与 `--import-mode=importlib`。可用 marker：`integration`、`redis_integration`（需要 `DEEPTUTOR_TEST_REDIS_URL`）、`real_llm_resolver`。
- CI 在跑测试前会生成 `data/user/settings/main.yaml`，并把 `tests/fixtures/ci_model_catalog.json` 复制为 `data/user/settings/model_catalog.json`；干净检出的仓库可能需要同样的准备。
- 本机（Windows）系统 Python 没装 pytest，可用 `.venv-06\Scripts\python.exe -m pytest`（该环境没有 ruff）。pytest 默认的 `%TEMP%` basetemp 会报 `PermissionError`，需要加 `--basetemp=<目录> -p no:cacheprovider`。**basetemp 必须是短路径**（如 `C:/dt/x`）：路径过深会触发 Windows MAX_PATH，出现 `WinError 206` / `FileNotFoundError`，看起来像大面积测试失败（实测能把 400 多个失败降到 100 多个）。
- 本机基线不是全绿：缺 Slack/Telegram SDK（partners 测试收集失败）、`pywin32`（MinerU 进程生命周期测试）、部分 Windows 多进程 SQLite 用例本身不稳定，合计约 110 个失败。判断改动是否引入回归时，在同一环境下对比改动前后的失败集合，不要看绝对数；`pytest-xdist` 在这里会内部崩溃，不要用 `-n`，需要并行时按目录手动分片。
- 并行手动分片时，不要同时跑太多个 pytest 进程：14 个进程并发会把耗时拉长到原来的 3–4 倍。

### 持续集成（进 `develop` 的 PR）

`.github/workflows/student-guard.yml` 对每个进 `develop` 的 PR 和每次推送到 `develop` 跑三个任务：`backend`（分层检查 import-linter 加 `check_architecture.py`、本 fork 自己代码的 ruff、学生、套餐、计量、会话、运行时、接口、阅读扩展、伙伴这几组 pytest，Python 3.11）、`web`（`contracts:check`、`architecture:check`、`typecheck`、`i18n:parity`、`npm run lint`、节点测试、`vitest --maxWorkers=2 --retry=1`）、`web-build`（`npm run build`）。另有独立的 `.github/workflows/student-e2e.yml`（同样对每个进 `develop` 的 PR 和每次推送）：用真浏览器点学生和管理员的主流程，后端和前端是真的、模型是模拟中转站，约 12 分钟；本机怎么跑见 `web/e2e/student/README.md`（`npm run e2e:student:build` 之后 `npm run e2e:student`）。`modules.yml`（wheel-lifecycle）和 `docs.yml`（content-checks）仍只对各自的路径触发；`PR Auto-Labeler`、`Site Dispatch` 一直是 `startup_failure`，不用管。

下面这些在 `develop` 上本来就是红的，没有放进上面的任务，各是一项单独的清理，不要让它们挡住学生版的 PR：整个仓库的 `ruff check` / `ruff format --check`（本 fork 自己的代码那份清单在 backend 任务里已守住，上游文件的红不去改）、`npm run i18n:audit`、`npm run perf:check` 里的 co-writer 两条路由（超预算；聊天页和根外壳已经压进预算，由 `web-build` 里的 `--only=/chat,/chat/[sessionId]` 一步守着）、`tests/i18n`。

`npm run lint` 里 `react-hooks/set-state-in-effect` 是错误：effect 里调用一个在第一个 `await` 之前就设置状态的函数会让 CI 挂。先取数、在 `.then(...)` 里设状态；读地址参数用 `useSearchParams` 加 `<Suspense>`。

### 前端（`web/`）

```bash
npm run check:fast     # contracts:check、architecture:check、typecheck、test:node、test:unit、lint、i18n:check
npm run check          # check:fast + build + 路由体积预算检查（CI 实际执行）
npx vitest run tests/foo.spec.tsx                 # 单个 vitest 用例文件
```

- 本机全量跑 vitest 要加 `--maxWorkers=4`（`npx vitest run --maxWorkers=4`）：默认并发下每次都有 10 多个无关用例因超时随机失败，且每次不同；限制后 869 个全部通过。判断失败是否真实：单独重跑该文件，单独能过就是并发超时。
- 全新检出的 worktree 里 `npm run contracts:check` 会误报“过期”，因为 Windows 检出把生成文件换成了 CRLF；以 `npm run contracts:generate` 后 `git diff --ignore-space-at-eol` 为空为准。
- 两套测试运行器并存。`tests/*.spec.ts(x)` 走 vitest（jsdom）；`tests/*.test.ts` 先用 `tsc -p tsconfig.node-tests.json` 编译到 `dist/node-tests/`，再用 `node:test` 运行，`npm run test:node` 会跑全部。单个文件：先编译，再执行 `node -r ./scripts/register-node-test-aliases.cjs --test dist/node-tests/tests/foo.test.js`。
- **接口契约以后端为准。** 修改 pydantic 契约（`deeptutor/api/contracts/`）后，先运行 `python scripts/export_frontend_contracts.py`，再在 `web/` 下运行 `npm run contracts:generate`。不要手改 `web/contracts/schema/` 和 `web/contracts/generated/`，CI 会检查漂移。
- 界面文案在 `web/locales/{de,en,fr,pl,uk,zh}`，`npm run i18n:check` 校验各语言对齐。后端提示词按语言放在 `deeptutor/capabilities/prompts/{en,zh}` 的 YAML 中；`tests/i18n/` 负责守住后端消息与内部提示词。

## 架构

### 一轮对话（turn）的流转

CLI、WebSocket（`api/routers/unified_ws.py`）和 Python SDK 都先进入 `TurnApplicationService`（`deeptutor/app/service.py`），由它持久化本轮、协调并支持事件回放（`services/session/turns/{request_preparer,executor,lifecycle}.py`，存储在 `services/session/sqlite_store.py`）。它把组装好的 `UnifiedContext` 交给 `TurnEngine`（`runtime/turn_engine.py`）→ `ChatOrchestrator`（`runtime/orchestrator.py`）→ 选中的 capability，capability 通过每轮独立的 `StreamBus` 输出 `StreamEvent`。跨 worker 协调（租约、事件日志、崩溃恢复）在 `runtime/coordination/`，有内存与 Redis 两种实现；系统支持多 worker（CI 有四 worker 浏览器验收任务），所以 turn 状态不能只存在单个进程里。回答一落库，这段对话就放开（`coordinator.free_session`），学生可以马上接着问；上一轮起标题、结算这些收尾还在后面跑，新写的收尾步骤不能假定同一段对话里只有自己。掌握度的回合要到收尾完才放。

capability 在 `runtime/bootstrap/builtin_capabilities.py` 里按类路径注册，tool 在 `tools/builtin/`；两个注册表都是惰性导入，CI 还会断言导入 tool registry 不会带出 `deeptutor.agents.chat.agentic_pipeline`。重量级导入请放在函数内部。

### 强制分层

`core`（只放值对象与协议）← 领域/运行时包（`runtime`、`services`、`agents`、`capabilities`、`knowledge`、`multi_user` 等）← `app`（门面）← `api`（适配层）。`core` 不得导入 `app`/`api`/`runtime`/`services`；领域代码不得导入 `api` 或 `app`；`app` 不得导入 `api`。这条规则被检查两次：`.importlinter`，以及 `scripts/check_architecture.py`——后者解析 AST，因此函数内部的导入也会被抓到，把导入推迟到函数里并不能绕过。Web 端用 dependency-cruiser（`web/.dependency-cruiser.cjs`）做对应约束：`contracts/` 是叶子；`shared/` 与 `lib/` 不依赖 UI；`features/*/{model,store,transport}` 不导入 `app/components/context`；不得导入 `page.tsx`；不允许循环依赖。

### 运行时目录与设置

状态都在运行时目录（`DEEPTUTOR_HOME`，或 `--home`，否则为当前目录）下：设置在 `data/user/settings/*.json`；项目根目录的 `.env` 会被有意忽略。`data/` 已被 git 忽略（任何一层叫 `data` 的目录都算，网页路由 `web/app/(admin)/admin/data/` 靠 `.gitignore` 里的例外才提交得上来）。目录布局见 `deeptutor/multi_user/paths.py`：`data/user` 是管理员工作区，`data/users/<uid>` 是每个用户一份，`data/partners/<id>` 是伙伴（合成用户），`data/system` 存账号、授权、审计和各 owner 的密钥（不会挂载进沙箱 runner）。路径一律通过 `multi_user.paths` / `PathService` 解析，不要硬编码 `data/`。

一轮提问会把同几个小文件、同几条路径读几十到几百遍，很多人同时提问时这些重复会把所有人的出字一起拖慢，所以热路径上有几处缓存，改动时别绕开：账号表、模型目录、技能说明、插件发现按文件签名缓存（`utils/read_cache.py`，存的对象会原样交给每个读取者，要么不可变，要么取出后自己复制）；工作区目录建过一次后只检查还在不在（`ensure_scope_workspace`），`PathService.ensure_all_directories` 多建一个目录，就要同步加进 `standard_directories()`；根目录用 `runtime/home.py` 的 `resolve_once` 解析。`subscribe_turn` 在回合有人跑着的时候隔几秒才核对一次库，回合事件攒 0.25–1 秒成批落库：需要「刚发生的事件」的代码听事件流，不要去读库。方案见 `openspec/changes/web-speed-and-capacity/`。

### 多用户

`deeptutor/multi_user/` 里有当前用户的 `ContextVar`（认证关闭时 `get_current_user()` 回落为本地管理员）、每用户工作区，以及模型、知识库、技能、伙伴、工具、书籍的授权/访问模块。`tests/conftest.py` 有 autouse 守卫：测试若写入真实的 `data/system/user-secrets`、`user-mcp`、`user-cli-apps` 目录会直接失败，并且会阻止旧版 `multi-user/` 目录迁移；凡是触及账号级状态的测试，都要把 `paths.SYSTEM_ROOT` 和 `paths.ADMIN_WORKSPACE_ROOT` 重定向到 `tmp_path`。

### 套餐、点数与计费（本 fork 的功能）

学生能用哪些模型由其有效套餐决定（`deeptutor/services/plans/`，路由 `api/routers/plans.py`，界面 `web/features/plans/` 与 `web/app/(admin)/admin/plans/`）；旧的逐用户模型授权和个人 OAuth 不再扩大权限。每一次真实的 LLM 调用尝试，在请求离开进程之前，都要先在私有 SQLite 账本（`plans/store.py`）里预占整数点数（总点数池、周额度、加油包），之后再按可信用量结算。

- 付费主体是一个 `BillingIdentity` `ContextVar`（`plans/access.py`：`billing_scope`、`capture_billing_identity`），刻意独立于凭据 owner 和工作区 owner。新增的任何后台、辅助、cron、记忆、伙伴或 MCP 路径只要会调用 LLM，就必须运行在 billing scope 内：否则 `begin_plan_attempt` 会在发送前抛出 `PlanAccessError("billing_identity_missing")`。根 conftest 会给遗留的 LLM 测试目录套上维护用身份。
- `services/llm/metrics.py` 决定哪些 provider/模型组合有可信计量器（meter）。没有 meter 的模型不能计费给学生；只有管理员可以走不计量路径。
- 中转站（new-api、sub2api 等任意 https 的 OpenAI 兼容对话接口）走 `relay_chat_v1` 计量器：上下文上限取模型目录里声明的 `context_window`，只计量关闭思考的请求，存进套餐的 id 带绑定后缀。套餐里同名（或同 `route_group`）的绑定自动成组，`services/llm/routing.py` 在 `plan_physical_call` 里逐家尝试；换家时不得把上一家的请求头带过去。对方接了请求却不出字也换：后面还有能用的下一家时，第一个字最多等 20 秒（平时就慢的那家放宽，见 `routing.py` 的 `FIRST_OUTPUT_SECONDS`），出了字之后不再换。一换家，被放弃的那次就不收学生的点数（`PlanStore.waive_attempt`，占用当场还，yu 2026-12-23 定的），真实花费在后台读到后只记进运营成本，读不到就是未知；聊天、解题、出题的客户端配置不带绑定 id，由 `metrics._bound_config` 在选家之前补上，绕过它自动路由就会悄悄失效。策略（`route_mode`）和会话固定（`route_sticky`）读组里排在套餐最前的模型条目，权重（`route_weight`）读各成员自己的。`routing.py` 移植自 AGPL-3.0 的 CodexPlusPlus，而本仓库是 Apache-2.0：改动时保留文件头的出处说明，正式商用前要开放源码或重写它。对方返回 HTTP 4xx/5xx 时预占释放（408、499、504、524 这类超时除外），其余失败仍挂起；上游无视关闭思考时该绑定会被停用。接新中转站先跑 `scripts/relay_smoke.py`。方案见 `openspec/changes/relay-metering-and-routing/`。
- 崩溃遗留的占用：不属于任何回合的调用（建议、定时任务、记忆整理）在进程中途没了，回合恢复找不到。后台恢复循环每分钟调 `PlanStore.sweep_stale_attempts`，把停在「已预占 / 已发出」超过 30 分钟的转成待核对（原因 `stale_in_flight`），点数照旧占着，由管理员在待核对页处理；清扫本身不扣也不还点数。
- 货币只用人民币（CNY）。未知成本就是未知，不能当成 `0`，也不能用未换算的美元数字。
- 规格与设计依据：`openspec/changes/plan-based-model-access-and-quotas/`（`design.md`、`tasks.md`，以及各 capability 的 `specs/`）。上线顺序和取舍见 `openspec/launch-plan.md`。

### 学生版（邀请制付费内测）

账号类型 `student`（`deeptutor/multi_user/student_access.py`）：只有问答、解题、出题和图片附件，其余一律由**服务端**拒绝，不靠前端隐藏。聊天以外的路由默认拒绝，所以每新增一条路由（包括合并上游新增的）都要决定学生能不能用：`tests/multi_user/test_student_access.py` 里固定了学生能进的路由清单（`_STUDENT_REACHABLE`）和 auth 路由器里「登录即可进」的清单（`_AUTH_ROUTES_FOR_ANY_SIGNED_IN_ACCOUNT`），新增路由会让它们失败，到那一刻再决定，列进清单或加进 `STUDENT_DENIED_ROUTES` / `STUDENT_DENIED_PREFIXES`。浏览器端的学生外壳在 `web/features/student-shell/`，管理员后台在 `web/app/(admin)/admin/`（总览按紧急程度列出每位学生的套餐，手机上能用）。「学生体验」页（`/admin/experience`，`services/student_experience.py`）把账本里的提问和每个学生目录里的 `usage.sqlite3` 对起来，给管理员看每人等了多久、哪几次没答成、缓存命中多少，只有次数和时间；「设置 → 用量」只读当前登录的账号，看不到学生的。「数据总览」页（`/admin/data`，`services/admin_data.py`、`web/features/admin-data/`）按北京时间的日期给出每天的新增、活跃、提问、Token 和费用，和上一期（前面同样天数、只算到同一时刻）对比，再按提问方式、模型、中转站和每位学生拆开；后台各处的学生名字都链到 `/admin/data/<账号id>`，一页看他的用量、套餐、等待、做题、家长链接、微信和每次调用；「导出 Excel」在 `services/admin_data_export.py`。同样只有次数、用量和钱：费用或 Token 不知道的单独记次数、写「未知」，不当成 0；删掉的账号合成一行，总数里仍然算；管理员自己的不算。「服务器」页（`/admin/server`，`services/server_load/`、`web/features/admin-server/`）给卡顿之后排查用：后端里一个单独的线程每 10 秒记一条 CPU、内存、磁盘、最忙的程序和同时在答的提问，事件循环停住超过 1 秒、CPU 内存磁盘快满、后端重启时自动留现场（停在哪一行、谁在等）；存在 `data/system/server-load/`（明细 7 天、5 分钟汇总 60 天、现场 90 天），不进备份，记录出错只写日志。只写接口的样子（`GET /api/sessions/{session_id}`），从不写真的地址。`DEEPTUTOR_LOAD_RECORDER=off` 关掉，测试里默认关。后台各页的时间段按钮共用 `components/ui/page-kit.tsx` 里的 `SegmentedButtons`。账号被删、停用或改密码后旧登录立即失效（`token_version`，见 `services/auth.py`），登录有尝试次数限制（`services/login_throttle.py`，进程内存，单 worker）。删学生账号时先停用、再清掉他的个人数据（聊天库、照片、记忆、授权、密钥，见 `multi_user/purge.py`），最后才删账号；套餐流水和审计日志保留，清理没做完账号保持停用、再删一次可重试。Docker 部署（设了 `DEEPTUTOR_WORKSPACE_ROOT`）里照片在共用工作区的 `outputs/.deeptutor/chat/` 下，不在 `data/users/<uid>`；新增存放个人数据的位置时要同步 `purge.py`，`tests/multi_user/test_student_data_purge.py` 会拿应用自己写的路径去对照。学生「问答」回合的系统提示里多一块 `student_tutoring_policy`（辅导守则：先看作答、找卡点、**先提示后答案**、用新题检验；新题或一上来要答案时先给一条提示，试过一次或再次要求就给完整答案，这是 yu 2026-12-22 定的方向「教会，不代做」；`agents/loop/prompt_blocks.py` 的 `_student_tutoring_policy`，文案在 `agents/chat/prompts/{zh,en}/agentic_chat.yaml`）。解题、出题模式和其他账号都不加；这段每个学生请求都带一次，改文案时守住篇幅，测试在 `tests/agents/chat/test_student_tutoring_policy.py`；改完或换模型后用 `scripts/tutoring_smoke.py` 在真实模型上重跑（密钥只走环境变量）。第 3 条里的例子不能删：只写规则时，学生说「直接给我答案」模型就直接给了。

学生自助注册（`multi_user/signup.py`、`routers/auth.py` 里 `/signup*`、后台 `/admin/signup`、注册页 `/register`）：三档开关 `closed`（默认）/ `invite` / `open`，邀请码可带套餐模板和可用次数，开放档只有管理员指定了试用套餐才开通套餐（花钱）。码和试用套餐记的是模板，开通时一律用模板的最新版本（`PlanStore.plan_offer`）：每存一版新价格，旧模板版本就再也开不出来，要管理员重新保存模板；开不出来的原因写在后台的码下面。注册前要勾选确认 AI 须知，和管理员建的账号首次登录时是同一份（`AiNotice.tsx`），同样只在网页上拦、只记在浏览器里。`POST /api/auth/signup` 用 `save_user(exclusive=True)` 独占创建（`save_user` 默认是覆盖式的 upsert，而且第一个账号会成为管理员，公开入口绝不能走默认路径）；猜码限流是全局的（`SIGNUP_CODE_THROTTLE`），因为 Next 代理去掉了 `x-forwarded-for`，后端看不到真实客户端地址，不要改成按 IP。`/signup*` 公开的两条和 `/login` 一样不带认证依赖，管理员的几条走 `require_admin`，所以都不在学生可达清单里。方案见 `openspec/changes/student-self-signup/`。

微信入口（可选，管理员后台有总开关，默认关）在 `deeptutor/services/wechat/`：学生和家长各自用自己的微信扫码（微信 ClawBot / iLink 通道，管理员替别人扫不了），一个学生账号最多一个学生机器人和两个家长机器人。学生机器人以学生身份走一轮普通聊天（`app/wechat_turns.py`，套餐计量和学生规则都在回合里，不要在机器人这一层再做一遍；非管理员的回合必须带明确的 `llm_selection`，网页由页面带，微信由 `choose_student_model` 按同样的规则选，任何新的非网页入口都要照做；模型的 `ask_user` 提问卡在微信里直接当作这一轮的回答发出）；家长机器人不问模型，只告诉家长次数和时间（`PlanStore.turn_history`，看不到问了什么），家长回复「同意」之后才开始，这个「同意」同时是学生绑定自己机器人时要的监护人确认；同意之后机器人把这个学生现成的家长网页链接发给家长一次（`services/wechat/parent_link.py`，地址 = 管理员在微信页「家长链接」里填的站点地址，或环境变量 `DEEPTUTOR_PUBLIC_URL`，两个都没有、或链接被管理员关了就不发，**机器人从不替学生新建链接**；链接里有口令，所以这条消息不进暂存、不写日志），家长之后发「链接」可再要。网关跑在后台领导进程里，连接记录和令牌在 `data/system/wechat/`，删学生时 `purge.py` 一并清掉。改 `partners/channels/weixin*.py`（上游的伙伴微信通道）不属于这里，两套代码互不依赖。界面在 `web/features/wechat/`（学生页卡片、二维码面板、管理员页），文案只做中文版：新键只放进 `web/locales/en`（源串）和 `zh`，其余语言不放（yu 的要求）。部署和上线前的真机检查见 `openspec/student-deploy-runbook.md` 第 12 节，方案在 `openspec/changes/wechat-bots/`。

学生的年级和错题本：账号记录里有可选的 `grade`（1–12，`multi_user/student_grades.py`；管理员建号时或在用户列表里填，学生也能在自己的账号页改），每个学生请求的运行时资料里会多一行年级（没填就没有这一块）。错题本页 `/mistakes`（`web/features/student-shell/mistakes/`）用的是官方题库的记录（`/api/question-notebook`），放在学生自己的聊天库里，删学生账号时随聊天库一起清掉；服务端对学生只放行出题卡片的三条加这一页的两条（列出自己的错题、删除一条，见 `STUDENT_QUIZ_ANSWER_ROUTES`、`STUDENT_MISTAKE_BOOK_ROUTES`），分类、统计、练习队列仍然拒绝。聊天里学生回答下面的书签「收进错题本」写的是同一张表（`question_type` 为 `chat_saved`，不调用模型、不扣额度）。

学生的长期记忆（`services/student_memory/`，不用学生设置）：后台领导进程每 5 分钟看一遍，哪个学生攒够 3 条新的提问或练习、又歇了 30 分钟，就用**一次**模型调用把薄弱点和常错题型并进他的笔记（最多 12 条，同一个学生至少隔 6 小时），存在他自己目录的 `memory/learning_notes.sqlite3`，删学生时随目录清掉。每个学生回合由执行器填进 `memory_context`（问答、解题当运行时快照，出题由 `agents/question/pipeline.py` 附进探索和规划），所以那段文字里不要写日期这类天天会变的字。花费扣学生自己的点数（yu 2026-12-25 定的；账本来源 `student_memory`，不算提问次数）：本周额度剩不到两成先不整理，同一份材料最多扣一次（只发一次请求，点数动了就算看过，对方明确拒绝的才再试；练习按第一次交上来的时间算新旧，别用 `updated_at`，重开旧练习、标「已掌握」都会改它），学生删笔记之前的聊天和练习不再看（`forgotten_at`，不然刚删的又整理回来），只用套餐里的模型（「设置 → 任务模型」里选的在套餐里才用，否则用套餐默认的）。这个包在 `services/` 下，不能导入 `deeptutor.app`。学生在账号页看得到、删得掉（`/api/auth/profile/learning-notes`，`LearningNotesCard.tsx`）。学生账号页的卡片都用 `AccountSection.tsx`（就是官方设置页的 `SettingSection`），不要各自写边框和字号，家长页和后台都不显示内容。总开关是官方的「记忆」模块；官方那套三层记忆学生不用。方案见 `openspec/changes/student-memory/`。

家长查看链接（一个学生账号一个，建号时自动生成——管理员建号、批量导入、自助注册都经过 `_provision_student`，生成失败不拦账号；管理员在用户页复制发给家长，也能重新生成或关闭，关掉的不会自己长回来；不用微信也能看）：家长不用账号，凭链接 `/parent/<口令>`（后端 `GET /api/parent-view/{token}`，`api/routers/parent_view.py`，**唯一一个不带登录守卫的业务路由**，路由器里只有这一条 GET，由 `test_parent_links.py` 钉住）看到这个学生每天问了几次、这周和最近 7 天的天数和次数、最近一次提问的时间、最近 7 天的做题情况（做过几道练习题、独立做对几道、用「解题」看了几次完整解答）和套餐剩余百分比；看不到聊天内容、照片、问了什么、题目、模型和点数，数据来源和微信家长简报是同一套（`services/parent_view.py` 复用 `wechat/reports.py`、`wechat/quota.py`、`services/study_summary.py`）。「独立做对」指第一次提交就对：卡片提交后会亮出答案，改过的答案由 `notebook_entries.answer_changed` 记着；完整解答数的是账本里 `mode` 为 `deep_solve` 且答成了的提问，学生删对话不会让它变少。口令 = 学生 id + 链接编号 + 用服务端密钥（`auth_secret`）做的 HMAC，口令本身不落盘，记录在 `data/system/parent-links/<学生id>.json`（只有链接编号、时间、谁生成的）；重新生成换新编号、旧链接立刻作废，换服务端密钥会让所有链接失效，删学生时 `purge.py` 一并清掉。口令不对、被关闭、学生被停用或删除一律答同一个 404，响应带 `Cache-Control: no-store`、`Referrer-Policy: no-referrer`、`X-Robots-Tag: noindex`，没有失败限次（128 位认证码猜不出来）。管理员接口在 `/api/auth/users/{username}/parent-link`（查、生成、关闭，记审计），学生只能 `GET /api/auth/profile/parent-link` 知道「开了没有」，拿不到地址。前端：公开页 `web/app/parent/[token]/`（`web/features/parent-view/`，永远是中文，`web/lib/proxy-policy.ts` 的 `isParentViewPath` 让它不被登录拦），管理员弹窗 `web/features/admin-users/ParentLinkDialog.tsx`，学生账号页的知情提示 `ParentLinkNotice.tsx`。

上线计划见 `openspec/launch-plan.md`，部署手册和脚本见 `openspec/student-deploy-runbook.md`、`docker-compose.student.yml`、`scripts/student_ops.py`（`init` / `up` / `check` / `outside-check`：带学生版覆盖文件启动、整机自检）、`scripts/backup_data.py`。

### 前端

Next.js App Router，路由分组为 `(admin) (auth) (settings) (utility) (workspace)`。`web/proxy.ts` 在请求时把 `/api/*` 和 `/ws/*` 重写到后端，浏览器只和前端同源通信。业务代码按 `web/features/<name>/{model,store,transport}` 组织；API、WebSocket 与流式客户端的公共封装在 `web/lib/`（`api.ts`、`reconnecting-websocket.ts`、`stream.ts`）。

和速度有关的几处，改动前先看：聊天列表里离屏幕一屏以外的回答不参与排版（`features/chat/messages/useOffscreenRows.ts` 给它们加 `content-visibility: auto` 和量好的高度），所以不要去量列表里某条旧回答内部元素的位置，要先滚动到它附近；打开旧对话时只画最后一屏多一点，前面的回答是空行（`messages/AnswerRow.tsx`，带 `data-chat-row-late`，按字数估高度占位），趁空闲从近到远一条条画出来再量准，露到屏幕上的当场画（手指甩着滚时浏览器不给空闲、观察器也只在进出时报一次，所以这一步要在滚动事件里做）；这时去页面里找旧回答的内容可能还没有，量的时候也会挪滚动位置，新写的跳转要像 `scrollToChatTurn` 那样看 `lib/chat-row-shift.ts` 里的标记，没量完时直接跳、不用平滑滚动；`LayoutSidebarShell` 外面包了 `memo`，`WorkspaceSidebar` 传给它的东西必须保持同一个引用，否则历史列表又会跟着回答的每段字重画；`instrumentation.ts` 在正式环境给 `/_next/static` 的脚本和样式换成 brotli（`lib/static-brotli.ts`，拿不准的请求一律交还 Next）；中文文案包的块名固定叫 `catalog-zh`，`components/CatalogPreloadScript.tsx` 靠这个名字提前下载它。

和顺滑有关的几处（方案和前后对比见 PR 说明），改动前先看：

- 对话一旦画出来就不能再撤掉。`ChatWorkspace` 里的 `transcriptOpen` 只能从关变开；第一次提问会把地址从 `/chat` 换成 `/chat/<编号>`，整页重新挂载，新的加载条件不能让学生正看着的问答消失（`e2e/student/chat.e2e.ts` 逐帧盯着）。消息列表用 `messages/lazy-message-list.ts` 里的那个，直接 `React.lazy` 会先白一下。
- 读回来的对话可能比屏幕上的旧：第一题问出去、换了地址之后会再读一次，读在回答写完之前、到在之后。`loadSession` 靠 `finishedTurnsRef` 认出并丢掉这种；服务端的状态、消息、正在跑的回合要在同一个读事务里读（`get_session_with_messages`）。只看到「正在回答」却没有回合编号，页面就等不到结尾，一直停在「停止」。
- 正在出字时，写完的回答不能跟着重画：`AnswerRow` 逐层比较给进来的内容，一样就跳过，所以 `ChatWorkspace` 传给消息列表的函数要用 `useCallback`，空的 Map、Set 要用同一个（`tests/chat-finished-answers-stay-put.spec.tsx` 盯着）。对话越长这一条越要紧。
- 样式里不要写 `main:has(…)`、`body:has(…)`、`:root:has(…)` 这种挂在整页外层上的选择器：页面里随便哪儿变一下，整页样式都要重算。官方 `modern.css` 有八处，已改成「顶栏后面的兄弟」，合并官方更新时照样改（`tests/no-page-wide-has.test.ts` 会红）。
- 在侧栏点开旧对话时，换页面和取内容同时开始（`lib/session-early-fetch.ts`，一份只用一次、5 秒作废）；公式和排版在首页空闲时先热一遍（`components/common/markdown-warm-up.ts`）。
- 流式回答先过 `lib/stream-tail.ts` 的 `holdStreamTail`：没写完的公式、表格、链接先压着，写完再出，不让学生看见源码。
- 重新读取时旧内容留着、变淡，第一次读取用和真内容一样高的 `Skeleton`；读失败不能当成「没有」。转圈只放在按下去的那个按钮上。
- 问「确定吗」用 `components/ui/useConfirm.tsx`，不用 `window.confirm`。动效的时长和曲线用 `app/globals.css` 里官方那几个（`dt-detail-in`、`animate-overlay-in`、`animate-pop-in`、`--motion-*`），`animate-fade-in` 会留下 transform，不要加在里面有 `position: fixed` 弹窗的层上。脚本里的动画和平滑滚动要自己判断 `prefers-reduced-motion`。
- html 和 body 都是 `overflow: hidden`，每个外壳要有自己的滚动层；后台的在 `components/admin/AdminShell.tsx`（手机是最外层，平板和电脑是 `main`）。

和平板有关的几处，改动前先看（断点只有 `hooks/useDevice.ts` 那两个：768 和 1024，和 Tailwind 的 `md`、`lg` 一致；iPad mini 竖屏 744 按手机排，10 到 11 寸 iPad 竖屏 810 到 834 是「平板」；13 寸竖屏（1024 起）和各种横屏（1080 起）走电脑那一套）：

- 学生侧栏（`features/student-shell/StudentSidebarShell.tsx`）：手机是抽屉；平板竖屏是 60px 的窄条（`StudentRail.tsx`），点开后完整侧栏盖在正文上面；1024 起是完整侧栏，可以收成同一条窄条，和官方侧栏共用一个「收起」记忆。屏幕矮于 780px（平板横屏，电脑上的矮窗口也一样）时，两项额度并排、账号和退出并成一行，地方留给历史记录；矮于 500px（手机横过来也落在「平板」这一档）时整个侧栏一起滚。额度由 `QuotaProvider` 读、只有两块额度会重画，不要把 `usePlanAdmission` 挪回侧栏里：每 15 秒几百条历史记录会跟着重画。
- 后台导航在 1024 以下放在顶部（640 到 1024 只写字、不画图标，九个标签刚好排满一行，再加一个就放不下了），1024 起才是 232px 的侧栏。所以 `md:` 只表示「有 700 多像素可用」，`lg:` 反而只剩 720 到 950：并排放两列用 `sm:` 或 `md:`，要四列、六列、宽表格等到 `xl:`。用户名单（`features/admin-users/UsersList.tsx`、`UserCard.tsx`）是一人一张卡片，手机一栏，720 起两栏，1240 起三栏：头像、名字、下面一行小字是年级，右边是「⋯」；注册的日子在电脑上指到才写，手指的设备上一直写着；名字放不下就换行，不截断；平常的状态不写，只标出不一样的（已停用）。
- 后台的名单照用户页做，不另画一套（yu 说过两次「不好看」「ui 还是太硬了」：先是每行五个带框的按钮，再是一长列表格似的行；2026-12-25 从三张图里挑了「按学段分组」。管理员主要在电脑网页上用，先把电脑上的样子做好，平板和手机跟着适配）：页头用官方 `SettingsPageHeader`；名单分成几片浅底（`ListGroup`），上面是组名和人数，里面是没有边框的白卡片（`listCardClass`），靠空隙和底色分开，**没有表头、横线、竖线和边框**。用户页的小学、初中、高中各带一点官方「收藏夹」的颜色，学段的分法只适合这一页；别的名单用不给 `color` 的同一个 `ListGroup`。搜索框、工具栏的按钮、选人时底部的浮条、头像也都用 `components/admin/AdminList.tsx`、`AvatarTile.tsx` 里现成的。对一个人的操作收进一个「⋯」菜单（`features/admin-users/RowActions.tsx`，危险的一项放在分隔线下面）；多选不常驻一列勾选框，点「选择」以后整张卡片变成勾选框。几组人数差得远时怎么摆由 `features/admin-users/stages.ts` 的 `arrangeStages` 决定，它记得上一次的摆法，管理员一个接一个填年级时几片不会来回跳；改了年级，卡片自己滑到新的一组（`use-glide.ts`）。
- 「是不是用手指点」不看宽度：样式用 `[@media(hover:none)]:`，脚本用 `hooks/useTouchScreen.ts`（iPad 横屏有 1180 宽，按宽度算是电脑，拍照按钮以前就是这样没了的）。按钮在电脑上缩小要写 `sm:[@media(hover:hover)]:min-h-10`，只写 `sm:min-h-10` 平板上也会跟着变小。手指的设备上没有悬停提示，新加的只有图标的按钮要把名字写出来；共用的 `shared/ui/Button.tsx` 在这种设备上已经不矮于 44px，回答下面那排官方小图标用 `TOUCH_HIT_AREA` 只放大可点的范围。
- 发送后收起屏幕键盘看 `hooks/useOnScreenKeyboard.ts`：接着实体键盘的平板光标留在输入框里。要在等服务端答应之前就问，点「发送」的那一下键盘已经在往下收了。
- 浏览器用例在 `web/e2e/student/tablet.e2e.ts`（820×1106 和 1180×746，触屏）。

## 约定

- 提交信息格式 `<type>: <描述>`（`feat|fix|docs|style|refactor|test|chore`），描述用中文，这也与本 fork 近期历史一致。设置 `git config core.hooksPath scripts/hooks` 后，`scripts/hooks/pre-commit` 会拦截直接提交到 `main`。上游 `CONTRIBUTING.md` 里的 `dev` 分支约定不适用于本 fork。
- 开发用的技能放在 `.claude/skills/`（会话自动发现）：`webapp-testing`（Playwright 测网页）、`skill-creator`、`frontend-design`、`vercel-react-best-practices`、`web-design-guidelines`。它们是原样搬来的第三方文件，别改里面的内容；来源、许可和各自的注意点（比如 `frontend-design` 只用于新页面，别拿它去重画现有的学生端和后台）见 `.claude/skills/README.md`。`.claude/` 下其余文件仍被 git 忽略。
- **写新界面沿用官方的样子，不另起一套（yu 多次提出的要求）。** 自己写的页面（学生端、后台、家长页、微信）共用一套零件：`web/components/ui/page-kit.tsx`，动手前先看它的开头。
  - 页头 `SettingsPageHeader`（右边的按钮用 `HEADER_BUTTON`、`RefreshButton`），一块内容一张 `SettingSection`，一行一个 `SettingRow`，卡片里再套一层用 `subPanelClass`；按钮 `ActionButton`，弹窗底部用 `Button`、取消是 `ghost`；提示 `InlineAlert`，状态 `StatusChip` 或 `StatusLabel`，选文件 `FILE_INPUT`，一排数字 `Figures`，一人一张卡片的名单 `components/admin/AdminList.tsx`，表格 `TABLE_HEAD` 加 `TABLE_ROW`（行间细线，外面不画框），图表这类自己排版的一块 `SECTION_FRAME`，换时间段 `SegmentedButtons`，点开才看的明细 `MoreDetails`，没有内容 `EmptyState`，第一次读取 `Skeleton`；一页里换栏用下划线标签（照 `components/learning/practice/PracticePage.tsx`）。零件里没有的，先去官方页面找现成写法，搬进 `page-kit.tsx` 再用，不要在页面里现写一个。
  - 字体一律继承；字号只有 20 页标题、14 行标题和输入框、13.5 区块标题、13 说明、12.5 按钮和状态、12 附注、11 角标；颜色用主题里的（红字一律 `text-destructive`，它用的是读得清的 `--destructive-text`，别写 `text-[var(--destructive)]`；还有 `text-warning-foreground`、`bg-success`、`bg-muted/60`），**不要写 `bg-[var(--x)]/NN`**：这里的颜色变量是十六进制，Tailwind 不会为它生成样式。后台页面有多宽只由 `AdminShell` 定。学生侧栏用官方侧栏那几个类（`dt-navigation-row` 等），注册页的卡片跟登录页走（`student-shell/login-look.ts`）。
  - 这几条由 `npm run lint` 检查（`web/eslint/own-pages-plugin.mjs`，CI 会红），哪些目录算自己的写在 `web/eslint/own-pages.mjs`：新加一个 `features/` 文件夹要在那里归类，`tests/own-pages-look.spec.ts` 盯着。确实有理由的例外，在那一行上面写 `// eslint-disable-next-line own-pages/<规则> -- 为什么`；官方文件不查，也不要去重画。聊天页会加载的文件不要引 `page-kit.tsx` 和 `@/shared/ui`（多带 7 KB，体积检查会红），从组件各自的文件引。
  - 一排里不要给每一行都放几个带框的按钮；手机上按钮不低于 44px，输入框字号 16px 由 `globals.css` 统一管；几个同名的按钮要带 `aria-label`。扫码面板照 `components/partners/WeixinQrLogin.tsx`，已关联账号的列表照 `PartnerLinkModal`。

### Git 工作流（本 fork）

- 远端：`upstream` = HKUDS/DeepTutor，只用来拉取官方更新；`origin` = yutouaa/deeptutor（私有），保存二开代码与发布历史。不要把产品改动推到 upstream。
- 长期分支：`main` 是官方同步基线，不写产品业务，只用 `git fetch upstream main:main`（只允许快进）更新；`develop` 是产品集成分支；`production` 是验收后的稳定发布分支。
- 做功能：从最新 `develop` 建 `feature/*`、`fix/*` 任务分支，验收后合入 `develop`。不自行合入 `production`，不自行部署。
- 官方约 4–5 天发一版，不要每版都跟：现在的基线是 v1.7.7 加官方尚未发版的 `dev`（到 `c46a1a789`，2026-12-22 合入 `develop`），之后按月同步，或只在有安全修复时同步。
- `production` 还停在 v1.5.11，落后 `develop` 很多个提交：切它是上线动作，由 yu 授权后再做，线程和自动化都不合入。
- 吸收官方更新：先更新 `main`；再从 `develop` 建 `sync/upstream-vX.Y.Z`，**放在独立 worktree 里**（主工作区可能有大量未提交改动）；在其中合并 `main`，解决冲突，重新生成契约并回归；验收后才合入 `develop`。官方更新靠合并进入，绝不用 `reset --hard` 覆盖二开分支。
- 安全：默认保留本地修改；未经明确授权不执行强制重置、强制推送或清理未跟踪文件，不推送任何分支。
- 解冲突要点：保留 `localized_prompt` 的中英双语文案，官方新增的英文串要补 zh；`web/locales/*/app.json` 常见冲突是双方都在文件末尾追加键，取并集并校验 JSON 与重复键；合并后必须重新执行 `npm run contracts:generate`，随后跑 `export_frontend_contracts.py --check`、`contracts:check`、`i18n:parity`、`typecheck`、`lint`、vitest 与 node 测试。官方依赖有变化时（如 v1.6.15 新增 `tzdata`、`bm25s>=0.3.14`、`pywin32`），要同步更新本机 venv。
- Ruff 的 isort 启用了 `force-sort-within-sections`，所以 `import x` 与 `from x import y` 会按模块名混排。函数签名要有类型注解，路径用 `pathlib.Path`，子进程用 `shell=False`。
- 较大的改动先在 `openspec/changes/<name>/` 里做规划，只写一页 proposal 加 tasks（中文）；只有计费这类规则复杂的才写 design 和 specs。完成的证据是测试和提交，不写交接、验收、执行管理记录。
