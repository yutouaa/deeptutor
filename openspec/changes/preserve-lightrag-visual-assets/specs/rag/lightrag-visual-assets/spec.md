## Purpose

让使用 MinerU 与 LightRAG 的知识库在检索、模型调用和聊天展示中保留题图，保证“见图”题目的原始图片能够被安全追溯、按需读取并显示。

## ADDED Requirements

### Requirement: LightRAG indexing SHALL publish extracted visual assets

当文档解析产出有效图片、图表或其他受支持的视觉资源时，知识库 SHALL 保存资源字节、稳定资产标识、源文档标识、页码或定位信息、标题或上下文以及 MIME 类型。资产记录 SHALL 与对应的 LightRAG 文档版本保持可追溯关系，且 SHALL 不暴露服务器绝对路径。

#### Scenario: Parsed question images are published

- **WHEN** MinerU 解析出的文档包含有效题图并且 LightRAG 索引成功发布
- **THEN** 知识库 SHALL 同时存在可校验的图片资产记录和图片文件，记录中的源文档、定位和摘要信息 SHALL 与解析块一致

#### Scenario: Invalid or unsafe image is ignored safely

- **WHEN** 解析器给出不存在、超限、损坏或越界的图片路径
- **THEN** 索引 SHALL 拒绝该图片资产并保留可读文本，且 SHALL 不把主机路径写入可返回的来源数据

### Requirement: Retrieved LightRAG sources SHALL expose visual provenance

当检索到的文本块包含题图引用时，查询来源 SHALL 返回稳定的视觉资产标识、公开的知识库资产 URL、图片标题或上下文和页码。没有图片引用的来源 SHALL 不伪造视觉资产字段。

#### Scenario: Chunk contains a drawing reference

- **WHEN** LightRAG 返回的来源块包含一个或多个已登记的题图
- **THEN** 该来源 SHALL 返回对应的视觉资产列表及其公开 URL，并保持来源块、文档和页码关联

#### Scenario: Drawing reference cannot be resolved

- **WHEN** 来源块包含图片标记但资产记录不存在或校验失败
- **THEN** 查询 SHALL 保留文本来源并返回明确的不可用状态，且 SHALL 不返回内部文件路径作为图片 URL

### Requirement: RAG tool SHALL handle model vision capability truthfully

当检索来源包含视觉资产时，RAG 工具 SHALL 在视觉模型可用且资产读取成功时按系统上限附加图片；当模型不支持视觉或资产读取失败时，工具 SHALL 明确告知只能依据文字和标题，不得声称模型看到了图片。

#### Scenario: Vision-capable model receives retrieved images

- **WHEN** RAG 工具检索到有效视觉资产且当前模型支持图像输入
- **THEN** 工具 SHALL 向模型附加去重后的有限数量图片，并保留对应来源 URL 和 provenance

#### Scenario: Text-only model receives visual sources

- **WHEN** RAG 工具检索到视觉资产但当前模型不支持图像输入
- **THEN** 工具 SHALL 返回文字来源和中文提示，明确模型未读取像素，不得生成基于未读取图片的确定性描述

### Requirement: Chat SHALL render published LightRAG visual sources

聊天界面 SHALL 将带有合法知识库视觉资产 URL 的来源渲染为可访问的图片缩略图或图片引用，并显示来源文档或页码信息。URL SHALL 经过现有知识库访问和图片安全策略校验；其他来源和官方既有布局 SHALL 保持不变。

#### Scenario: Retrieved question image is displayed

- **WHEN** 聊天事件携带已授权知识库的视觉来源 URL
- **THEN** 用户 SHALL 能在对应的检索结果区域看到图片和其来源定位，并能在受支持的浏览器中打开图片

#### Scenario: No visual source is present

- **WHEN** 聊天事件只包含文本来源
- **THEN** 聊天 SHALL 继续使用现有文本来源展示，不显示空图片容器或错误图片
