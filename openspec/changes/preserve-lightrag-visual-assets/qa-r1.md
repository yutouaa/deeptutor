# 03 独立 QA 复核：LightRAG 视觉资产

日期：2026-10-04
复核角色：03 测试与验收
冻结源码：`a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`（`codex/ui-hallmark-desktop`）

## 结论

本轮未发现已执行后端 fixture/mock 路径中的功能性回归，但不能签收 4.3，也不能将本轮结果写成在线 API、真实模型或真实浏览器验收通过。`quality_approved=false`。

登记 `QA-001（P1，发布证据阻断）`：交接文档称 3.1 已有前端视觉来源单元测试，但当前 `web/tests` 未找到覆盖 `VisualSourceStrip`/`safeVisualUrl` 的专门测试；真实产品浏览器视觉、console/network、触控和加载失败回退仍未独立签收。该问题是验收证据缺口，不等同于已证明实现逻辑错误。受影响版本为上述冻结 HEAD。

复现证据：

```text
rg -n "VisualSourceStrip|safeVisualUrl|visual_asset_url" web/tests
# 无匹配
```

## 实际执行与结果

### 源码和规格

- `git rev-parse HEAD`：`a7c2b18773dafc8b4e0a8391d8c6162cfc556da4`。
- `git diff --check`：通过；未修改业务源码、测试、依赖或环境。
- `rtk openspec validate preserve-lightrag-visual-assets --type change --strict --no-interactive`：通过。
- 6 个改动 Python 文件独立 `compile(...)`：通过。

### 后端 fixture/mock 回归

在 `.venv-06` 中执行 `test_visual_assets.py`、`test_lightrag_ingress.py`、`test_lightrag_pipeline.py`、`test_rag_tool.py` 联合回归，原始结果：`87 passed, 21 skipped, 3 failed`。

- 2 个失败是 Windows 创建 symlink 的 `WinError 1314`，当前账户无创建符号链接权限，未进入产品断言。
- 另 1 个 `initialize` 重试测试在共享外部 basetemp 上触发 `WinError 5`；使用独立 basetemp 单独重跑为 `2 passed`。
- 因此产品断言计数为 `89 passed, 21 skipped`，但原始批次保留上述 3 个环境失败，不能改写为全绿。
- 21 个跳过来自可选原生 `lightrag` 未安装（`pytest.importorskip`），未伪称为 LightRAG 在线集成通过。

已执行通过的 fixture/mock 证据包括：MinerU 嵌套图片清单与 `sha256`/文件校验、解析缓存绝对路径改写、同名/越界/缺失拒绝、visual asset provenance 与生命周期、query 来源的 `visual_asset_id`/标题/上下文/页码/状态、同源 URL、文本模型明确像素不可见、视觉模型最多 2 张且去重并核对图片像素、内部路径不进入模型/trace、知识库范围拒绝、失败恢复与同名重试。

`source_asset_path` 的外部解析缓存路径只在冻结 ingress 时做安全改写；同名冲突、越界和缺失路径仍失败关闭。未对真实主机文件树做生产级迁移或跨平台权限签收。

### 前端和静态检查

- `npm run typecheck`：通过。
- `npm run lint`：退出码 0，0 errors，45 warnings；新增 Trace 代码有 `<img>` 规则 warning，无 lint error。
- 按仓库脚本执行 `npm run test:node`：`1240` 项中 `1235` 通过、`5` 失败。失败为既有 browser storage/raw fetch/tooltip/import、literal route、session URL 架构/路由契约测试，不是本变更专属断言，因此不能写成全前端通过。
- 编译后的 `provider-trace-row.test.js` 单独执行：`7 passed, 0 failed`；该 fixture 验证 provider trace 行，不覆盖新增视觉来源条。
- 静态审查确认 `TracePresentation.tsx` 读取顶层和 `tool_metadata.sources`，只接受同源 `/api/knowledge-bases/` 路径，并对无 URL、无图和加载失败返回空渲染；这是源码审查结论，未由真实产品浏览器确认。

### 固定 mock 视觉检查（非产品签收）

为便于复核，在仓外 `C:\Users\yuqingxiang\Desktop\deeptutor-qa-visual-20261004\trace-sources-fixture.html` 启动了临时本地静态 fixture，仅展示同一中文题图内容、两张图和第 2/3 页标签。Codex IAB 中采集了默认桌面视口与 `390x844` 手机视口截图；DOM 检查确认手机视口 `imageCount=2`、页码文本完整、`scrollWidth=390`，控制台 error/warning 为空。该页面不是 DeepTutor 构建产物，截图未作为真实产品视觉证据，因而不替代浏览器签收；临时服务已停止、视口已恢复默认。

## 验收边界

| 证据类型 | 本轮状态 |
| --- | --- |
| 固定 fixture / mock | 已执行；后端断言和仓外 mock 页面检查有记录 |
| 真实业务 API / 真实 LightRAG 服务 | 未执行；未启动在线服务或调用外部端点 |
| 真实模型 / 付费 API | 未执行；保持关闭 |
| 真实产品浏览器、截图、console/network | 未执行；IAB 只打开仓外 mock，不能签产品 |
| WebKit、真机、学生试用 | 未执行，不能声称通过 |
| version-1 生产资产迁移/重建 | 未执行，未触碰生产数据 |

因此本轮不勾选 `tasks.md` 的 4.3，不签教学质量，也不批准模型、费用或生产迁移。待 01 提供隔离真实 API QA 许可、冻结的“中考数学真题逐题解析”同类 fixture、可用真实浏览器和前端视觉测试证据后，再安排下一轮。
