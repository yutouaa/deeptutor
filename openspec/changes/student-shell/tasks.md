# 任务

## 1. 账号类型与服务端授权（M0，后端）

- [x] 1.1 `AccountPreset` 新增 `student`；`identity.py` 里 3 处白名单（读取归一、`save_user`、`set_preset`）、
  `auth.py` 的 `AdminCreateUserRequest`、`AuthStatusResponse`、CSV 导入、`services/auth.py` 同步放行
- [x] 1.2 `grants.student_grant()`：`enabled_tools=[]`、`mcp_tools=[]`、`cli_apps=[]`、`exec_enabled=False`、
  不带 `learning_policy`；管理员创建 `student` 账号时随账号落盘，失败回滚（同 `learner` 现有做法）；
  新账号默认写入中文界面语言和回答语言（写入失败只记日志，不撤销账号）
- [x] 1.3 新模块 `multi_user/student_access.py`：`is_student_user_id()` / `current_user_is_student()`（读 preset）、
  `STUDENT_CAPABILITIES`（`chat` / `deep_solve` / `deep_question`）、`apply_student_policy(payload)`
  （挡掉其他能力；强制清空 `tools`、知识库、联网、伙伴、工作区模式；附件只留图片）、
  `student_builtin_tools()`（常驻工具白名单，只留 `ask_user`）
- [x] 1.4 `request_preparer` 在 `apply_learning_policy` 之后调用 `apply_student_policy`；
  `executor` 构造 `UnifiedContext` 时用 `student_builtin_tools()` 填 `allowed_builtin_tools`
  （堵住 `web_fetch` / `github` / `cron` / `write_memory` / `learning_*` 这类常驻工具）
- [x] 1.5 学生访问非聊天服务端面（知识库、笔记本、学习中心、阅读、协同写作、设置里的工具与模型配置等）由
  `require_learning_surface` 的学生分支返回 403：只有 `chat` 面开放，再用 `STUDENT_DENIED_ROUTES` 挖掉
  聊天面里每轮会调用模型的接口（下一句猜测、ask-hint、起始提示），用 `STUDENT_EXTRA_ROUTES` 补开聊天页必需的
  三个只读接口（能力列表、附件设置、账号自己发过的照片预览）；WebSocket 只放行聊天
- [x] 1.6 契约：`AccountPreset` 的 `student` 枚举同步进 `web/contracts/schema/openapi.json` 与 `generated/api.ts`
  （和后端导出结果逐项一致；本地沙箱的 FastAPI 版本会多导出 `format: binary`，与本变更无关）
- [x] 1.7 测试：全部在 `tests/multi_user/test_student_access.py`——账号类型与授权落盘、回滚、默认中文、
  `auth/status` 带 preset、CSV 导入、payload 被强制收紧、能力白名单、附件只留图片、常驻工具被拿掉、
  管理员和普通账号不受影响、聊天页路由放行与其余路由 403、WebSocket 限制
- [x] 1.8 学生每一轮的工具面只剩 `ask_user`（解题再加解题自带的三个）：`STUDENT_SUPPRESSED_TOOLS` 把始终挂载的工作区、笔记工具
  和 `workspace_export` 拿掉（出题模式自己拼工具表，也走同一份白名单）；不加载技能清单，不拼工作区提示，
  设置助手不对学生开放（`SetupCapability._offered`）。执行器把 `student_account` 写进回合上下文，各流水线据此判断。
  测试：`tests/agents/chat/test_student_tool_surface.py`、`tests/agents/question/test_pipeline.py`
- [x] 1.9 回合以错误结束时，错误事件带上 `plan_error_code`（准入不足、无套餐、套餐过期、照片过多等），
  前端据此给学生一句看得懂的话，而不是服务端的英文内部说明（`tests/runtime/test_orchestrator.py`）
- [x] 1.10 挂在 `public` / `authenticated` 下的 HTTP 路由原本不经过 `require_learning_surface`，学生用普通登录就能调：
  MarginNote4 配对与设备管理、输出文件、工作区文件（含渲染存储与清理）、文件预览、插件。新增 `require_non_student`
  （`auth.py`）：学生走同一套默认拒绝，其余账号与 `require_auth` 完全一致；这些路由和 `authenticated` 策略
  （`module_routes.route_policies()`）改用它。`tests/multi_user/test_student_access.py` 按真实挂载方式验证这几个路由器的
  每条路由对学生都是 403，并要求每个 `public` / `authenticated` 路由器都登记在案，新增一个就得先决定学生能不能用
