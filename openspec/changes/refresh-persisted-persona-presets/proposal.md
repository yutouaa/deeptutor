## Why

已有工作区会保存首次安装时复制的英文 Persona 文件；模板更新后，非破坏性的种子逻辑会继续保留这些旧副本，导致页面和系统提示仍显示英文。需要在不覆盖用户编辑的前提下刷新这类官方默认副本。

## What Changes

- 为三个内置 Persona 记录旧官方模板的精确指纹。
- 首次访问工作区时，仅当现有文件与旧官方模板逐字一致时，替换为当前中文模板。
- 对任何已编辑、内容不匹配或未知来源的 Persona 保持原样。
- 补充迁移单元测试与 OpenSpec 交接记录；不修改 UI 结构、主题或外部数据。

## Capabilities

### New Capabilities

- `persisted-persona-refresh`: 保护用户内容的默认 Persona 工作区迁移契约。

### Modified Capabilities

- 无。

## Impact

- 影响 `deeptutor/services/persona/service.py`、Persona 服务测试和 OpenSpec 文档。
- 迁移只在服务访问工作区时运行；不增加依赖，不调用模型/API，不修改非 Persona 数据。
