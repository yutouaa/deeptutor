## Purpose

恢复产品已有的、由应用主动产生且可折叠的公开思考与阶段进度展示，同时把 provider 原始 reasoning 视为未经翻译的在线边界，不将其误称为中文输出或暴露本助手隐藏推理。

## ADDED Requirements

### Requirement: Existing public trace surfaces remain available

助手回复、子代理转录、trace presentation 和伙伴组侧板 SHALL 保留已有的可折叠公开 thinking/阶段进度路径。`<think>`、Reasoning steps、Thought 区段和阶段摘要的展示行为 SHALL 与产品已有组件契约一致。

#### Scenario: Foldable model thinking card

- **WHEN** 应用收到已有 `<think>` segment
- **THEN** 用户可以看到现有可折叠 `ModelThinkingCard`，其折叠/展开行为保持不变

#### Scenario: Reasoning and Thought sections

- **WHEN** 子代理或 trace 产生应用已有 reasoning/thinking 事件
- **THEN** 对应的 Reasoning steps/Thought 区段继续显示并可折叠；普通回答和工具结果保持原顺序

### Requirement: Public trace language and provider boundary are explicit

应用自有的阶段名、状态名和摘要 fallback SHALL 使用现有 zh/en i18n。provider 返回的原始 reasoning 文本 MAY 按 provider 原文展示，但系统 MUST 不自动翻译、不得声称其已本地化，也不得把本助手隐藏私有 CoT 写入公开 trace。

#### Scenario: Localized stage status

- **WHEN** 中文或英文会话进入研究、辅导、阅读、观看或子代理阶段
- **THEN** 应用生成的阶段/状态标签分别使用中文或英文 locale

#### Scenario: Provider reasoning remains an online boundary

- **WHEN** provider 发送原始 reasoning token
- **THEN** UI 保留已有折叠展示路径但不自动翻译其正文；交接材料明确该语言一致性需要在线实测

#### Scenario: Hidden assistant chain of thought is excluded

- **WHEN** 应用内部存在未公开的助手隐藏推理
- **THEN** 它不得被复制到 StreamEvent、ModelThinkingCard、trace 或伙伴侧板
