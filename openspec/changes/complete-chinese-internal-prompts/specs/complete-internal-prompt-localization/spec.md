## Purpose

为中文会话提供完整且可审计的应用自有内部提示和工具 schema 文案，同时保持英文回归与所有技术字段、用户值和协议结构不变。

## ADDED Requirements

### Requirement: Application-owned prompts follow the selected language

系统 SHALL 对应用自有的静态默认 system prompt、动态自然语言提示、诊断 prompt 和工具 schema 描述按会话语言选择简体中文或英文。中文模式不得要求模型输出完整隐藏思维链；英文模式保持等价语义。

#### Scenario: Chinese internal prompt

- **WHEN** 中文会话调用 reason、brainstorm、reading figure、subagent、LLM 默认调用或系统诊断
- **THEN** 应用自有的外围指令和标签使用简体中文，且不把隐藏私有 CoT 作为必须返回的产品内容

#### Scenario: English regression

- **WHEN** 英文会话经过相同入口
- **THEN** 应用自有提示保持英文语义，且不因中文映射改变调用参数或输出约束

#### Scenario: Technical values are preserved

- **WHEN** 提示插入用户名、标题、路径、代码、公式、协议/JSON key、工具名、模型名或媒体值
- **THEN** 这些值原样保留，仅外围自然语言随语言切换

### Requirement: Tool schemas are language-aware

工具注册表 SHALL 接受语言上下文生成 OpenAI function schemas。所有已注册内置工具和 capability tools 的 function description、参数 description 和必要的提示字段 SHALL 在中文模式提供中文，在英文模式提供英文；工具名、参数名、类型、required、默认值、enum、JSON 层级 MUST 保持不变。

#### Scenario: Full registry schema parity

- **WHEN** 分别以 `zh` 和 `en` 构建完整注册表 schema
- **THEN** 两组 schema 的名称、参数结构和类型完全一致，且自然语言描述按语言变化，不因缺少单项映射而静默回退为另一语言

#### Scenario: Capability tool schema

- **WHEN** solve、reading、course study、mastery、IMA、MarginNote 4 或 Obsidian 工具被挂载
- **THEN** 其工具和参数描述遵循当前语言，技术工具名和协议字段保持原文

### Requirement: Reason requests ask for concise public conclusions

reason 工具 SHALL 要求选定语言的简洁结论与必要的简短理由，不得要求“Show your reasoning chain explicitly”或输出完整隐藏思维链；该语言 SHALL 由服务端上下文注入，不得由模型伪造。

#### Scenario: Chinese reason prompt

- **WHEN** reason 在中文会话中构造 system/user prompt
- **THEN** prompt 要求中文简洁结论/理由，不包含完整 reasoning chain 的显式输出要求

#### Scenario: English reason prompt

- **WHEN** reason 在英文会话中构造 prompt
- **THEN** prompt 使用英文等价的简洁结论/理由要求，并保留 query/context 原文