- [x] 1.11 学习账号的 `chat` 面里除了聊天，还有学习中心自己的四组接口：掌握路径、日历、任务看板、错题本。学生没有这些页面，
  服务端却一直放行（官方 v1.7.6 还给掌握路径新增了一条写接口，学生立刻能调；错题本的新建分类这类写操作也能调）。
  `student_access.STUDENT_DENIED_PREFIXES` 按路由模板的前缀整组拒绝，官方以后在这些前缀下再加路由也默认拒绝；
  只给出题卡片留三条（`STUDENT_QUIZ_ANSWER_ROUTES`：按题读取作答、提交时写入、补写追问会话和判题结果），
  它们只读写账号自己的记录、不调用模型，手机切走再回来刷新时做到一半的练习不会丢。
  测试：合成路由逐条验证，另按真实挂载方式列出学生能打到的全部路由（`_STUDENT_REACHABLE`），官方新增一条就失败，
  逼人当场决定学生能不能用；`main.py` 自己挂的路由器也必须登记在案
- [x] 1.12 设置里还有七条接口学生用不到，服务端却一直放行：`PUT /api/settings/ui`、`PUT` 和 `DELETE /api/settings/draft`、
  `GET /api/settings/display`、`GET /api/settings/page-customization`、`PUT /api/settings/page-customization/chat`、
  `PUT /api/settings/page-customization/learning`。学生没有设置页：界面语言建账号时就写好，页面布局固定（4.7），
  字号行距没有入口，聊天页也从不调用它们。全部加进 `STUDENT_DENIED_ROUTES`；`auth.py` 的 `_assert_student_route`
  原来对字号行距和页面布局那四条一律先放行、不看拒绝清单，这一步去掉，拒绝清单才对它们生效（学习账号和管理员走的分支不变）。
  聊天页自己要读的两条保留：`GET /api/settings/llm-options`（没有可用模型时给学生提示）、`GET /api/settings/chat-attachments`
  （照片张数与大小）。登录时读语言用的 `GET /api/settings/ui` 是公开路由，不经过这道守卫。学生能打到的路由由 35 条降到 28 条。
  测试：`test_student_access.py` 的合成路由与真实挂载两种方式，另有一条断言学生在 `/api/settings` 下只能打到上面两条，
  学习账号和普通账号照旧能用那七条
- [x] 1.13 账号登录的安全缺口（2026-12-12 在 develop 上实测发现）：管理员删掉学生之后旧登录照样能用到过期（24 小时），
  还因为 `preset_for_user_id` 对不存在的账号答「标准」，学生守卫失效，旧登录能打到知识库接口；管理员重置密码后旧登录照样有效；
  `disabled` 字段没人设置、没人检查；`POST /api/auth/login` 没有失败次数限制。修法：
  每个账号一个 `token_version`（只在大于 0 时写进 `users.json`，没动过的账号文件不变），登录令牌里带 `tv`；
  `decode_token` 要求账号还在、没停用、编号一致（删掉再建同名账号不算同一个人）、`tv` 一致。改密码（自己改或管理员重置）
  都让该账号的旧登录立刻失效；自己改密码时响应换发新 cookie，当前浏览器不掉线。新增 `PUT /api/auth/users/{username}/disabled`
  （管理员；不能停用自己，也不能停用管理员账号），停用账号用对密码登录返回 403。登录失败限制按用户名算：10 分钟内错 8 次锁 10 分钟，
  返回 429 和 `Retry-After`；记在进程内存里，重启清零，只对单 worker 有效（`backend_workers` 默认 1），多 worker 需要换成共享存储。
  管理员创建账号、删号、重置密码、停用/启用、改角色都写审计记录（不含密码）。登录页对锁定和停用各说一句人话（13 个语言）。
  测试：`tests/multi_user/test_account_session_revocation.py`（15 条，用真实令牌走真实守卫）、`tests/services/test_login_throttle.py`、
  `web/tests/login-refusals.spec.tsx`

