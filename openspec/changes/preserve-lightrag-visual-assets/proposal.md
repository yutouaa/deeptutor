## Why

当前“中考数学真题逐题解析”知识库的 MinerU 与 LightRAG 已保存题图，但查询结果只携带内部 drawing 路径，没有 visual_asset_id 或可访问 URL。DeepTutor 因此只能生成“见图”等文本，模型无法获得题图像素，浏览器也无法显示每道题对应的图片。

## What Changes

- 在 LightRAG 解析阶段登记 MinerU 提取的图片资产，并保留题目、页码、题图路径和源文档的可追溯关系。
- 在 LightRAG 查询来源中输出稳定的图片资产标识、图片 URL、标题/页码等安全元数据。
- 让 RAG 工具在视觉模型可用时按上限附加检索到的题图；文本模型无法读取像素时给出准确提示。
- 让聊天 Markdown 展示层能显示 LightRAG 返回的公开图片引用，同时继续复用官方现有界面和图片安全校验。
- 为已有 LightRAG 版本补充重建/资产迁移说明；不自动重建、不调用真实模型或付费 API。
- 增加确定性回归测试，覆盖资产登记、查询映射、图片 URL 和文本模型降级路径。

## Capabilities

### New Capabilities

- rag/lightrag-visual-assets：定义 LightRAG 知识库图片资产的登记、检索来源映射、视觉模型附件和聊天展示契约。

### Modified Capabilities

无。

## Impact

- 后端：deeptutor/services/rag/pipelines/lightrag/、deeptutor/services/rag/visual_assets.py、deeptutor/tools/builtin/__init__.py、知识库图片资源路由。
- 前端：聊天 Markdown 图片引用的安全解析与渲染；不改变官方布局、颜色或组件结构。
- 测试：LightRAG ingress、pipeline、RAG 工具和 Markdown 渲染测试。
- 运维：现有 version-1 需要在修复后授权执行完整重建或安全资产迁移，才能生成可访问的图片清单。
