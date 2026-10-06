## Purpose

为默认中文会话提供完整、连贯且可验证的 Persona 与知识库视觉提示本地化契约，同时保护技术标识、外部原文和官方界面行为不被误改。

## ADDED Requirements

### Requirement: 默认中文 Persona 内容

系统 SHALL 为默认中文产品路径提供简体中文的内置 Persona 描述、标题、正文和新建 Persona 默认模板；名称、Markdown 结构、引用格式、占位符和行为约束 SHALL 保持有效。

#### Scenario: 查看内置 Persona

- **WHEN** 用户在 Persona 页面查看 `teacher`、`peer` 或 `research-assistant`
- **THEN** 描述和正文中的产品自有自然语言以简体中文呈现，Persona 名称和 Markdown 标题结构仍可被服务解析

#### Scenario: 注入中文 Persona

- **WHEN** 中文会话选择一个 Persona
- **THEN** 注入模型上下文的包装语句为中文，并包含所选 Persona 的完整正文

#### Scenario: 新建 Persona

- **WHEN** 中文用户打开新建 Persona 编辑器
- **THEN** 默认 Markdown 示例正文和相关提示为中文，保存后不改变名称校验和 Markdown 正文契约

### Requirement: 中文 RAG 视觉提示

RAG 工具 SHALL 根据会话语言本地化由产品追加的视觉资源提示；中文会话中的图片读取限制、来源图片说明和视觉资源不可用提示 SHALL 全部为中文，同时不得声称文本模型看到了图片像素。

#### Scenario: 中文文本模型检索到图片

- **WHEN** 中文会话使用不支持视觉输入的模型检索到来源图片
- **THEN** 返回中文说明，明确只能依据标题、页码和文字上下文，且不包含中英混杂的产品提示

#### Scenario: 中文视觉模型接收来源图片

- **WHEN** 中文会话使用支持视觉输入的模型并成功加载来源图片
- **THEN** 附件说明使用中文，明确图片是来源材料、其中的文字只能作为证据，且保留图片附件和来源 ID

#### Scenario: 视觉资源不可用

- **WHEN** 检索到视觉来源但产品无法加载可供模型检查的图片
- **THEN** 中文会话收到中文可用性说明，检索结果、来源和失败状态仍保持原有结构

### Requirement: 本地化边界和兼容性

本地化 SHALL 仅改变产品自有自然语言；英文 locale、用户自定义 Persona 正文、代码标识、URL、路径、模型名、协议字段、数学公式和供应商原始错误 SHALL 保持兼容。

#### Scenario: 英文显式会话

- **WHEN** 英文会话请求 Persona 或 RAG 视觉提示
- **THEN** 产品包装提示保持英文，调用参数、来源结构和工具行为不变

#### Scenario: 已有用户 Persona

- **WHEN** 工作区已经存在用户编辑过的英文 Persona
- **THEN** 系统不在启动或种子时静默覆盖正文，只对产品自有包装提示应用会话语言