## 2. 拍照传题：中转站计量器放行图片（M1，后端）

- [x] 2.1 `plan_request_bound`：`relay_chat_v1` 且协议为 OpenAI 兼容聊天时，允许内联 `data:image/(png|jpeg|webp|gif);base64,`
  的 `image_url` 片段（只限用户消息）；仍拒绝外链 URL、其他计量器、Anthropic 形态、非图片 data URL、其他位置的图片
- [x] 2.2 单次请求上限：8 张、合计 20 MiB。同一会话里之前发过的图每一轮都会再带一次，所以上限比浏览器一次能加的
  4 张宽松；超出时给学生能看懂的话：新建一个对话再发图片（不是 `unmetered_path` 这类内部码）
- [x] 2.3 预占上界不变（仍按声明的 `context_window` × 输入费率 + `max_tokens` × 输出费率）；结算仍用服务器回执的用量，图片 Token 已含在内
- [x] 2.4 `tests/services/llm/test_metrics.py`：接受 data URL、拒绝外链、拒绝非中转站计量器、张数 / 字节数边界、预占上界不变
- [x] 2.5 文档：套餐里给学生用的模型必须在模型设置里打开「视觉理解」，首批内测套餐只配一个视觉模型
  （写在 `openspec/launch-plan.md` 的“学生账号上线配置”）

## 3. 去噪与登录（M0，前端）

- [x] 3.1 `AppShell` 不再渲染 `ModelGoPromoCard`，并删掉对赞助状态接口的依赖（组件文件保留给上游合并）
- [x] 3.2 登录页：去掉“创建账号”入口，换成“账号由管理员创建，忘记密码请联系管理员”；`/register` 只给第一个管理员，
  其余人看到同样的说明
- [x] 3.3 语言：学生登录成功后立刻切到账号自己的语言（`adoptStudentLanguage`，读 `/api/settings/ui`，失败回落中文），
  不用等刷新。**没做**浏览器语言探测：登录页的语言取部署的默认，管理员在后台把界面语言选成中文，新设备的登录页就是中文
- [x] 3.4 无套餐 / 额度用尽的提示改成学生话术：落在输入框上方的 `QuotaNotice` 和 `quota-copy`（en、zh）；
  `CapabilityGate` 对学生不可达（路由守卫先拦下），没有改

## 4. 学生外壳（M1，前端）

- [x] 4.1 `features/student-shell/`：`useShellProfile()`（`student` / `default`，登录时记在 localStorage，刷新后直接用学生外壳）、
  `useShellFeatures()`（一组开关，默认全开）、`routes.ts`（路由白名单）、`StudentRouteGuard`
- [x] 4.2 `StudentSidebarShell`：问答 / 解题 / 出题 / 历史 / 额度卡 / 账号；`features/ui-layout/slots.tsx` 接 `studentSlots`
  （不改 `UiLayout` 枚举，不动 `classic` / `modern`）
- [x] 4.3 `QuotaCard`：剩余百分比、到期日、六种状态；读 `usePlanAdmission`，不显示点数和 Token；
  每条回答结束后广播 `PLAN_REFRESH_EVENT`，额度立即刷新
- [x] 4.4 首次登录页：强制改密码 + 通用 AI 内容提示 + 同意后进入；账号页 `web/app/(workspace)/account/page.tsx`：改密码、退出、AI 提示
- [x] 4.5 输入框瘦身：`ChatComposer`、`ComposerInput`、`StarterSuggestions`、`ChatSessionMenu`、`ChatMessageList` 里用
  `useShellFeatures()` 隐藏模型选择、工具托盘、深度研究、联网、文档附件、Token 与缓存统计；
  模型由套餐决定、页面自动选定（`pickStudentModel`）；输入框下方一行 AI 内容提示
- [x] 4.6 图片：学生输入框仅在所选模型 `supports_vision` 时显示拍照 / 相册入口；手机端 `capture="environment"` 直接调起相机；
  上传前在浏览器缩放压缩（长边 1600 px，JPEG 0.82，超时回退原图）；粘贴、拖拽同样走这条路；
  不支持视觉的模型、超过 4 张、非图片文件都给出清楚的提示，不静默丢图
