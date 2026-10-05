## Context

`finish-chinese-localization-residuals` 已把打包的三个 Persona 模板翻译为中文，但现有 `data/user/workspace/personas/` 中仍有与旧模板逐字一致的英文文件。`seed_presets()` 的非破坏性约束必须保留，因此需要区分官方旧副本和用户编辑内容。

## Goals / Non-Goals

**Goals:**

- 只更新可证明是旧官方默认模板的文件，让现有安装看到中文。
- 让迁移幂等、可测试，并确保用户修改过的正文不被覆盖。

**Non-Goals:**

- 不翻译或重写用户自定义 Persona，不扫描或修改其他 `data/` 文件。
- 不改变 Persona 解析、语言包装、UI、主题或 LightRAG 链路。

## Decisions

- 为每个旧官方模板保存 SHA-256 指纹；迁移时读取字节并精确匹配后才复制当前模板。
- 迁移在 `seed_presets()` 中执行，已有缺失预设继续走原有复制路径；替换后的文件仍由当前中文模板提供。
- 迁移失败按单文件跳过，不阻塞工作区加载。

## Risks / Trade-offs

- [风险] 用户恰好保留了旧模板原文但希望把它视为自定义内容。→ 只有逐字匹配的官方模板才刷新，且该行为记录在迁移测试与交接文档中。
