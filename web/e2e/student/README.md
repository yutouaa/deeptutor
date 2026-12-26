# 学生版端到端测试

用真的浏览器把学生和管理员的主流程点一遍：**真后端、真前端、真计量器，只有模型是假的**（一个本机的模拟中转站）。
它补的是单元测试够不着的地方：账号被管理员动过之后，学生的浏览器是不是马上跟着变；一张照片是不是真的
到了模型；点「停止」之后输入框是不是恢复了。

## 跑法

```bash
cd web
npm ci                                # 第一次
npx playwright install chromium      # 第一次（云端沙箱已预装，不用装）
npm run e2e:student:build            # 构建前端到 .next-e2e，改了前端代码要重新构建
npm run e2e:student                  # 桌面和手机两个尺寸各跑一遍，约 4 分钟
npm run e2e:student -- --project=desktop -g "停用"    # 只跑一个尺寸、名字里带「停用」的用例
```

后端要能 `import deeptutor`：先 `pip install -r requirements/full.txt -r requirements/partners.txt pytest`，
再让 `E2E_PYTHON` 指到装了这些包的 Python（默认 `python3`，Windows 上是 `python`）。
`PW_CHROMIUM_PATH` 可以指到一个现成的 Chromium，沙箱里 Playwright 版本和浏览器版本对不上时用。

要用到的端口（3782 前端、8001 后端、9100 模拟中转站）必须是空的，被占了会直接报错，
不会把测试跑到别人的服务上。可用 `E2E_WEB_PORT`、`E2E_BACKEND_PORT`、`E2E_RELAY_PORT` 换。

## 它怎么搭起来的

`playwright.student.config.ts` 的 `webServer` 启动 `stack/run-stack.mjs`，后者依次拉起三样并在结束时一起关掉：

| 文件 | 做什么 |
| --- | --- |
| `stack/mock-relay.mjs` | OpenAI 兼容的模拟中转站：流式回答、末尾带用量、按 `max_tokens` 截断、问题里有「慢」字就先停 3 秒；`GET /calls` 记下每次调用（用户文字、图片数）。 |
| `stack/backend.py` | 在全新的运行目录里写好模型目录（`mock` / `mock-flash`，看图、关闭思考、窗口 64000），把计量器的「只认 https」放宽到 `http://127.0.0.1`（只在这个进程里），再照常启动后端。 |
| `stack/seed_plan.py` | 创建学生套餐模板（走真的 `PlanStore`，价格取近似真实的数字，额度远大于一次预占）。 |
| `global-setup.ts` | 环境起来后注册第一个账号（自动成为管理员），建套餐模板。 |
| `helpers.ts` | `createStudent()` 建一个学生并开通套餐；`signInByApi()` 登录；`relayCallsWith()` 查模型收到过什么；`solidPng()` 现场生成一张图。 |
| `fixtures.ts` | 在 `page` 上加一道保险：页面里有未捕获的脚本错误，用例就失败。 |

运行目录在系统临时目录的 `deeptutor-student-e2e`（`E2E_HOME` 可改），**每次启动都清空重建**，所以账号、套餐、聊天记录
都从零开始。每个用例自己建账号，互不共用，名字带唯一后缀。

## 覆盖了什么