- [x] 4.7 `PageCustomization` 对学生锁定（不出现换主题、换布局的入口，也不再读取自定义起始提示）
- [x] 4.8 i18n：所有新文案走 `t()`，en + zh 同步；fr、uk、pt 写了真实翻译（`tests/i18n` 要求 fr、uk 覆盖全部英文条目、pt 不留未审阅的英文原文，
  `DeepTutor` 登记进 pt 的「保持不变」白名单），其余语言用英文兜底；`npm run i18n:parity` 通过，
  `i18n:audit` 只剩基线里就有的 `pt` 缺失
- [x] 4.9 学生自己发的照片在气泡里放大显示，点一下在新标签页打开原图（`SentPhotos`）；聊天页加载不再触发 403
  （自己的附件预览放行，子智能体连接查询对学生不发请求）
- [x] 4.10 回合失败的提示：额度不够、没有套餐、套餐过期、临时失败、其他，各一句学生话术，统一指向管理员，
  带一个可以报给管理员的错误码（`turn-error.ts`）
- [x] 4.11 服务端拒绝日历和任务看板之后，学生的浏览器不能再去同步它们：不然日历每 30 秒、任务看板在 SSE 失败后每 3 秒
  各要一个 403（只收紧服务端时实测 45 秒 34 个）。`useShellFeatures()` 新增 `calendarReminders`、`taskBoard`、`questionBank`
  三个开关，学生壳全关：`CalendarRuntime`、`TaskBoardRuntime` 不启动；出题卡片不请求错题本分类，也不画收藏星标和归类菜单。
  测试：`tests/student-shell-hub-requests.spec.tsx`、`tests/quiz/QuizViewer.student.spec.tsx`
- [x] 4.12 服务端拒绝字号行距（`GET /api/settings/display`）之后，学生的浏览器不再去读：外壳启动时每个账号都会读一次，
  不拦的话学生每打开一个页面就有一个 403。`useShellFeatures()` 新增 `savedTypography`，学生壳关闭，`AppShellProvider` 照此跳过，
  字号行距用默认值。为了让第一次登录也不出 403，`fetchAuthStatus` 先记住外壳、再宣布账号变化（原来反过来，监听账号变化去发请求的代码
  看到的还是登录前的外壳）。页面布局 `GET /api/settings/page-customization` 学生壳原本就不读（4.7）。
  测试：`tests/student-shell-settings-requests.spec.tsx`

## 5. 管理员一键开学生账号（M1，前端）

- [x] 5.1 `web/app/(admin)/admin/users/page.tsx`：新建用户的类型默认选“学生”；建完弹出下一步面板；
  学生行不再显示“授权管理”（学生的权限由账号类型固定），换成一个“开通套餐”快捷入口，
  跳到 `/admin/plans?account=<id>`，套餐页已选好这位学生（再选套餐、填收款来源、预览、确认）
- [x] 5.2 生成可复制的邀请消息（登录地址、用户名、初始密码、第一次登录要改密码、拍照提问的一句提示），
  固定用中文写（学生的语言），不跟着管理员当前的界面语言走；面板上其他文字仍是管理员的界面语言
- [x] 5.3 管理员用户页补上三个原来只能靠接口做的动作（后端见 1.13）：
  「重置密码」：填新密码或点「生成」（10 位小写字母加数字，去掉 i l o 0 1 这些看不清的，用浏览器的安全随机数），
  提交后给出一段可复制的消息，学生的消息用中文写，其余账号用管理员自己的界面语言；新密码只在这一屏显示一次，
  点到框外不会把它关掉。「停用 / 启用」：停用先确认（对方会立刻被踢下线，数据和套餐保留），启用不问直接生效；
  已停用的行变淡，状态标签显示「已停用」。新建账号的密码框旁也有「生成」，点了会把密码显示出来方便发给对方。
  学生行的「授权摘要」原来对每个学生都写「未配置」，容易让人以为漏配了什么，改成「由账号类型固定」；
  表格在窄屏上可以横向滚动。
  测试：`web/tests/admin-users-account-actions.spec.tsx`（真实页面加假服务器，验证请求路径与内容）、`web/tests/random-password.spec.ts`

## 6. 验证与收尾

- [x] 6.1 后端：改动相关测试全绿；按 CLAUDE.md 对比改动前后失败集合：services、其余目录、agents 三组都与基线完全相同
  （本沙箱里基线就有大量失败：缺依赖、一个会卡住的伙伴子代理用例等）
