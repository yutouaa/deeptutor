## Purpose

让已存在工作区中的官方默认 Persona 随模板本地化安全更新，同时严格保护用户已经编辑或来源不明的 Persona 内容。

## ADDED Requirements

### Requirement: 只刷新官方旧默认 Persona

系统 SHALL 仅在工作区 Persona 文件与记录的旧官方默认模板逐字一致时，将其更新为当前打包模板；其他文件 SHALL 保持原样。

#### Scenario: 旧官方英文副本

- **WHEN** 工作区中的 `teacher`、`peer` 或 `research-assistant` 文件字节内容与对应旧官方模板指纹一致
- **THEN** 服务访问工作区后将其替换为当前中文模板，并保留名称、描述和可解析结构

#### Scenario: 用户编辑过的 Persona

- **WHEN** 任一 Persona 文件与旧官方模板存在任何差异
- **THEN** 服务不得覆盖、翻译或删除该文件正文

#### Scenario: 幂等访问

- **WHEN** 服务多次访问同一工作区
- **THEN** 已刷新文件不再重复写入，用户可编辑内容和服务返回结果保持稳定