- `chat.e2e.ts`：连问两轮并刷新后记录还在；拍的照片带着问题到模型（`images: 1`）；回答出来前点停止；闲置 15 秒不拉日历、任务板、掌握度，也没有 4xx；第一题问出去之后逐帧盯着问题没有消失过；往上翻后「回到最新」；删对话先问一句；额度卡和 AI 提示；手输别的页面地址被送回聊天页。
- `account.e2e.ts`：第一次登录必须先改密码并确认 AI 提示；密码输错；管理员重置密码后旧登录立刻失效；停用与启用；连续输错被锁；退出登录。
- `admin.e2e.ts`：后台用户页里重置密码、停用、启用，学生那边跟着变；改了年级，学生换到新学段那一片；学生问一题后「数据总览」里就有这一次，点名字看到他的每次调用但看不到问了什么，Excel 能下载；长页面能用滚轮滚到底。
- `signup.e2e.ts`：学生自助注册（邀请码档）：后台建码带套餐、学生开链接注册并直接进聊天问一题、后台看到「用了 1/1」和用的人；码填错、码用完、两次密码不一致时注册页的提示和「账号没建出来」；不勾选 AI 须知时「创建账户」点不了，手机上能滑到按钮；套餐没开出来时注册页先停下来说明，点了才进去。注册方式是整个实例共用的开关，用例只用邀请码档，「关闭」和「完全开放」由 pytest 和 vitest 守住。
- `tablet.e2e.ts`：平板竖着拿和横着拿（820×1106、1180×746，触屏，只在桌面项目里跑一遍）：学生侧栏的窄条、点开历史记录选一条就收、横过来后没写完的字还在；横屏也有拍照按钮并且照片到得了模型；后台用户名单不用左右拖、每个操作都够手指点；竖屏时导航在顶部、长页面滚得到底。
- `pricing.e2e.ts`：套餐页的价格表单：已有模型的价格读进表单，改输出价、校对出差异、存成草稿，刷新后表单读的是最新一版；手机尺寸上表单不横向溢出。只存草稿，并且只在桌面项目里存：就绪价格版本一变，其余用例开通套餐用的模板要重新生成费率，两个项目同时存也会互相顶掉修订号。

## 加用例时的几个坑

- 模拟中转站**必须**把回答截到 `max_tokens`、报的用量不超过它。标题那次调用的上限很小，超了会让计量器把绑定停用
  （`disabled_meters`），之后 `/api/settings/llm-options` 变空，学生第二条消息报「没有可用模型」。这是设计好的保险，不是产品缺陷。
- 公式（`x^2`）会被 KaTeX 排版，`innerText` 里没有 `^`，断言用普通文字。
- 注册页和登录页一样说公共界面语言；页面里除了表单的错误提示还有 Next 的路由播报（也是 `role=alert`），选错误提示要用 `form [role="alert"]`。
- 登录页说公共界面语言（全新目录里是英文），学生登录后的页面说学生自己的语言（中文），后台说管理员的语言（英文）：
  登录页上的提示两种都认；后台选择器用英文。
- 用户页上每个账号的操作在那张卡片的「⋯」菜单里（英文，`More actions for <用户名>`）：用 `helpers.ts` 的
  `chooseRowAction(page, 用户名, "Disable")`；停用的确认框是 `alertdialog`，重置密码的结果在 `data-testid=password-reset-result`（只有新密码那段消息；「复制」和「完成」在对话框底栏里，要从 `dialog` 下面找，不是从结果块下面）。
- 登录后立刻 `goto` 会把还没提交完的登录请求取消：先 `signInByApi`，或者等 URL 变化再继续。
- 管理员或学生被改密、停用之后，打开着的页面会一直轮询到 401 才发觉；断言「被请出去」前先 `reload()`。

## 为什么不是 `webapp-testing` 技能的 `with_server.py`

仓库的 `.claude/skills/webapp-testing` 用 Python 脚本加 `with_server.py` 起服务，适合临时看一眼页面。
这套测试是要进 CI、反复跑的，所以用仓库里已有的 `@playwright/test`（断言、重试、trace、截图都现成），
服务由 Playwright 自带的 `webServer` 管。`with_server.py` 把服务输出接到管道却不读，日志多了会卡住；
`run-stack.mjs` 把三个服务的输出读出来加前缀转发，没有这个问题。
技能里「先侦察再动手」的做法照用：新页面先跑到该页、截图、列出可点的元素，再写选择器。

## 在 CI 里

`.github/workflows/student-e2e.yml` 对每个进 `develop` 的 PR 和每次推送到 `develop` 运行，约 10 到 12 分钟；
失败时会上传 `playwright-report-student`（含 trace 和截图）。