- [x] 6.2 前端：失败集合不比基线多（`architecture`、`typecheck`、`lint`、`i18n` 同基线）；新增学生外壳的单测
  （现在由 `.github/workflows/student-guard.yml` 的 web 任务在每个进 `develop` 的 PR 上执行：`architecture:check`、`typecheck`、`i18n:parity`、`lint`、节点测试、整套 vitest）
- [x] 6.3 本地起服务（真实后端 + 模拟中转站），用学生账号和管理员账号各走一遍：登录、首次登录、聊天、拍照、解题、额度卡、
  账号页、手机尺寸、被挡页面与接口；管理员加学生 → 邀请消息 → 开通套餐。走查结果写在 PR 描述里
- [x] 6.4 `scripts/relay_smoke.py` 写清楚怎么用一次真实调用验收 Gate A（需要 yu 提供中转站密钥，不由本变更代跑）；
  加 `RELAY_IMAGES=1` 可顺带验证带图请求能结算
- [x] 6.5 更新 `openspec/launch-plan.md` 的状态；提交、推送到 `claude/project-thread-u5gt0j`，开 PR 到 `develop`，不合并
- [x] 6.6 Gate A：yu 用真实中转站密钥跑 `scripts/relay_smoke.py`（带 `RELAY_IMAGES=1`），确认真实调用的结算和扣点正确，预算 50 元以内。
  本变更的所有验证用的是模拟中转站，这一步没有替代品。2026-12-10 已在 yu 的电脑上跑过：`deepseek-v4-flash` 的非流式、流式、工具调用、长提示、带图请求都按回执结算；
  错误密钥或下线模型换下一家并释放预占，开着思考在发送前被拒，超出声明窗口的回复挂起待核对并停用该绑定，行为都符合设计
- [ ] 6.7 yu 过目学生看到的 AI 内容提示文案（`AiNotice.tsx` 与 locale），按合规要求调整

## 7. 上线运维（部署手册与脚本）

- [x] 7.1 `openspec/student-deploy-runbook.md`：单台服务器、Docker、Caddy 的上线手册——启动前先写好 `auth.json`
  （全新服务器认证是关的，第一个访问者会成为管理员）、走 SSH 隧道先建管理员再对外开放、验收清单、备份与恢复、升级与回滚、救场步骤。
  Docker 构建、容器启动、HTTPS 证书这几步开发环境跑不了，手册里标了 ⚠️，首次部署逐条核对预期结果
- [x] 7.2 `docker-compose.student.yml`：覆盖文件，把 8001 / 3782 收回 127.0.0.1、不发布 PocketBase 端口、日志加滚动上限。
  `docker-compose.yml` 默认把三个端口发布到所有网卡，Docker 写 iptables，宿主机防火墙拦不住。
  用 `docker compose config` 验过合并结果；`tests/scripts/test_docker_compose.py` 守住"上游新增发布端口的服务必须在覆盖文件里处理"
- [x] 7.3 `scripts/backup_data.py`（backup / verify / restore，只用标准库）：SQLite 库用在线备份接口取一致快照并做完整性检查，
  日志、缓存、Redis、锁文件不进包；备份包权限 600；按份数保留；restore 只解到新位置，目标非空就拒绝。
  测试 `tests/scripts/test_backup_data.py`（含"写连接开着、最新事务还在 -wal 里"的快照用例；把快照换成直接复制会让它失败）
- [x] 7.4 `scripts/relay_latency_probe.py`：从真服务器量中转站，100 次小调用（间隔忽长忽短）的卡顿统计，加一次长流式检查
  （逐步到达还是被缓冲、关思考是否生效）；密钥只走环境变量，不进输出和结果文件。测试用本地假中转站
- [x] 7.5 `scripts/reset_admin_password.py`：管理员忘了密码时，在容器里以应用账号重置，旧登录同时作废；拒绝用 root 运行
  （root 写出的账号文件应用读不了）。测试 `tests/multi_user/test_reset_admin_password_script.py`
- [ ] 7.6 yu 在真服务器上按手册走一遍（含 ⚠️ 步骤）、做一次备份恢复演练，并完成手册末尾的三项人工检查
