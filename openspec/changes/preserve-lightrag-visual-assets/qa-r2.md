# 03 独立 QA recheck：QA-001

日期：2026-10-04
基线：02 修复后的冻结工作树，基线提交仍为 `a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`，新增改动未提交。

## 结论

`QA-001` 已关闭。02 新增 `web/features/chat/trace/visual-source.ts`，抽出同源知识库 URL 校验、嵌套 `visual_assets` 展开和失败 URL 过滤；`TracePresentation.tsx` 仅复用 helper。新增 `web/tests/visual-source-strip.spec.ts` 独立执行结果为 `3 passed`，覆盖合法同源 URL、外域/协议相对/非知识库路径、嵌套来源、空图和失败过滤。`implementation.md` 的修复记录与当前接线一致。

本次 recheck 未运行真实产品浏览器、真实业务 API、真实模型、真机或学生试用；固定 mock 视觉页也不作为本轮产品签收。因此 `quality_approved=false`，`tasks.md` 的 4.3 继续保持未勾选。

## 边界核对

- `git status` 仅见 TracePresentation 的既有工作树改动、新 helper、新测试及本变更 QA 文档；未修改业务逻辑以外的文件。
- `rtk npm run test:unit -- tests/visual-source-strip.spec.ts`：`1 file / 3 tests passed`。
- 02 已记录并独立复核 `rtk npm run typecheck` 通过、`rtk npm run lint` 0 errors；本轮未重复长跑。
- 真实 URL 路由授权、模型附件像素、产品布局/主题、console/network、WebKit、真机和学生试用仍需后续隔离环境验收。
