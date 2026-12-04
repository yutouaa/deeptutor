# 任务

## 1. 账号类型与服务端授权（M0，后端）

- [ ] 1.1 `AccountPreset` 新增 `student`；`identity.py` 里 3 处白名单（读取归一、`save_user`、`set_preset`）、
  `auth.py` 的 `AdminCreateUserRequest`、`AuthStatusResponse`、CSV 导入、`services/auth.py` 同步放行
- [ ] 1.2 `grants.student_grant()`：`enabled_tools=[]`、`mcp_tools=[]`、`cli_apps=[]`、`exec_enabled=False`、
  不带 `learning_policy`；管理员创建 `student` 账号时随账号落盘，失败回滚（同 `learner` 现有做法）；
  新账号默认写入中文界面语言和回答语言
- [ ] 1.3 新模块 `multi_user/student_access.py`：`is_student()`（读当前用户的 preset）、
  `STUDENT_CAPABILITIES`（`chat` / `deep_solve` / `deep_question`）、`apply_student_policy(payload)`
  （挡掉其他能力；强制清空 `tools`、知识库、联网、伙伴、工作区模式；附件只留图片）、
  `student_builtin_tools()`（常驻工具白名单，只留 `ask_user`）
- [ ] 1.4 `request_preparer` 在 `apply_learning_policy` 之后调用 `apply_student_policy`；
  `executor` 构造 `UnifiedContext` 时用 `student_builtin_tools()` 填 `allowed_builtin_tools`
  （堵住 `web_fetch` / `github` / `cron` / `write_memory` / `learning_*` 这类常驻工具）
- [ ] 1.5 学生访问非聊天服务端面（知识库、笔记本、学习中心、阅读、协同写作、设置里的工具与模型配置等）仍由
  现有授权返回 403；补测试证明这些面对学生确实 403，缺哪个补哪个
- [ ] 1.6 契约重新生成：`python scripts/export_frontend_contracts.py` 与 `npm run contracts:generate`
- [ ] 1.7 测试：`tests/multi_user/test_account_presets.py`、`test_grants_and_settings.py` 增加学生类型、授权落盘与回滚、
  默认中文；新增 `tests/multi_user/test_student_access.py`（能力白名单、payload 被强制收紧、常驻工具被拿掉、
  管理员和普通账号不受影响）

## 2. 拍照传题：中转站计量器放行图片（M1，后端）

- [ ] 2.1 `plan_request_bound`：`relay_chat_v1` 且协议为 OpenAI 兼容聊天时，允许内联 `data:image/(png|jpeg|webp|gif);base64,`
  的 `image_url` 片段；仍拒绝外链 URL、其他计量器、Anthropic 形态、非图片 data URL
- [ ] 2.2 图片的单次请求上限：张数（默认 4）、解码后总字节数（默认 8 MB），超出直接拒绝并给出可读的错误（不是 `unmetered_path` 这类内部码）
- [ ] 2.3 预占上界不变（仍按声明的 `context_window` × 输入费率 + `max_tokens` × 输出费率）；结算仍用服务器回执的用量，图片 Token 已含在内
- [ ] 2.4 `tests/services/llm/test_metrics.py`：接受 data URL、拒绝外链、拒绝非中转站计量器、张数 / 字节数边界、预占上界不变
- [ ] 2.5 文档：套餐里给学生用的模型必须声明 `vision`，并写明首批内测建议套餐只配一个视觉模型（`docs` 或 `openspec` 里记一行）

## 3. 去噪与登录（M0，前端）

- [ ] 3.1 `AppShell` 不再渲染 `ModelGoPromoCard`，并删掉对赞助状态接口的依赖（组件文件保留给上游合并）
- [ ] 3.2 登录页：去掉“创建账号”入口，加“忘记密码请联系管理员”；非首个用户进 `/register` 回登录页
- [ ] 3.3 语言：未登录时按浏览器语言；登录成功后重新读一次用户语言设置（新增 `useLanguageBootstrap` 的重读或事件）
- [ ] 3.4 无套餐 / 额度用尽的提示文案改成学生话术（`CapabilityGate`、`PlanAdmissionStatus`），en 与 zh 同步

## 4. 学生外壳（M1，前端）

- [ ] 4.1 `features/student-shell/`：`useShellProfile()`（`student` / `default`）、`useShellFeatures()`（一组开关，默认全开）、
  `student-routes.ts`（路由白名单）、`StudentRouteGuard`
- [ ] 4.2 `StudentSidebarShell`：问答 / 解题 / 出题 / 历史 / 额度卡 / 账号；`features/ui-layout/slots.tsx` 接 `studentSlots`
  （不改 `UiLayout` 枚举，不动 `classic` / `modern`）
- [ ] 4.3 `QuotaCard`：剩余百分比、到期日、六种状态；读 `usePlanAdmission`，不显示点数和 Token
- [ ] 4.4 首次登录页：强制改密码 + 通用 AI 内容提示 + 同意后进入；账号页 `web/app/(workspace)/account/page.tsx`：改密码、退出、AI 提示
- [ ] 4.5 输入框瘦身：`ChatComposer`、`ComposerTray`、`ModelSelector`、`StarterSuggestions` 里用 `useShellFeatures()` 隐藏
  模型选择、工具托盘、深度研究、联网、文档附件；`UsageFooter` / `ChatMessageList` 对学生隐藏 Token 与缓存统计；
  输入框下方一行 AI 内容提示
- [ ] 4.6 图片：学生输入框仅在所选模型 `supports_vision` 时显示图片入口；手机端 `capture="environment"` 直接调起相机；
  上传前在浏览器缩放压缩（长边约 1600 px，JPEG）；不支持视觉的模型给出清楚的提示而不是静默丢图
- [ ] 4.7 `PageCustomization` 对学生锁定（不出现换主题、换布局的入口）
- [ ] 4.8 i18n：所有新文案走 `t()`，en + zh 同步，跑 `npm run i18n:parity`

## 5. 管理员一键开学生账号（M1，前端）

- [ ] 5.1 `web/app/(admin)/admin/users/page.tsx`：新建用户的类型选项加“学生（默认）”，建完直接选套餐激活
- [ ] 5.2 生成可复制的邀请消息（用户名、初始密码、登录地址、一句使用提示）

## 6. 验证与收尾

- [ ] 6.1 后端：改动相关测试全绿；按 CLAUDE.md 对比改动前后失败集合
- [ ] 6.2 前端：`npm run check:fast` 的失败集合不比基线多；新增学生外壳的单测
- [ ] 6.3 本地起服务，用学生账号和管理员账号各走一遍，截图留存（登录、首次登录、聊天、额度卡、账号页、被挡路由）
- [ ] 6.4 `scripts/relay_smoke.py` 写清楚怎么用一次真实调用验收 Gate A（需要 yu 提供中转站密钥，不由本变更代跑）
- [ ] 6.5 更新 `openspec/launch-plan.md` 的状态；提交、推送到 `claude/project-thread-u5gt0j`，开 PR 到 `develop`，不合并
