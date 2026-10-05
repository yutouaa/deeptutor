# 03 独立 QA handoff

日期：2026-10-04
角色：03 测试与验收

独立复核证据见 [qa-r1.md](qa-r1.md)。冻结 HEAD 为 `a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`。

- 后端原始联合回归：`87 passed, 21 skipped, 3 failed`；两个 `WinError 1314` 为 symlink 权限限制，另一个外部 basetemp `WinError 5` 单独重跑为 `2 passed`。原生 `lightrag` 未安装，21 项跳过，未声称在线集成通过。
- typecheck、lint、Python 静态编译、`git diff --check`、OpenSpec strict 校验通过。
- `npm run test:node` 为 `1235 passed / 5 failed`，失败属于既有架构/路由契约；`provider-trace-row` 单独为 `7/7`，不覆盖新增视觉来源条。
- 仓外固定 mock 页面已做桌面和 `390x844` 手机视口检查，但不是 DeepTutor 产品页面；真实浏览器、真实 API、真实模型、WebKit、真机和学生试用均未验。

`QA-001（P1，发布证据阻断）`：当前 `web/tests` 没有可确认覆盖 `VisualSourceStrip`/`safeVisualUrl` 的专门测试，真实产品 Trace Sources 视觉行为未签收。`quality_approved=false`，`tasks.md` 的 4.3 保持未勾选。本轮未调用真实模型/业务 API、未迁移 version-1、未修改业务源码；QA 窗口已释放给 01 重新安排补证或修复。

## 03 recheck（2026-10-04）

02 已补充 `visual-source.ts` helper 和 `visual-source-strip.spec.ts`。03 独立执行 `rtk npm run test:unit -- tests/visual-source-strip.spec.ts`，结果 `3 passed`，并核对了 `TracePresentation.tsx` 的 helper 接线和 `implementation.md` 修复记录，`QA-001` 关闭。真实产品浏览器、真实 API/模型、真机和学生试用仍未验，`quality_approved=false`，4.3 继续未勾选；详见 [qa-r2.md](qa-r2.md)。QA 窗口再次释放给 01。
