# P3-dev-r5 LightRAG 视觉资产实现交接

## 已实现

- ingress 冻结时递归收集合法图片，并把图片副本、`sha256`、MIME、源文档摘要、parser 定位、页码、标题/上下文和 `source_asset_path` 写入 bundle。`visual_assets` 清单和 `load_verified_bundle` 同时做文件摘要校验。
- Sidecar 只使用冻结后的完整相对路径；不再按 basename 猜测，解析缓存绝对路径由 ingress 在冻结时改写。同名、越界和缺失路径保持失败关闭。
- 成功处理的文档才在版本发布边界写入 KB 级 `VisualAssetStore`，按源文档替换旧记录并保留其他文档/版本；文本模型不需要 VLM 也能使用网页图片来源。失败或未处理文档不会进入清单。
- append/update 的视觉清单写入失败会阻断本次更新并恢复更新前的 `meta.json`，不会静默报告完整成功。
- LightRAG query 将 drawing 来源映射为 `visual_assets`（资产 ID、标题/上下文、页码、状态），保留原文本来源并从模型/trace 文本中过滤内部路径；无法解析的 drawing 返回 `status=unavailable`。
- RAG 工具为全部合法来源生成同源图片 URL，视觉模型去重后最多附加 `MAX_MODEL_IMAGES=2`；文本模型明确说明不能读取像素。原有 KB 访问守卫和资源路由继续生效。
- Trace Sources 区域读取顶层和 `tool_metadata.sources`，校验同源 `/api/knowledge-bases/` URL，显示缩略图、文档名和页码；非法 URL、缺图和加载失败不留下空容器。

## 验证

- `rtk .venv-06\\Scripts\\python.exe -m pytest -q tests/services/rag/test_visual_assets.py tests/services/rag/test_lightrag_ingress.py tests/services/rag/test_lightrag_pipeline.py`：在当前 Windows 权限环境下 68 passed、21 skipped；两个失败仅为既有 symlink 测试受 WinError 1314 权限限制。新增 `test_frozen_visual_asset_manifest_is_digest_verified` 单独通过。
- `rtk npm run typecheck`：通过（`ok`）。
- `rtk npm run lint`：通过。
- `python -m compileall -q ...` 和 `git diff --check`：通过。
- 未调用真实 MinerU、LightRAG 在线服务、真实模型或付费 API；当前机器没有安装 `lightrag`，相关原生测试按既有标记跳过。

## version-1 迁移边界

本实现不修改已有 `version-1`，也不自动补写生产清单。执行迁移前应在只读窗口记录 KB、版本、bundle 数量、图片文件数量、字节摘要及当前 `meta.json`，再由负责人授权二选一：使用原始文档按当前 ingress 完整重建，或编写一次性脚本从已验证 bundle 生成 `VisualAssetStore` 清单。迁移写入必须先写临时清单并校验全部图片摘要，成功后原子替换；失败删除临时文件并继续使用旧发布版本。迁移后由 03 在隔离环境复跑 API/浏览器验收，生产重建、真实模型和付费调用仍需独立授权。

## 未完成门禁

`4.3` 保持未勾选，独立 QA 和真实 API/浏览器集成签收由 03 负责。本交接释放本变更源码窗口；不包含 commit、push、生产重建或真实许可调用。

## QA-001 P1 修复

03 指出视觉来源纯函数缺少专门测试。新增 `web/features/chat/trace/visual-source.ts`，抽出同源 URL 校验、嵌套 `visual_assets` 展开和失败 URL 过滤，并由 `web/tests/visual-source-strip.spec.ts` 覆盖合法 URL、外域/协议相对/非知识库路径、嵌套来源、空图和加载失败状态。Trace 组件仅复用该 helper，布局与主题未变。

复跑结果：`rtk npm run test:unit -- tests/visual-source-strip.spec.ts` 为 3 passed；`rtk npm run typecheck` 通过；`rtk npm run lint` 0 errors（仓库既有 warnings）。修复后重新交接给 03，4.3 仍由 03 决定。
