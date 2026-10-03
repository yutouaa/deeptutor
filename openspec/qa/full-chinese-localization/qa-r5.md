# 03 独立测试与验收记录（r5）

日期：2026-10-03（Asia/Tokyo）  
变更：`full-chinese-localization`  03 独立验收  
范围：02 r3 CLI 修复、06 after-r3 当前源构建、真实 localhost FastAPI app 与浏览器代理

## 结论

本轮当前源的 CLI、真实 localhost API、Web 构建和代表性 Chromium 浏览器检查均完成；FCL-03-CLI-002 与 FCL-03-CLI-003 已由独立证据确认关闭。整批仍保持 `quality_approved=false`：没有真实模型调用、外部业务 API、真机 D-01—D-03 或 D-04 学生试用，也没有教学质量集冻结和人工数学审核。

本轮浏览器第一次运行暴露了 06 启动环境未设置 `DEEPTUTOR_API_BASE_URL` 的代理配置问题，导致 Web `/api/*` 回退到 8001 并返回 500。该问题已由 06 在不改源码、不改构建产物的情况下补设 `DEEPTUTOR_API_BASE_URL=http://127.0.0.1:18293` 重启；同一 BUILD_ID 的修正后批次所有浏览器 API 响应均为 2xx。旧失败批次保留在 `qa-r4-browser-results.json`，不作为当前源码结论。

## 源码、构建与隔离环境

- after-r3 源副本：`C:\Users\yuqingxiang\Desktop\deeptutor-fcl-after-r3-20261003\source`
- 源聚合 SHA-256：`14ee8d760c5af37a4602a9bc6a8f845a7a52e6fcd0535a037ad331dee6f1220a`，4159 个文件。
- Web：Next 16.2.3，`BUILD_ID=guytQ-yMRxqVei6pPe4eK`，`http://127.0.0.1:18303`。
- API：真实 `deeptutor.api.main:app`，`http://127.0.0.1:18293`，运行时 `PYTHONPATH` 指向 after-r3 源副本。
- 构建、源 hash、Python import、服务 PID 和 proxy 修正见 [qa-r5-source.log](qa-r5-source.log)、[environment-06-r3 README](environment-06-r3/README.md)、[environment-manifest-r3.json](environment-06-r3/environment-manifest-r3.json) 和 [source-hashes-r3.json](environment-06-r3/source-hashes-r3.json)。
- 构建与服务均只绑定 loopback；认证为隔离环境 `authEnabled=false`，不是双管理员真实认证验收。

## CLI 与工程验证

当前工作树独立复跑：

- 77 个中英文 `--help` 入口均 exit 0；中文 77/77 含中文，英文 77/77 无中文；选项语法集合保持一致，见 [qa-r5-help-zh.json](qa-r5-help-zh.json)、[qa-r5-help-en.json](qa-r5-help-en.json) 和 [qa-r5-help-run.log](qa-r5-help-run.log)。
- 同一 app 显式调用 `localize_typer_help(..., language="zh")` 再切换 `language="en"`，`run --help` 中文残留为 false，见 [qa-r5-help-same-process.json](qa-r5-help-same-process.json)。
- CLI 测试 4 passed、i18n 测试 4 passed、capability 测试 4 passed、`py_compile` 通过，见 [qa-r5-cli-tests.log](qa-r5-cli-tests.log)、[qa-r5-i18n-tests.log](qa-r5-i18n-tests.log)、[qa-r5-cap-tests.log](qa-r5-cap-tests.log)、[qa-r5-pycompile.log](qa-r5-pycompile.log)。
- `git diff --check` 通过；OpenSpec 当前 18/18，严格校验通过，见 [qa-r5-git-diff-check.log](qa-r5-git-diff-check.log)、[qa-r5-openspec-status.log](qa-r5-openspec-status.log)、[qa-r5-openspec-validate.log](qa-r5-openspec-validate.log)。

Web 静态验证也在当前工作树复跑：

- locale parity：OK，见 [qa-r5-web-parity.log](qa-r5-web-parity.log)。
- strict i18n audit：en/zh/de 均 3913/3913，剩余报告为登记的技术值、占位符或输入示例，见 [qa-r5-web-audit.log](qa-r5-web-audit.log)。
- typecheck：`ok`，见 [qa-r5-typecheck.log](qa-r5-typecheck.log)。
- i18n Vitest：7/7 passed，见 [qa-r5-vitest.log](qa-r5-vitest.log)。

