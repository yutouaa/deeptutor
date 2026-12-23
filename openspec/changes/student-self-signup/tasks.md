# 任务

## 1. 后端

- [x] 1.1 `identity.save_user(exclusive=True)` 与 `UsernameTakenError`：独占创建，空库和首个管理员一律拒绝
- [x] 1.2 `multi_user/signup.py`：三档开关、邀请码、每日上限、预占与释放；`audit.log_signup`
- [x] 1.3 `routers/auth.py`：`_provision_student` 从建号路径抽出共用；公开注册接口和五条管理员接口
- [x] 1.4 `login_throttle.SIGNUP_CODE_THROTTLE`（全局，不按 IP）
- [x] 1.5 `tests/multi_user/test_student_signup.py`（43 条），并加进 `student-guard.yml` 后端清单（`tests/multi_user` 整目录已在内）

## 2. 网页

- [x] 2.1 `web/lib/auth.ts`：`fetchSignupMode`、`signup`；`features/student-shell` 的注册表单与文案
- [x] 2.2 注册页、登录页入口；后台 `features/admin-signup` 和 `/admin/signup`，侧栏多一项
- [x] 2.3 界面文案只补进 en（源串）和 zh（其余语言按 yu 的要求不放）
- [x] 2.4 vitest：`student-signup.spec.tsx`、`admin-signup-page.spec.tsx`；浏览器端到端 `e2e/student/signup.e2e.ts`
- [x] 2.5 注册前勾选确认 AI 须知（和首次登录页共用 `AiNoticePanel`、`AiNoticeConfirm`）；登录、注册页的外层自己滚动，手机上够得着按钮

## 3. 只有 yu 能定

- [ ] 3.1 上线用哪一档；开放档要不要给试用套餐（花钱）
- [ ] 3.2 服务条款、隐私政策、未成年人监护确认的文案和位置
- [ ] 3.3 开放档是否要加验证码或短信
