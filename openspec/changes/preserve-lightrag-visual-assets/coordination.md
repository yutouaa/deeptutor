# 实施与验收协调

## 用户决策与授权

- 2026-10-04：用户明确执行 `apply preserve-lightrag-visual-assets`，批准既有 proposal/design/specs/tasks 内的实现和常规修复。
- 产品基线保持官方 DeepTutor v1.6.12 及已批准汉化。此次仅补齐知识库视觉资产和官方来源区域，不进行 UI 审美改造。
- 未授权：真实模型/付费 API、生产知识库重建或数据迁移、生产部署、Git 提交/推送。

## 当前基线与写入窗口

- 工作目录：`C:\Users\yuqingxiang\Desktop\deeptutor`。
- 开始 HEAD：`a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`，分支 `codex/ui-hallmark-desktop`。
- 已有未提交的聊天流恢复改动须保留，不属于此次修改范围。
- 当前状态：02 已完成实现和 QA-001 修复，业务源码窗口已再次释放；01 只写本协调文档，03 已完成两轮独立 QA。4.3 仍未完成，因为真实产品浏览器、在线 API、真实模型和学生试用未授权/未验。
- 02 完成后主动提供 implementation.md 并释放窗口；01 通知冻结源码，再派 03 独立 QA。若发现缺陷，03 先回报并释放窗口，01 再派 02 修复。

## 联系表

| 角色 | threadId | hostId | 本轮职责 |
| --- | --- | --- | --- |
| 02 开发 | 01a0f3a8-8429-7272-b0de-8c36cde43e32 | local | 资产登记、查询映射、模型附件、来源图片展示及开发自测 |
| 03 测试与验收 | 01a0f3a9-2922-7683-8bf2-6a2c61f7d2e2 | local | 冻结源码后的独立 QA、Chrome 固定样本、PC/手机截图 |
| 域名映射- DeepTutor 官方版本 | 01a0f5a5-eec3-7f72-809d-294f728045fc | local | 生产资产与指定会话的只读盘点，本轮无部署写入窗口 |

## 验证状态

| 验证类别 | 状态 | 证据入口 |
| --- | --- | --- |
| 开发自测 | 已完成（不含真实 API/模型） | implementation.md（02） |
| 独立 QA | 已完成两轮；quality_approved=false | qa-r1.md、qa-r2.md（03） |
| Chrome fixture 集成/视觉 | 仓外 mock 已检查，真实产品未签收 | qa-r1.md（截图与 DOM 记录） |
| 线上 API 图片可达性 | 未执行 | 需完成代码部署和显式资产迁移后核验 |
| 真实模型教学质量 | 未授权、未执行 | 不以 fixture/mock 代替 |
| 真机 | 未执行 | 手机 viewport 不等于真机 |
| 学生试用 | 未执行 | 单独记录 |

## 资产证据与迁移边界

前轮只读诊断已报告当前“初中数学”知识库 version-1 的 ingress 保存 28 个资源文件，Sidecar 保存 22 个 drawing；LightRAG 文本中仍有图片引用。此次补充核验须检查 KB 根级 visual_assets（不是仅检查 version-1），并确认指定会话确实使用该 KB。

既有图片可用于无模型资产迁移方案；本任务只准备盘点、迁移步骤和回滚说明，不改写生产数据，不启动完整重建。

## 2026-10-04 QA 状态

- 02 已完成 1.1—4.2，并补充 `implementation.md`；未提交、未推送、未迁移生产 `version-1`。
- 03 首轮登记 QA-001（缺少视觉来源纯函数测试）；02 已新增 `web/features/chat/trace/visual-source.ts` 与 `web/tests/visual-source-strip.spec.ts`，03 复核为 3 tests passed，QA-001 已关闭。
- 03 的后端联合回归原始结果为 87 passed、21 skipped、3 个环境失败：2 个是 Windows 符号链接权限（WinError 1314），1 个外部 basetemp WinError 5 单独重跑为 2 passed；不能改写成全绿。原生 `lightrag` 未安装，21 项保持跳过。
- `npm run test:node` 为 1235 passed、5 个既有架构/路由契约失败；新增视觉来源纯函数为 3 passed；typecheck、lint（0 errors）、Python compile、diff-check 和 OpenSpec strict 通过。
- 仓外 mock 页面做过桌面与 390x844 手机视口检查，但真实产品浏览器、真实业务 API、真实模型、WebKit、真机、学生试用均未验；因此 `quality_approved=false`，`tasks.md` 的 4.3 继续保持未勾选。
- 静态复核记录两个低风险边界：视觉发布中途失败可能留下孤儿图片文件（旧 manifest 仍有效）；raw 外部 SDK 同名文件仅以 basename 作为 source key。当前 KB raw 生产路径不受影响，后续若扩大 SDK 范围需单独修复与验收。