## 真实隔离 API request-level 检查

脚本直接请求 `http://127.0.0.1:18293` 的真实 app，不是 handler fixture。检查根路径、健康检查、OpenAPI、UI/全量设置、认证状态、系统更新、会话、课程、掌握路径、阅读工作区、伙伴、伙伴组、能力、LLM options、工具、知识库、工作区注册/资源、聊天附件和 subagent 设置共 21 个 GET；结果 21/21 为 200，见 [qa-r5-api-results.json](qa-r5-api-results.json) 和 [qa-r5-api-run.log](qa-r5-api-run.log)。

浏览器修正 proxy 后，对同一 API 通过 Web 18303 代理的 HTTP 响应也没有 4xx/5xx。该环境报告“没有激活的 LLM 模型”，本轮没有发送模型请求，也没有访问外部 API 或付费服务。语言设置切换是隔离运行数据中的可逆 PUT：界面语言 `zh → en → zh` 均 200，证据见 [qa-r5-language-toggle.json](qa-r5-language-toggle.json)。

## 当前源浏览器检查

使用 Chromium Playwright 对 after-r3 Web 检查 1440×900、1024×768、390×844 和 844×390 四个视口，每个视口访问 `/chat`、`/settings`、`/partners/new`，共 12 个页面状态。完整结果见 [qa-r5-browser-results.json](qa-r5-browser-results.json)，截图索引如下：

- [PC chat](qa-r5-desktop-chat.png)、[手机设置](qa-r5-mobile-settings.png)、[手机伙伴配置](qa-r5-mobile-partners-new.png)
- 其余视口截图：`qa-r5-tablet-*.png`、`qa-r5-landscape-*.png`、`qa-r5-mobile-chat.png`、`qa-r5-desktop-settings.png` 等同目录文件。

观测结果：

- 12/12 页面 `scrollWidth == clientWidth`，未见横向溢出；中文页面 `html.lang=zh`。
- 4 个视口的聊天输入框都保留了测试文本“你好，保留输入”；没有发送消息，避免触发模型。
- 页面 `pageerror=0`、console 消息数为 0；当前修正 proxy 批次 HTTP 响应错误数为 0。
- 页面中文导航、空状态、设置文案、伙伴向导、按钮和表单标签可见；截图显示中文实际字形，同时品牌名 `DeepTutor`、`Markdown`、`text_only`、`SVG` 等按技术/品牌语义保留。
- `/settings` 的界面语言选择器包含英语、中文、法语、德语、乌克兰语；选择英语并点击“应用更改”后页面 `lang=en`，再切回中文并应用后恢复 `lang=zh`，见 [qa-r5-language-toggle.json](qa-r5-language-toggle.json) 与 [qa-r5-mobile-language-toggle.png](qa-r5-mobile-language-toggle.png)。
- WOFF2 字体资源在浏览器响应中返回 200；本轮只确认资源加载和页面实际字形，不声称真机字体渲染通过。

自动化日志还记录了若干 `net::ERR_ABORTED` 的 RSC 预取请求。这些请求发生在测试脚本连续导航到下一页面时，最终页面请求和 API 请求均为 200；它们按测试导航取消记录，不作为产品 HTTP 失败隐藏。

## 未签门禁与交接

- 未运行真实模型、真实外部业务 API、付费调用、双管理员隔离、跨 worker、重启 checkpoint、数据删除/取消等完整业务验收；本轮 API 仅做无模型 request-level 检查。
- 未运行 WebKit、未运行真机，D-01—D-03 和 D-04 学生试用保持未验；桌面 Chromium 视口不能替代真机。
- 未做教学质量签收；质量集样本冻结、人工数学审核和模型预算授权仍缺失。
- 03 未修改业务代码、locale、测试、OpenSpec 或构建产物，只写入 `openspec/qa/full-chinese-localization/`。
- 完成后按 06 交接停止新环境 PID：Web 36512；API wrapper/server 48928、18992。旧 18291/18301 服务不属于本轮新环境，不在本轮停止命令中处理。

因此本轮可确认 FCL CLI 与当前 Web/API 的静态及 localhost 运行证据，但整批验收仍不签，`quality_approved=false` 继续保持。
